using System;
using System.Collections.Generic;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Quran
{
    /// <summary>Quran scripts a caption can be shown in. Stored as an int on the project.</summary>
    public enum CaptionScript
    {
        Hafs = 0,     // KFGQPC Uthmanic Hafs V22, Unicode text of the verified dataset
        IndoPak = 1,  // IndoPak Nastaleeq (QUL font, quran.com word text)
        QpcV1 = 2,    // QPC V1 (1405 Madani mushaf) page glyph fonts
        QpcV2 = 3     // QPC V2 (1421 Madani mushaf) page glyph fonts
    }

    /// <summary>One word (or ayah-end marker) to draw: text plus the mushaf page whose font draws it (0 = script font).</summary>
    public readonly struct GlyphRun
    {
        public readonly string Text;
        public readonly int Page;
        public readonly bool IsMarker;
        public GlyphRun(string text, int page, bool isMarker = false) { Text = text; Page = page; IsMarker = isMarker; }
    }

    [Serializable] internal class ScriptAyah { public int s; public int a; public string[] w; public int[] p; public int[] c; public string m; public int mp; }
    [Serializable] internal class ScriptFile { public string script; public ScriptAyah[] ayahs; }

    /// <summary>
    /// Words of one script laid over the CANONICAL (verified Hafs) word positions. Captions store only
    /// canonical indices, so switching script never changes timing or which words are captioned.
    /// Data comes from Tools/build-quran-scripts.py, which refuses any ayah whose words don't cover
    /// the verified word count exactly.
    /// </summary>
    public sealed class ScriptText : IWordLayout
    {
        public const string AuzubillahHafs = "أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيۡطَٰنِ ٱلرَّجِيمِ";

        private readonly QuranRepository _repo;
        private readonly Dictionary<long, ScriptAyah> _ayahs;
        private readonly Dictionary<long, int[][]> _tiles = new Dictionary<long, int[][]>();
        private readonly Dictionary<long, string[]> _hafsWords = new Dictionary<long, string[]>();

        public CaptionScript Script { get; }
        public bool Available { get; }
        public string Problem { get; } = string.Empty;

        public ScriptText(QuranRepository repo, CaptionScript script)
        {
            _repo = repo;
            Script = script;
            if (script == CaptionScript.Hafs)
            {
                Available = repo.IsAvailable;
                return;
            }
            string resource = ResourceOf(script);
            var asset = Resources.Load<TextAsset>(resource);
            if (asset == null)
            {
                Problem = "This script's data is missing from the app.";
                return;
            }
            var file = JsonUtility.FromJson<ScriptFile>(asset.text);
            if (file?.ayahs == null || file.ayahs.Length != 6236)
            {
                Problem = "This script's data failed validation.";
                return;
            }
            _ayahs = new Dictionary<long, ScriptAyah>(file.ayahs.Length);
            foreach (var a in file.ayahs) _ayahs[Key(a.s, a.a)] = a;
            Available = repo.IsAvailable;
        }

        public static string ResourceOf(CaptionScript script) => script switch
        {
            CaptionScript.IndoPak => "scripts/indopak",
            CaptionScript.QpcV1 => "scripts/qpc-v1",
            CaptionScript.QpcV2 => "scripts/qpc-v2",
            _ => QuranRepository.ResourcePath
        };

        public static string Title(CaptionScript script) => script switch
        {
            CaptionScript.IndoPak => "IndoPak Nastaleeq",
            CaptionScript.QpcV1 => "QPC V1 (1405)",
            CaptionScript.QpcV2 => "QPC V2 (1421)",
            _ => "Uthmani Hafs"
        };

        private static long Key(int s, int a) => s * 1000L + a;

        public int AyahCount(int surah) => _repo.GetSurah(surah)?.ayahs?.Length ?? 0;

        private string[] HafsWords(int s, int a)
        {
            long k = Key(s, a);
            if (_hafsWords.TryGetValue(k, out var words)) return words;
            var record = _repo.GetAyah(s, a);
            words = record == null ? Array.Empty<string>()
                : record.text.Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
            _hafsWords[k] = words;
            return words;
        }

        public int CanonicalCount(int s, int a) => HafsWords(s, a).Length;

        public int[][] Tiles(int surah, int ayah)
        {
            long k = Key(surah, ayah);
            if (_tiles.TryGetValue(k, out var tiles)) return tiles;
            int canonical = Math.Max(1, CanonicalCount(surah, ayah));
            ScriptAyah data = null;
            if (_ayahs != null) _ayahs.TryGetValue(k, out data);
            if (data?.c != null && data.c.Length == data.w.Length && data.c.Length > 0)
            {
                // IndoPak: a token may cover several canonical words.
                var list = new List<int[]>();
                int next = 0;
                foreach (int cover in data.c)
                {
                    var group = new int[Math.Max(1, cover)];
                    for (int i = 0; i < group.Length; i++) group[i] = next++;
                    list.Add(group);
                }
                tiles = list.ToArray();
            }
            else
            {
                tiles = new int[canonical][];
                for (int i = 0; i < canonical; i++) tiles[i] = new[] { i };
            }
            _tiles[k] = tiles;
            return tiles;
        }

        public GlyphRun TileGlyph(int surah, int ayah, int tile)
        {
            if (Script == CaptionScript.Hafs)
            {
                var words = HafsWords(surah, ayah);
                return tile >= 0 && tile < words.Length ? new GlyphRun(words[tile], 0) : new GlyphRun(string.Empty, 0);
            }
            if (_ayahs == null || !_ayahs.TryGetValue(Key(surah, ayah), out var data) || tile < 0 || tile >= data.w.Length)
                return new GlyphRun(string.Empty, 0);
            int page = data.p != null && tile < data.p.Length ? data.p[tile] : 0;
            if (!Drawable(page))
            {
                // The same word from the verified text (these scripts have one glyph group per word).
                var words = HafsWords(surah, ayah);
                return new GlyphRun(tile < words.Length ? words[tile] : string.Empty, -1);
            }
            return new GlyphRun(data.w[tile], page);
        }

        /// <summary>The ayah-end marker as this script draws it (its own numbered ayah sign).</summary>
        public GlyphRun Marker(int surah, int ayah)
        {
            if (Script == CaptionScript.Hafs) return new GlyphRun(ArabicDigits(ayah), 0, true);
            if (_ayahs == null || !_ayahs.TryGetValue(Key(surah, ayah), out var data)) return new GlyphRun(string.Empty, 0, true);
            return Drawable(data.mp) ? new GlyphRun(data.m, data.mp, true) : new GlyphRun(ArabicDigits(ayah), -1, true);
        }

        /// <summary>The page's font is on the phone; if not it is asked for and Hafs stands in.</summary>
        private bool Drawable(int page)
        {
            if (PageFonts.Ready(Script, page)) return true;
            PageFonts.Want(Script, page);
            return false;
        }

        /// <summary>True when a caption can be drawn in this script now; asks for the fonts it lacks.</summary>
        public bool FontsReady(ManualCaption c)
        {
            if (c == null || c.kind != ManualCaptionKind.Words || _ayahs == null
                || !_ayahs.TryGetValue(Key(c.surah, c.ayah), out var data)) return true;
            bool ready = Drawable(data.mp);
            if (data.p != null)
                foreach (int page in data.p) ready &= Drawable(page);
            return ready;
        }

        public static string ArabicDigits(int n)
        {
            var chars = n.ToString().ToCharArray();
            for (int i = 0; i < chars.Length; i++) chars[i] = (char)('٠' + (chars[i] - '0'));
            return new string(chars);
        }

        /// <summary>What a caption shows, word by word, plus the ayah sign when it reaches the ayah's end.</summary>
        public List<GlyphRun> Runs(ManualCaption c)
        {
            var runs = new List<GlyphRun>();
            if (c == null) return runs;
            if (c.kind == ManualCaptionKind.Phrase) 
            {
                var phrase = PhraseRuns(c.phraseKey);
                int from = c.phraseWords > 0 ? Math.Min(Math.Max(0, c.startWord), phrase.Count) : 0;
                return c.phraseWords > 0 ? phrase.GetRange(from, Math.Min(c.phraseWords, phrase.Count - from)) : phrase;
            }
            if (c.kind != ManualCaptionKind.Words) return runs;
            var tiles = Tiles(c.surah, c.ayah);
            for (int k = 0; k < tiles.Length; k++)
            {
                var t = tiles[k];
                if (t[t.Length - 1] < c.startWord || t[0] > c.endWord) continue;
                runs.Add(TileGlyph(c.surah, c.ayah, k));
            }
            if (c.endWord >= CanonicalCount(c.surah, c.ayah) - 1) runs.Add(Marker(c.surah, c.ayah));
            return runs;
        }

        /// <summary>
        /// The words of a caption as this script writes them: each entry is the first and last canonical word it
        /// covers, counted from the caption's first word (an IndoPak token may cover several). Same order as
        /// <see cref="Runs"/> without the ayah sign.
        /// </summary>
        public List<(int from, int to)> Units(ManualCaption c)
        {
            var units = new List<(int, int)>();
            int count = CaptionWords.Count(c);
            if (count == 0) return units;
            if (c.kind == ManualCaptionKind.Phrase && CaptionPhrases.Unicode(c.phraseKey))
            {
                for (int k = 0; k < count; k++) units.Add((k, k));
                return units;
            }
            bool words = c.kind == ManualCaptionKind.Words;
            int first = words || c.phraseWords > 0 ? c.startWord : 0;
            foreach (var t in words ? Tiles(c.surah, c.ayah) : Tiles(1, 1))
            {
                int from = Math.Max(0, t[0] - first), to = Math.Min(count - 1, t[t.Length - 1] - first);
                if (from <= to) units.Add((from, to));
            }
            return units;
        }

        /// <summary>The selected tiles (pending caption preview).</summary>
        public List<GlyphRun> TileRuns(int surah, int ayah, int fromTile, int toTile)
        {
            var runs = new List<GlyphRun>();
            var tiles = Tiles(surah, ayah);
            for (int k = Math.Max(0, fromTile); k <= toTile && k < tiles.Length; k++) runs.Add(TileGlyph(surah, ayah, k));
            return runs;
        }

        /// <summary>
        /// Bismillah is ayah 1:1 in the chosen script. The isti'adha is not a mushaf ayah, so no page
        /// font has its glyphs: it is drawn from Hafs Unicode text in the Hafs font in every script.
        /// </summary>
        public List<GlyphRun> PhraseRuns(string key)
        {
            if (key == ManualCaption.PhraseBismillah)
            {
                var tiles = Tiles(1, 1);
                return TileRuns(1, 1, 0, tiles.Length - 1);
            }
            var runs = new List<GlyphRun>();
            if (CaptionPhrases.Unicode(key))
                foreach (var w in CaptionPhrases.ByKey(key).Hafs.Split(' ')) runs.Add(new GlyphRun(w, -1));
            return runs;
        }
    }
}
