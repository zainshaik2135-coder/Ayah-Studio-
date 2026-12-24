using System;
using System.Collections.Generic;
using AyahStudio.Projects;
using UnityEngine;

namespace AyahStudio.Editor
{
    public readonly struct CaptionActionResult
    {
        public readonly bool Ok;
        public readonly bool Warn;
        public readonly string Message;
        public CaptionActionResult(bool ok, bool warn, string message) { Ok = ok; Warn = warn; Message = message; }
        public static CaptionActionResult Success(string m = "") => new CaptionActionResult(true, false, m);
        public static CaptionActionResult Refuse(string m) => new CaptionActionResult(false, true, m);
    }

    /// <summary>
    /// Manual captioning logic for ONE media: word selection, chained insert, quick captions,
    /// own undo/redo (selection restored with captions). Pure; the view calls it and re-renders.
    /// Captions live in <see cref="ProjectDocument.manualCaptions"/>.
    /// </summary>
    public sealed class ManualCaptionSession
    {
        [Serializable] private class Snap { public List<ManualCaption> caps; public int surah, ayah, a, b; public CaptionPlacement place; public CaptionLook look; public List<OverlayEffect> overlays; public string template; public int script = -1; public List<ProjectElement> elements; }

        private readonly ProjectDocument _doc;
        private readonly string _mediaId;
        private IWordLayout _layout;
        private readonly List<string> _undo = new List<string>();
        private readonly List<string> _redo = new List<string>();

        public int Surah { get; private set; }
        public int Ayah { get; private set; } = 1;
        /// <summary>Selected tile run, inclusive.</summary>
        public int RunStart { get; private set; }
        public int RunEnd { get; private set; }
        public string FreshId { get; private set; }
        /// <summary>Earliest media time a caption may start (the clip's trimmed start).</summary>
        public double Floor { get; set; }
        /// <summary>Latest media time a caption may end (the clip's trimmed end).</summary>
        public double Ceiling { get; set; } = double.MaxValue;

        public ManualCaptionSession(ProjectDocument doc, string mediaId, IWordLayout layout, int surah = 1)
        {
            _doc = doc; _mediaId = mediaId; _layout = layout; Surah = surah;
            GoToAyah(1);
        }

        public bool CanUndo => _undo.Count > 0;
        public bool CanRedo => _redo.Count > 0;
        public List<ManualCaption> Captions => CaptionChain.ForMedia(_doc.manualCaptions, _mediaId);
        public int[][] Tiles => _layout.Tiles(Surah, Ayah);
        public int AyahCount => _layout.AyahCount(Surah);

        // ---- navigation / selection ----
        public void GoToAyah(int ayah)
        {
            Ayah = Math.Max(1, Math.Min(AyahCount, ayah));
            RunStart = RunEnd = 0;
            UserPicked = false;
        }

        public void SelectTile(int k)
        {
            int n = Tiles.Length;
            RunStart = RunEnd = Math.Max(0, Math.Min(n - 1, k));
            UserPicked = true;
        }

        /// <summary>
        /// True once the user tapped a word for the current selection; false while the selection is only the
        /// app's suggestion (new ayah, after an insert, undo). The first tap on a suggestion starts afresh.
        /// </summary>
        public bool UserPicked { get; private set; }

        /// <summary>
        /// Word tap. First tap = start word. Tapping a word outside the selection extends it to that word
        /// (the words between are selected too; one by one works the same). Tapping a selected word keeps
        /// ONLY that word. A caption is always one contiguous run of words.
        /// </summary>
        public void TapTile(int k)
        {
            int n = Tiles.Length;
            if (n == 0) return;
            k = Math.Max(0, Math.Min(n - 1, k));
            int a = Math.Min(RunStart, RunEnd), b = Math.Max(RunStart, RunEnd);
            if (!UserPicked || (k >= a && k <= b)) { RunStart = RunEnd = k; UserPicked = true; return; }
            if (k < a) { RunStart = k; RunEnd = b; }
            else { RunStart = a; RunEnd = k; }
        }

        public void SetSurah(int surah)
        {
            Surah = surah;
            GoToAyah(1);
        }

        public CaptionActionResult Grow()
        {
            int n = Tiles.Length;
            if (RunEnd >= n - 1)
            {
                if (Ayah < AyahCount) { GoToAyah(Ayah + 1); return CaptionActionResult.Success("Verse " + Ayah); }
                return CaptionActionResult.Refuse("Last verse");
            }
            RunEnd++;
            UserPicked = true;
            return CaptionActionResult.Success();
        }

        public CaptionActionResult Shrink()
        {
            if (RunEnd > RunStart) { RunEnd--; UserPicked = true; return CaptionActionResult.Success(); }
            if (RunStart > 0) { RunStart = RunEnd = RunStart - 1; UserPicked = true; return CaptionActionResult.Success(); }
            if (Ayah > 1)
            {
                Ayah--;
                RunStart = RunEnd = Tiles.Length - 1;
                return CaptionActionResult.Success("Verse " + Ayah);
            }
            return CaptionActionResult.Refuse("First word");
        }

        /// <summary>Switch script: captions keep timing and canonical words; selection is re-mapped.</summary>
        public void SetLayout(IWordLayout layout)
        {
            var old = _layout.Tiles(Surah, Ayah);
            int c0 = old[Math.Min(RunStart, old.Length - 1)][0];
            var lastTile = old[Math.Min(RunEnd, old.Length - 1)];
            int c1 = lastTile[lastTile.Length - 1];
            _layout = layout;
            RunStart = TileOf(c0);
            RunEnd = TileOf(c1);
        }

        private int TileOf(int canonical)
        {
            var tiles = Tiles;
            for (int k = 0; k < tiles.Length; k++)
                if (Array.IndexOf(tiles[k], canonical) >= 0) return k;
            return 0;
        }

        /// <summary>Tile indices (current script) touched by a words caption.</summary>
        public List<int> TilesOf(ManualCaption c)
        {
            var result = new List<int>();
            if (c.kind != ManualCaptionKind.Words) return result;
            var tiles = _layout.Tiles(c.surah, c.ayah);
            for (int k = 0; k < tiles.Length; k++)
            {
                var t = tiles[k];
                if (t[t.Length - 1] >= c.startWord && t[0] <= c.endWord) result.Add(k);
            }
            return result;
        }

        // ---- insert ----
        public ChainResult Preview(double t) => CaptionChain.Evaluate(Captions, t, Floor);

        public CaptionActionResult InsertWords(double t)
        {
            var chain = Preview(t);
            if (!chain.Ok) return CaptionActionResult.Refuse(chain.Message);
            PushUndo();
            var tiles = Tiles;
            int w0 = tiles[Math.Min(RunStart, RunEnd)][0];
            var lastTile = tiles[Math.Max(RunStart, RunEnd)];
            int w1 = lastTile[lastTile.Length - 1];
            Add(new ManualCaption { kind = ManualCaptionKind.Words, surah = Surah, ayah = Ayah, startWord = w0, endWord = w1, start = chain.Start, end = t });
            int count = w1 - w0 + 1;
            string msg = "Inserted " + count + (count > 1 ? " words" : " word");
            // Words may be captioned any number of times; the selection simply moves on.
            int next = Math.Max(RunStart, RunEnd) + 1;
            UserPicked = false; // the next word is only a suggestion: a tap starts a new selection
            if (next < tiles.Length) RunStart = RunEnd = next;
            else if (Ayah < AyahCount) { GoToAyah(Ayah + 1); msg += " - verse complete, now verse " + Ayah; }
            else msg += " - surah complete";
            return CaptionActionResult.Success(msg);
        }

        public CaptionActionResult InsertPhrase(string key, double t)
        {
            var chain = Preview(t);
            if (!chain.Ok) return CaptionActionResult.Refuse(chain.Message);
            PushUndo();
            Add(new ManualCaption { kind = ManualCaptionKind.Phrase, phraseKey = key, start = chain.Start, end = t });
            return CaptionActionResult.Success((CaptionPhrases.ByKey(key)?.Label ?? "Phrase") + " inserted");
        }

        public CaptionActionResult InsertSilence(double t)
        {
            var chain = Preview(t);
            if (!chain.Ok) return CaptionActionResult.Refuse(chain.Message);
            PushUndo();
            Add(new ManualCaption { kind = ManualCaptionKind.Silence, start = chain.Start, end = t });
            return CaptionActionResult.Success("Silence inserted");
        }

        /// <summary>
        /// AI Captions: <paramref name="captions"/> take the place of every caption of this media inside the clip's
        /// trimmed range (one undo step). Captions outside it stay.
        /// </summary>
        public void ReplaceAll(IList<ManualCaption> captions)
        {
            PushUndo();
            foreach (var c in Captions)
                if (c.end > Floor + 1e-6 && c.start < Ceiling - 1e-6) _doc.manualCaptions.Remove(c);
            foreach (var c in captions) Add(c);
            FreshId = null;
            foreach (var c in captions)
            {
                if (c.kind != ManualCaptionKind.Words) continue;
                Surah = c.surah;
                GoToAyah(c.ayah);
                break;
            }
        }

        /// <summary>
        /// This media's captions become <paramref name="captions"/>: those already there stay as they are, new ones get an id.
        /// <paramref name="undoPoint"/> false = goes on with the step before (a drag).
        /// </summary>
        public void Rearrange(IList<ManualCaption> captions, bool undoPoint)
        {
            if (undoPoint) PushUndo();
            var old = new HashSet<ManualCaption>(Captions);
            _doc.manualCaptions.RemoveAll(old.Contains);
            foreach (var c in captions) // in the order given
            {
                if (string.IsNullOrEmpty(c.id)) Add(c);
                else _doc.manualCaptions.Add(c);
            }
            FreshId = null;
        }

        /// <summary>
        /// Deletes the caption under the playhead, or the last one when the playhead is past them all.
        /// The chain keeps a gap there; the next insert from inside it starts at the previous caption's end.
        /// </summary>
        public CaptionActionResult DeleteAt(double t)
        {
            var caps = Captions;
            if (caps.Count == 0) return CaptionActionResult.Refuse("No captions to delete");
            ManualCaption target = CaptionChain.ActiveAt(caps, t);
            if (target == null)
            {
                foreach (var c in caps) if (target == null || c.end > target.end) target = c;
                if (target.end > t + 1e-6) return CaptionActionResult.Refuse("Move the playhead onto a caption to delete it");
            }
            PushUndo();
            _doc.manualCaptions.Remove(target);
            if (FreshId == target.id) FreshId = null;
            return CaptionActionResult.Success("Caption deleted");
        }

        /// <summary>Deletes one caption by id (the timeline's selected caption).</summary>
        public CaptionActionResult DeleteById(string id)
        {
            var target = Find(id);
            if (target == null) return CaptionActionResult.Refuse("That caption no longer exists");
            PushUndo();
            _doc.manualCaptions.Remove(target);
            if (FreshId == target.id) FreshId = null;
            return CaptionActionResult.Success("Caption deleted");
        }

        public ManualCaption Find(string id)
        {
            if (string.IsNullOrEmpty(id)) return null;
            foreach (var c in Captions) if (c.id == id) return c;
            return null;
        }

        // ---- trim (timeline grips) ----
        private ManualCaption _trim;
        private double _trimStart, _trimEnd;
        private List<string> _trimRedo;
        private int _trimCut; // 0 = the caption's own edges, else the cut between two of its words
        private CaptionEdge? _trimSide; // which of the two words moves alone (a silence lies between them); null = both
        private List<double> _trimCuts, _trimEnds;

        public bool Trimming => _trim != null;

        /// <summary>Grab an edge: one undo point now; dropped again if the edges end up unchanged.</summary>
        public bool BeginTrim(string id) => BeginTrim(id, 0);

        /// <summary>
        /// Grab the cut before word <paramref name="cut"/> (1..words-1) of a caption: resizes the two words it parts, or
        /// only the one whose <paramref name="edge"/> is held when a silence lies between them.
        /// </summary>
        public bool BeginWordTrim(string id, int cut, CaptionEdge edge = CaptionEdge.Start)
        {
            if (cut <= 0 || !BeginTrim(id, cut)) return false;
            _trimSide = CaptionWords.HasGap(_trim, cut) ? edge : (CaptionEdge?)null;
            return true;
        }

        private bool BeginTrim(string id, int cut)
        {
            AbortTrim();
            var c = Find(id);
            if (c == null || cut >= Math.Max(1, CaptionWords.Count(c))) return false;
            _trimCut = cut;
            _trimCuts = c.wordCuts == null ? null : new List<double>(c.wordCuts);
            _trimEnds = c.wordEnds == null ? null : new List<double>(c.wordEnds);
            _trimRedo = new List<string>(_redo);
            PushUndo();
            _trim = c;
            _trimStart = c.start;
            _trimEnd = c.end;
            return true;
        }

        /// <summary>Moves the grabbed edge to <paramref name="t"/> (media seconds), clamped by <see cref="CaptionTrimming"/>.</summary>
        public void ApplyTrim(CaptionEdge edge, double t)
        {
            if (_trim == null || _trimCut != 0) return;
            // The moved edge is computed from its grab value; the other edge stays where it is now.
            double start = edge == CaptionEdge.Start ? _trimStart : _trim.start;
            double end = edge == CaptionEdge.End ? _trimEnd : _trim.end;
            var r = CaptionTrimming.Apply(Captions, _trim, edge, start, end, t, Floor, Ceiling);
            if (edge == CaptionEdge.Start) _trim.start = r.start;
            else _trim.end = r.end;
        }

        /// <summary>Moves the grabbed cut between two words to <paramref name="t"/> (media seconds).</summary>
        public void ApplyWordTrim(double t)
        {
            if (_trim != null && _trimCut > 0) CaptionWords.MoveCut(_trim, _trimCut, t, _trimSide);
        }

        private bool CutsChanged() => Differ(_trim.wordCuts, _trimCuts) || Differ(_trim.wordEnds, _trimEnds);

        private static bool Differ(List<double> a, List<double> b)
        {
            int n = a?.Count ?? 0;
            if (n != (b?.Count ?? 0)) return true;
            for (int k = 0; k < n; k++) if (Math.Abs(a[k] - b[k]) > 1e-6) return true;
            return false;
        }

        /// <summary>Lift: keeps the edit (true) or, when nothing changed, leaves no undo entry (false).</summary>
        public bool CommitTrim()
        {
            if (_trim == null) return false;
            bool changed = Math.Abs(_trim.start - _trimStart) > 1e-6 || Math.Abs(_trim.end - _trimEnd) > 1e-6 || CutsChanged();
            if (!changed) DropTrimUndo();
            _trim = null;
            return changed;
        }

        /// <summary>Cancelled gesture: edges restored, no undo entry.</summary>
        public void AbortTrim()
        {
            if (_trim == null) return;
            _trim.start = _trimStart;
            _trim.end = _trimEnd;
            _trim.wordCuts = _trimCuts;
            _trim.wordEnds = _trimEnds;
            DropTrimUndo();
            _trim = null;
        }

        private void DropTrimUndo()
        {
            if (_undo.Count > 0) _undo.RemoveAt(_undo.Count - 1);
            _redo.Clear();
            if (_trimRedo != null) _redo.AddRange(_trimRedo);
            _trimRedo = null;
        }

        // ---- placement on the video ----
        /// <summary>An undo point for an edit the caller makes right after (e.g. a caption moved on the preview).</summary>
        public void MarkUndoPoint() => PushUndo();

        /// <summary>Use <paramref name="p"/> for every caption of the project (one undo step).</summary>
        public void ApplyPlacementToAll(CaptionPlacement p)
        {
            PushUndo();
            CaptionPlacements.ApplyToAll(_doc, p);
        }

        private void Add(ManualCaption c)
        {
            c.id = Guid.NewGuid().ToString("N");
            c.mediaId = _mediaId;
            _doc.manualCaptions.Add(c);
            FreshId = c.id;
        }

        // ---- history ----
        private string Snapshot() => JsonUtility.ToJson(new Snap
        {
            caps = new List<ManualCaption>(_doc.manualCaptions), surah = Surah, ayah = Ayah, a = RunStart, b = RunEnd,
            place = Clone(_doc.captionPlacement),
            look = (_doc.captionLook ?? new CaptionLook()).Clone(),
            overlays = OverlayRules.CloneAll(_doc.overlays),
            template = _doc.templateId ?? string.Empty,
            script = _doc.captionScript,
            elements = new List<ProjectElement>(_doc.elements ?? new List<ProjectElement>())
        });

        private static CaptionPlacement Clone(CaptionPlacement p) =>
            p == null ? new CaptionPlacement() : JsonUtility.FromJson<CaptionPlacement>(JsonUtility.ToJson(p));

        private void Restore(string json)
        {
            var s = JsonUtility.FromJson<Snap>(json);
            _doc.manualCaptions.Clear();
            _doc.manualCaptions.AddRange(s.caps);
            Surah = s.surah; Ayah = s.ayah; RunStart = s.a; RunEnd = s.b; FreshId = null; UserPicked = false;
            if (s.place != null) _doc.captionPlacement = s.place;
            if (s.look != null) _doc.captionLook = s.look;
            _doc.overlays = s.overlays ?? new List<OverlayEffect>();
            _doc.templateId = s.template ?? string.Empty;
            if (s.script >= 0) _doc.captionScript = s.script;
            if (s.elements != null) _doc.elements = s.elements; // a preset replaces text elements
            CaptionStyles.Touch();
            OverlayRules.Touch();
            ElementRules.Changed();
        }

        private void PushUndo() { _undo.Add(Snapshot()); _redo.Clear(); }

        /// <summary>
        /// One undo step for a finished move/resize of the caption text on the video. Pass the
        /// placement as it was before the gesture; the document already holds the new one.
        /// </summary>
        public void RecordPlacementChange(CaptionPlacement before)
        {
            var after = _doc.captionPlacement;
            _doc.captionPlacement = before;
            PushUndo();
            _doc.captionPlacement = after;
        }

        public bool Undo()
        {
            if (_undo.Count == 0) return false;
            _redo.Add(Snapshot());
            Restore(_undo[_undo.Count - 1]);
            _undo.RemoveAt(_undo.Count - 1);
            return true;
        }

        public bool Redo()
        {
            if (_redo.Count == 0) return false;
            _undo.Add(Snapshot());
            Restore(_redo[_redo.Count - 1]);
            _redo.RemoveAt(_redo.Count - 1);
            return true;
        }
    }
}
