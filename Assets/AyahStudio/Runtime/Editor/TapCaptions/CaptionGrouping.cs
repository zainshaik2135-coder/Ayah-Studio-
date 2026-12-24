using System;
using System.Collections.Generic;
using System.Linq;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Captions of any number of words out of timed words (pure): from the taps, and again from the captions themselves,
    /// so tapped and AI captions are grouped the same way. Only words with a time of their own move between captions: a
    /// caption of several words without word times stays as it is. A caption never crosses an ayah.
    /// </summary>
    public static class CaptionGrouping
    {
        public const int FullAyah = 0;

        private struct Word { public TapItem Item; public double Start, End; public ManualCaption Source; }

        /// <summary>Segments of a recording as captions, cut to the clip. Single words are grouped by <paramref name="size"/>.</summary>
        public static List<ManualCaption> FromSegments(TapText text, IList<TapSegment> segments, double floor, double ceiling, int size)
        {
            var result = new List<ManualCaption>();
            var run = new List<Word>();
            foreach (var s in segments)
            {
                double start = Math.Max(floor, s.Start), end = Math.Min(ceiling, s.End);
                if (end - start < 0.04) continue;
                if (s.Solo)
                {
                    var w = new Word { Item = s.Item, Start = start, End = end };
                    if (run.Count > 0 && !Joins(text, run[run.Count - 1], w)) Cut(text, run, size, result);
                    run.Add(w);
                    continue;
                }
                Cut(text, run, size, result);
                var c = Shape(text, s.First, s.Item);
                c.start = start; c.end = end;
                result.Add(c);
            }
            Cut(text, run, size, result);
            return result;
        }

        /// <summary>The same words cut into captions of another size. Captions that stay the same are the same objects.</summary>
        public static List<ManualCaption> Regroup(TapText text, IList<ManualCaption> captions, int size)
        {
            var result = new List<ManualCaption>();
            var runs = Runs(text, captions, out var untimed);
            foreach (var run in runs) Cut(text, run, size, result);
            return Sorted(result, untimed);
        }

        /// <summary>One caption gets <paramref name="by"/> words more (or less); the words after it in the ayah are cut again by <paramref name="size"/>.</summary>
        public static List<ManualCaption> Resize(TapText text, IList<ManualCaption> captions, string id, int by, int size)
        {
            var result = new List<ManualCaption>();
            var runs = Runs(text, captions, out var untimed);
            foreach (var run in runs)
            {
                int at = run.FindIndex(w => w.Source.id == id);
                if (at < 0) { Keep(run, result); continue; }
                int count = run.Count(w => w.Source.id == id);
                int next = Math.Max(1, Math.Min(run.Count - at, count + by));
                Keep(run.GetRange(0, at), result);
                result.Add(Make(text, run.GetRange(at, next)));
                Cut(text, run.GetRange(at + next, run.Count - at - next), size, result);
            }
            return Sorted(result, untimed);
        }

        private static List<ManualCaption> Sorted(List<ManualCaption> result, List<ManualCaption> untimed)
        {
            result.AddRange(untimed);
            return result.OrderBy(c => c.start).ToList();
        }

        /// <summary>Whether a caption can give a word away, or take the next one.</summary>
        public static (bool less, bool more) Room(TapText text, IList<ManualCaption> captions, string id)
        {
            foreach (var run in Runs(text, captions, out _))
            {
                int last = run.FindLastIndex(w => w.Source.id == id);
                if (last >= 0) return (run.Count(w => w.Source.id == id) > 1, last < run.Count - 1);
            }
            return (false, false);
        }

        /// <summary>Words per caption now: 0 = full ayahs, -1 = no caption has word times.</summary>
        public static int SizeOf(TapText text, IList<ManualCaption> captions)
        {
            var runs = Runs(text, captions, out _);
            if (runs.Count == 0) return -1;
            int most = runs.Max(r => r.GroupBy(w => w.Source).Max(g => g.Count()));
            return most > 1 && runs.All(r => r.All(w => w.Source == r[0].Source)) ? FullAyah : most;
        }

        /// <summary>The longest ayah among these captions' surahs: the most words one can hold.</summary>
        public static int Longest(TapText text, IList<ManualCaption> captions)
        {
            int most = 5; // the isti'adha
            foreach (int s in captions.Where(c => c.kind == ManualCaptionKind.Words).Select(c => c.surah).Distinct())
                most = Math.Max(most, text.LongestAyah(s));
            return most;
        }

        // ---------------------------------------------------------------- words
        private static bool Joins(TapText text, Word a, Word b) =>
            a.Item.book == b.Item.book && b.Item.word == a.Item.word + 1 && text.Word(a.Item).Ayah == text.Word(b.Item).Ayah;

        /// <summary>Words that follow each other in one ayah, in time order.</summary>
        private static List<List<Word>> Runs(TapText text, IList<ManualCaption> captions, out List<ManualCaption> untimed)
        {
            untimed = new List<ManualCaption>();
            var runs = new List<List<Word>>();
            List<Word> run = null;
            foreach (var c in captions.OrderBy(c => c.start))
            {
                var words = WordsOf(text, c);
                if (words == null) { untimed.Add(c); run = null; continue; }
                if (run == null || !Joins(text, run[run.Count - 1], words[0])) runs.Add(run = new List<Word>());
                run.AddRange(words);
            }
            return runs;
        }

        private static List<Word> WordsOf(TapText text, ManualCaption c)
        {
            int count = CaptionWords.Count(c);
            if (count == 0) return null;
            bool ofAyah = c.kind == ManualCaptionKind.Words;
            int book = ofAyah ? c.surah : CaptionPhrases.ByKey(c.phraseKey)?.Book ?? TapItem.Bismillah;
            int ayah = ofAyah ? c.ayah : 0, first = ofAyah || c.phraseWords > 0 ? c.startWord : 0;
            var words = text.Book(book);
            var edges = CaptionWords.Edges(c);
            var ends = CaptionWords.Ends(c, edges);
            var list = new List<Word>();
            for (int i = 0; i < words.Length; i++)
            {
                var w = words[i];
                if (w.Ayah != ayah || w.Index < first || w.Index > first + count - 1) continue;
                list.Add(new Word
                {
                    Item = new TapItem(book, i), Source = c,
                    Start = edges[Math.Max(0, w.First - first)], End = ends[Math.Min(count - 1, w.Last - first)]
                });
            }
            return list.Count == 0 || (list.Count > 1 && !CaptionWords.Timed(c)) ? null : list;
        }

        /// <summary>Whole captions, unchanged.</summary>
        private static void Keep(List<Word> words, List<ManualCaption> result)
        {
            foreach (var w in words) if (result.Count == 0 || result[result.Count - 1] != w.Source) result.Add(w.Source);
        }

        /// <summary>Cuts the run into captions and empties it.</summary>
        private static void Cut(TapText text, List<Word> run, int size, List<ManualCaption> result)
        {
            for (int i = 0; i < run.Count;)
            {
                int n = size <= FullAyah ? run.Count - i : Math.Min(size, run.Count - i);
                result.Add(Make(text, run.GetRange(i, n)));
                i += n;
            }
            run.Clear();
        }

        /// <summary>The words [first..last] of one ayah or opener as a caption without times.</summary>
        public static ManualCaption Shape(TapText text, TapItem first, TapItem last)
        {
            var a = text.Word(first);
            var c = new ManualCaption { startWord = a.First, endWord = text.Word(last).Last };
            if (first.IsOpener)
            {
                c.kind = ManualCaptionKind.Phrase;
                c.phraseKey = CaptionPhrases.ByBook(first.book)?.Key ?? ManualCaption.PhraseBismillah;
                int n = last.word - first.word + 1;
                c.phraseWords = n == text.Book(first.book).Length ? 0 : n;
            }
            else
            {
                c.kind = ManualCaptionKind.Words;
                c.surah = first.book;
                c.ayah = a.Ayah;
            }
            return c;
        }

        private static ManualCaption Make(TapText text, List<Word> words)
        {
            var source = words[0].Source;
            var c = Shape(text, words[0].Item, words[words.Count - 1].Item);
            if (source != null && source.startWord == c.startWord && CaptionWords.Count(source) == CaptionWords.Count(c)
                && words.All(w => w.Source == source)) return source;
            if (source != null) // the look stays with the words; the own wording and the id belong to the old range
            {
                var look = UnityEngine.JsonUtility.FromJson<ManualCaption>(UnityEngine.JsonUtility.ToJson(source)); // no shared lists
                c.hasPlacement = look.hasPlacement;
                c.placement = look.placement;
                c.arabicStyle = look.arabicStyle;
                c.translationStyle = look.translationStyle;
                c.overlayStyle = look.overlayStyle;
            }
            c.start = words[0].Start;
            c.end = words[words.Count - 1].End;
            // One cut per canonical word; a mark takes no time beside its word.
            var starts = new List<double>();
            var ends = new List<double>();
            foreach (var w in words)
            {
                var t = text.Word(w.Item);
                for (int k = t.First; k <= t.Last; k++)
                {
                    starts.Add(k <= t.Index ? w.Start : w.End);
                    ends.Add(k < t.Index ? w.Start : w.End);
                }
            }
            for (int k = 1; k < starts.Count; k++)
            {
                c.wordCuts.Add(starts[k]);
                c.wordEnds.Add(starts[k] - ends[k - 1] > 0.02 ? ends[k - 1] : starts[k]);
            }
            return c;
        }

        /// <summary>Changes whenever a caption's words, times or look do (not with its id).</summary>
        public static string Fingerprint(IEnumerable<ManualCaption> captions)
        {
            ulong hash = 14695981039346656037UL;
            foreach (var c in captions.OrderBy(c => c.start))
            {
                string json = UnityEngine.JsonUtility.ToJson(c);
                if (!string.IsNullOrEmpty(c.id)) json = json.Replace(c.id, string.Empty);
                foreach (char ch in json) hash = (hash ^ ch) * 1099511628211UL;
            }
            return hash.ToString("x");
        }
    }
}
