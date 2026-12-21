using System;
using System.Collections.Generic;
using System.Linq;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>A segment with its times (media seconds). Segment k belongs to tap k.</summary>
    public struct TapSegment
    {
        public int Id, N;
        public TapItem Item;
        public bool Solo, Shared;
        public double Start, End;
        public TapItem First => Item.At(Item.word - N + 1);
    }

    /// <summary>
    /// Tap captioning (pure; same rules as Tools/tap-captions/web/tap.js, tried there first). A tap = this segment (one
    /// word, N words or the whole ayah) ENDS now; the next one starts there, or where the voice starts again. Silences are
    /// segments too: resized and deleted like words.
    /// </summary>
    public sealed class TapTimer
    {
        /// <summary>After seeking back: an old tap this close before the new one is the same word, tapped again.</summary>
        public const double Retap = 0.35;
        /// <summary>Jumping ahead by at most this many words times the words in between.</summary>
        public const int FillWords = 12;
        /// <summary>The arrow held this long (real seconds) = silence until it is let go.</summary>
        public const double Hold = 0.35;
        private const double Bounce = 0.06, MinWord = 0.1, Near = 0.35;

        private sealed class Snap { public List<TapMark> Taps; public List<(double start, double end)> Gaps; public TapItem Cursor; }

        private readonly TapText _text;
        private readonly List<Snap> _past = new List<Snap>(), _future = new List<Snap>();
        private int _ids;

        public List<TapMark> Taps { get; private set; } = new List<TapMark>();
        public List<(double start, double end)> Gaps { get; private set; } = new List<(double start, double end)>();
        public TapItem Cursor { get; private set; }
        /// <summary>Earliest time the voice of the next word may start, when it does not follow the one before; below 0 = it follows.</summary>
        public double From { get; set; }
        /// <summary>Words per segment, 0 = the full ayah.</summary>
        public int Size { get; set; } = 1;
        public int Pass { get; private set; }

        public TapTimer(TapText text) { _text = text; }

        public bool CanUndo => _past.Count > 0;
        public bool CanRedo => _future.Count > 0;

        // ---------------------------------------------------------------- stored with the project
        public void Load(TapTake take)
        {
            Taps = new List<TapMark>(take.taps);
            Gaps = take.gaps.Select(g => (g.start, g.end)).ToList();
            Cursor = take.cursor; From = take.from; Size = take.size;
            _past.Clear(); _future.Clear();
            _ids = Taps.Count == 0 ? 0 : Taps.Max(x => x.id);
            Pass = Taps.Count == 0 ? 0 : Taps.Max(x => x.pass);
        }

        public void Save(TapTake take)
        {
            take.taps = new List<TapMark>(Taps);
            take.gaps = Gaps.Select(g => new TapGap { start = g.start, end = g.end }).ToList();
            take.cursor = Cursor; take.from = From; take.size = Size;
        }

        /// <summary>
        /// Takes silences found in the sound back out (user 2026-12-19: tap captions are manual, only the user's own
        /// silences count). Older takes had them merged in by <see cref="AddFound"/>; one the user made longer stays.
        /// </summary>
        public bool DropFound(IList<(double start, double end)> found)
        {
            if (found == null || found.Count == 0) return false;
            bool Was((double start, double end) g) => found.Any(f => Math.Abs(f.start - g.start) < 0.01 && Math.Abs(f.end - g.end) < 0.01);
            var own = Gaps.Where(g => !Was(g)).ToList();
            if (own.Count == Gaps.Count) return false;
            Gaps = own;
            return true;
        }

        /// <summary>Silences found in the sound, also put into every undo step: they were there all along. AI captions only; tap captions never call it.</summary>
        public void AddFound(IList<(double start, double end)> found)
        {
            List<(double start, double end)> Merge(List<(double start, double end)> own)
            {
                var all = new List<(double start, double end)>(own);
                foreach (var g in found) if (!own.Any(o => o.start < g.end && o.end > g.start)) all.Add(g);
                all.Sort((a, b) => a.start.CompareTo(b.start));
                return all;
            }
            Gaps = Merge(Gaps);
            foreach (var s in _past) s.Gaps = Merge(s.Gaps);
            foreach (var s in _future) s.Gaps = Merge(s.Gaps);
        }

        // ---------------------------------------------------------------- history
        private Snap Now() => new Snap { Taps = Taps, Gaps = Gaps, Cursor = Cursor };
        private void Put(Snap s) { Taps = s.Taps; Gaps = s.Gaps; Cursor = s.Cursor; }

        public void Remember() { _past.Add(Now()); _future.Clear(); }

        public bool Undo()
        {
            if (_past.Count == 0) return false;
            var s = _past[_past.Count - 1];
            _past.RemoveAt(_past.Count - 1);
            var gone = s.Taps.Count < Taps.Count ? Taps[s.Taps.Count] : null;
            _future.Add(Now());
            Put(s);
            if (gone != null && From < 0) From = gone.from;
            return true;
        }

        public bool Redo()
        {
            if (_future.Count == 0) return false;
            _past.Add(Now());
            Put(_future[_future.Count - 1]);
            _future.RemoveAt(_future.Count - 1);
            return true;
        }

        /// <summary>A gesture that was cancelled: back to before it, with nothing to redo.</summary>
        public void Cancel() { if (Undo()) _future.RemoveAt(_future.Count - 1); }

        // ---------------------------------------------------------------- where the reciter is
        public void Seeked(double t)
        {
            Pass++;
            From = t;
            if (Taps.Count > 0) Cursor = TapItem.None;
        }

        public void Pick(TapItem item) => Cursor = item;

        /// <summary>The reciter went back: the arrow goes one word back, nothing is timed yet.</summary>
        public bool Back(double t)
        {
            var cur = Next(t);
            int kept = KeptCount(t);
            var it = !cur.IsNone ? TapText.Before(cur) : kept > 0 ? Taps[kept - 1].item : TapItem.None;
            if (it.IsNone) return false;
            Remember();
            Cursor = it;
            return true;
        }

        private static double EndOf(TapMark x) => x.resized ? x.end : x.t;

        /// <summary>Taps that stay when a word is tapped at t: later ones are redone.</summary>
        public int KeptCount(double t)
        {
            for (int i = 0; i < Taps.Count; i++)
            {
                double end = EndOf(Taps[i]);
                if (!(end <= t && (Taps[i].pass == Pass || end <= t - Retap))) return i;
            }
            return Taps.Count;
        }

        /// <summary>First word of the segment being recited at t.</summary>
        public TapItem Next(double t)
        {
            if (!Cursor.IsNone) return Cursor;
            int kept = KeptCount(t);
            if (kept > 0) return _text.Follow(Taps[kept - 1].item);
            return Taps.Count > 0 ? Taps[0].item.At(Taps[0].item.word - Taps[0].n + 1) : TapItem.None;
        }

        /// <summary>The whole segment being recited: its last word and how many words.</summary>
        public bool Due(double t, out TapItem last, out int n)
        {
            var first = Next(t);
            last = first.IsNone ? first : _text.EndOf(first, Size);
            n = last.word - first.word + 1;
            return !first.IsNone;
        }

        // ---------------------------------------------------------------- tapping
        /// <summary>Word <paramref name="item"/> ended at t. Words between the expected one and this one share the time.</summary>
        public bool Tap(TapItem item, double t, double rate = 1.0)
        {
            if (item.IsNone) return false;
            int keep = KeptCount(t);
            var kept = Taps.GetRange(0, keep);
            var last = keep > 0 ? kept[keep - 1] : null;
            var due = Next(t);
            var words = _text.Book(item.book);
            if (last != null && t - EndOf(last) < Bounce) return false;
            Remember();
            int first = item.word;
            bool near = !due.IsNone && due.book == item.book && item.word >= due.word
                && (item.word - due.word <= Math.Max(FillWords, Size - 1) || (Size == 0 && words[due.word].Ayah == words[item.word].Ayah));
            if (near) first = due.word;
            else while (first > 0 && words[first - 1].Ayah == words[item.word].Ayah && (Size == 0 || item.word - first + 1 < Size)) first--;
            bool follows = last != null && _text.Follow(last.item).Same(item.At(first));
            double from = follows ? -1.0 : From;

            var parts = new List<(int a, int b)>();
            for (int i = first; i <= item.word;)
            {
                int end = Math.Min(item.word, _text.EndOf(item.At(i), Size).word);
                parts.Add((i, end));
                i = end + 1;
            }
            var at = Share(parts.Select(p => _text.Weight(item.book, p.a, p.b)).ToList(),
                Math.Max(last != null ? EndOf(last) : 0.0, Math.Max(0.0, from)), t, Gaps);
            for (int k = 0; k < parts.Count; k++)
                kept.Add(new TapMark
                {
                    id = ++_ids, t = k + 1 < parts.Count ? at[k + 1] : t, rate = rate, pass = Pass, shared = k < parts.Count - 1,
                    from = k > 0 ? -1.0 : from, solo = Size == 1, n = parts[k].b - parts[k].a + 1, item = item.At(parts[k].b)
                });
            Taps = kept;
            Cursor = TapItem.None;
            From = -1.0;
            return true;
        }

        /// <summary>The arrow was held from a to b: a silence; one that was found there already is only made longer. No undo step of its own.</summary>
        public void Silence(double a, double b)
        {
            var on = Gaps.Where(g => g.end > a && g.start < b).ToList();
            if (on.Count > 0)
            {
                double g0 = on[0].start, g1 = on[on.Count - 1].end;
                a = a < g0 - Near ? a : g0;
                b = b > g1 + Near ? b : g1;
            }
            var gaps = Gaps.Where(g => !on.Contains(g)).ToList();
            gaps.Add((a, b));
            gaps.Sort((x, y) => x.start.CompareTo(y.start));
            Gaps = gaps;
        }

        /// <summary>A silence set with its button. Resized words keep their times by themselves, so they are cut here.</summary>
        public void Quiet(double a, double b)
        {
            Remember();
            Silence(a, b);
            Taps = Taps.Select(x =>
            {
                if (!x.resized || x.n > 1 || x.end <= a || x.start >= b) return x;
                double l = a - x.start, r = x.end - b;
                return Math.Max(l, r) < 0.05 ? x : l >= r ? x.With(x.start, a) : x.With(b, x.end);
            }).ToList();
        }

        // ---------------------------------------------------------------- resizing
        private struct Part { public bool Gap; public int I; public double Start, End; }

        private static double Room(Part x) => Math.Min(MinWord, x.End - x.Start);

        /// <summary>What an edge drag started from; every move is computed from it.</summary>
        public sealed class Grab
        {
            internal List<TapMark> Taps;
            internal List<(double start, double end)> Gaps;
            internal List<TapSegment> Segments;
            internal bool Gap;
            internal int Index;
        }

        public Grab BeginResize(List<TapSegment> segments, bool gap, int index) =>
            new Grab { Taps = Taps, Gaps = Gaps, Segments = segments, Gap = gap, Index = index };

        /// <summary>
        /// One edge of a segment moved to <paramref name="at"/>. A touching neighbour gives or takes the time, else the edge
        /// moves alone up to it. Words touched by this keep their times from now on. The caller took the undo step.
        /// </summary>
        public void Resize(Grab grab, CaptionEdge edge, double at, double duration)
        {
            var gaps = grab.Gaps;
            var all = grab.Segments.Select((w, i) => new Part { I = i, Start = w.Start, End = w.End })
                .Concat(gaps.Select((g, i) => new Part { Gap = true, I = i, Start = g.start, End = g.end })).ToList();
            bool end = edge == CaptionEdge.End;
            int me = all.FindIndex(x => x.Gap == grab.Gap && x.I == grab.Index);
            if (me < 0) return;
            var mine = all[me];
            int around = !mine.Gap ? -1 : all.FindIndex(x => !x.Gap && mine.Start > x.Start + 0.02 && mine.End < x.End - 0.02);
            List<(double start, double end)> Inner(Part x) => x.Gap ? new List<(double start, double end)>()
                : gaps.Where(g => g.start > x.Start + 0.02 && g.end < x.End - 0.02).ToList();
            int right = -1, left = -1;
            for (int k = 0; k < all.Count; k++)
            {
                if (k == me || k == around) continue;
                if (all[k].Start >= mine.End - 0.02 && (right < 0 || all[k].Start < all[right].Start)) right = k;
                if (all[k].End <= mine.Start + 0.02 && (left < 0 || all[k].End > all[left].End)) left = k;
            }
            int n = end ? right : left;
            bool touch = n >= 0 && Math.Abs(end ? all[n].Start - mine.End : mine.Start - all[n].End) < 0.02;
            var own = Inner(mine);
            var its = touch ? Inner(all[n]) : new List<(double start, double end)>();
            double lo, hi;
            if (end)
            {
                lo = (own.Count > 0 ? own[own.Count - 1].end : mine.Start) + Room(mine);
                hi = n < 0 ? duration : touch ? (its.Count > 0 ? its[0].start : all[n].End) - Room(all[n]) : all[n].Start;
                if (around >= 0) hi = Math.Min(hi, all[around].End - MinWord);
            }
            else
            {
                hi = (own.Count > 0 ? own[0].start : mine.End) - Room(mine);
                lo = n < 0 ? 0.0 : touch ? (its.Count > 0 ? its[its.Count - 1].end : all[n].Start) + Room(all[n]) : all[n].End;
                if (around >= 0) lo = Math.Max(lo, all[around].Start + MinWord);
            }
            at = Math.Min(hi, Math.Max(lo, at));
            var taps = new List<TapMark>(grab.Taps);
            var newGaps = new List<(double start, double end)>(gaps);
            void Put(Part x, double start, double stop)
            {
                if (x.Gap) newGaps[x.I] = (start, stop);
                else taps[x.I] = grab.Taps[x.I].With(start, stop);
            }
            if (mine.Gap) // the words beside it are not pulled along by the moved silence
                foreach (int k in new[] { left, right }) if (k >= 0 && !all[k].Gap) Put(all[k], all[k].Start, all[k].End);
            Put(mine, end ? mine.Start : at, end ? at : mine.End);
            if (touch) Put(all[n], end ? at : all[n].Start, end ? all[n].End : at);
            Taps = taps;
            Gaps = newGaps;
        }

        /// <summary>A deleted word leaves its time empty; a deleted silence goes to the words beside it.</summary>
        public void Remove(List<TapSegment> segments, bool gap, int i)
        {
            Remember();
            if (!gap)
            {
                var taps = new List<TapMark>(Taps);
                if (i + 1 < segments.Count) taps[i + 1] = taps[i + 1].With(segments[i + 1].Start, segments[i + 1].End);
                taps.RemoveAt(i);
                Taps = taps;
                return;
            }
            var (a, b) = Gaps[i];
            int p = segments.FindIndex(w => Math.Abs(w.End - a) < 0.02), q = segments.FindIndex(w => Math.Abs(w.Start - b) < 0.02);
            if (p >= 0 && q >= 0 && Taps[q].resized)
            {
                Taps = new List<TapMark>(Taps);
                Taps[p] = Taps[p].With(segments[p].Start, b);
            }
            Gaps = new List<(double start, double end)>(Gaps);
            Gaps.RemoveAt(i);
        }

        /// <summary>
        /// A silence put in at time t ends there, like a tapped segment: it reaches back to the end of the segment before.
        /// Where segments are timed already it takes the last <paramref name="len"/> seconds, never a whole word or another
        /// silence. False = no room.
        /// </summary>
        public static bool SilenceBefore(IList<(double start, double end)> gaps, IList<TapSegment> segments, double t, out double start, double len = 0.5)
        {
            TapSegment? word = null;
            bool timed = false;
            foreach (var w in segments)
            {
                if (w.Start < t - 0.2) word = w;
                if (w.Start < t && t < w.End) timed = true;
            }
            double quiet = 0.0;
            foreach (var g in gaps) if (g.end <= t) quiet = Math.Max(quiet, g.end);
            bool free = !timed && (word == null || word.Value.End < t - 0.09);
            start = Math.Max(quiet, free ? word?.End ?? 0.0 : Math.Max(t - len, word != null ? word.Value.Start + MinWord : 0.0));
            return t - start >= 0.09;
        }

        // ---------------------------------------------------------------- times
        /// <summary>Start times of words with these weights inside a..b, spread over the voiced time only.</summary>
        public static List<double> Share(IList<int> weights, double a, double b, IList<(double start, double end)> gaps)
        {
            var voiced = new List<(double start, double end)>();
            double at = a;
            foreach (var g in gaps)
            {
                if (g.end <= a || g.start >= b) continue;
                if (g.start > at) voiced.Add((at, g.start));
                at = Math.Max(at, g.end);
            }
            if (at < b) voiced.Add((at, b));
            if (voiced.Count == 0) voiced.Add((a, b));
            double total = voiced.Sum(v => v.end - v.start), sum = weights.Sum(), done = 0;
            var starts = new List<double>();
            foreach (int w in weights)
            {
                double left = total * done / sum, found = voiced[voiced.Count - 1].end;
                done += w;
                foreach (var v in voiced)
                {
                    if (left < v.end - v.start - 1e-9) { found = v.start + left; break; }
                    left -= v.end - v.start;
                }
                starts.Add(found);
            }
            return starts;
        }

        /// <summary>How late this user taps, in real seconds: taps at a silence, against where the voice really ends. Null = fewer than 3.</summary>
        public static double? Reaction(IList<TapMark> taps, IList<(double start, double end)> gaps)
        {
            var late = new List<double>();
            foreach (var g in gaps)
            {
                double? best = null;
                foreach (var x in taps)
                {
                    if (x.shared) continue;
                    double d = (x.t - g.start) / x.rate;
                    if (d > -0.4 && d < 0.9 && (best == null || Math.Abs(d) < Math.Abs(best.Value))) best = d;
                }
                if (best != null) late.Add(best.Value);
            }
            if (late.Count < 3) return null;
            late.Sort();
            return Math.Min(0.5, Math.Max(-0.1, late[late.Count / 2]));
        }

        /// <summary>
        /// Taps as timed segments: shifted by the reaction time, ended where a nearby silence starts. A single word never
        /// runs through a silence (it keeps its longest voiced part); a longer segment may hold silences. Resized ones stay.
        /// </summary>
        public List<TapSegment> Segments(double delay, double duration)
        {
            var result = new List<TapSegment>(Taps.Count);
            double prev = 0.0;
            for (int n = 0; n < Taps.Count; n++)
            {
                var x = Taps[n];
                void Add(double s, double e) => result.Add(new TapSegment { Id = x.id, Item = x.item, N = x.n, Solo = x.solo, Shared = x.shared, Start = s, End = e });
                if (x.resized)
                {
                    double start = Math.Max(prev, x.start);
                    prev = Math.Max(start + 0.05, x.end);
                    Add(start, prev);
                    continue;
                }
                double from = Math.Min(Math.Max(prev, Math.Max(0.0, x.from)), Math.Max(prev, x.t - 0.05));
                double end = x.shared ? x.t : x.t - delay * x.rate;
                foreach (var g in Gaps)
                {
                    if (g.start - Near > end) break;
                    if (g.start > from + 0.05 && end < g.end + Near) { end = g.start; break; }
                }
                double limit = n + 1 < Taps.Count && Taps[n + 1].resized ? Taps[n + 1].start : end;
                end = Math.Min(duration, Math.Max(from + 0.05, Math.Min(end, limit)));
                if (x.n > 1)
                {
                    double start = from;
                    foreach (var g in Gaps)
                        if (g.start <= from + 0.05 && g.end > from) { if (g.end < end - 0.05) start = g.end; break; }
                    Add(start, end);
                }
                else
                {
                    double bestStart = from, bestEnd = end, size = 0.0, at = from;
                    void Keep(double stop) { if (stop - at > size) { size = stop - at; bestStart = at; bestEnd = stop; } }
                    bool open = true;
                    foreach (var g in Gaps)
                    {
                        if (g.end <= at) continue;
                        Keep(Math.Min(g.start, end));
                        if (g.start >= end) { open = false; break; }
                        at = Math.Max(at, g.end);
                    }
                    if (open) Keep(end);
                    Add(bestStart, bestEnd);
                }
                prev = end;
            }
            return result;
        }

        /// <summary>Where the segment being recited at t (not tapped yet) started; false = silence, or it is timed already.</summary>
        public bool Live(IList<TapSegment> segments, double t, int words, out double start)
        {
            double lastEnd = segments.Count > 0 ? segments[segments.Count - 1].End : 0.0;
            start = Math.Max(lastEnd, Math.Max(0.0, From));
            if (segments.Count > 0 && t < lastEnd) return false;
            foreach (var g in Gaps)
            {
                if (g.start > t) break;
                if (g.end > start && (words == 1 || g.start <= start + 0.05)) start = Math.Max(start, t < g.end ? t : g.end);
            }
            return start < t;
        }
    }
}
