using System;
using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Word timing inside one caption (pure). Stored: where each word after the first starts
    /// (<see cref="ManualCaption.wordCuts"/>, media seconds) and, where the reciter is silent before it, where the word
    /// before it stops (<see cref="ManualCaption.wordEnds"/>). The first word starts and the last one ends with the
    /// caption. A caption without cuts shows equal shares until the user or the aligner times it.
    /// </summary>
    public static class CaptionWords
    {
        public const double MinWord = 0.05;
        private const double Eps = 1e-6;

        /// <summary>Canonical words in a caption (A'udhu 5, Bismillah 4, silence 0).</summary>
        public static int Count(ManualCaption c)
        {
            if (c == null) return 0;
            if (c.kind == ManualCaptionKind.Words) return Math.Max(1, c.endWord - c.startWord + 1);
            if (c.kind == ManualCaptionKind.Phrase) return c.phraseWords > 0 ? c.phraseWords : CaptionPhrases.ByKey(c.phraseKey)?.WordCount ?? 4;
            return 0;
        }

        public static bool Timed(ManualCaption c) => c?.wordCuts != null && c.wordCuts.Count == Count(c) - 1 && c.wordCuts.Count > 0;

        /// <summary>
        /// Count + 1 edges: word k starts at [k]; the last is the caption's end. Stored cuts are kept as they are; when
        /// the caption was trimmed past some of them they are squeezed here, so trimming back out restores the words.
        /// </summary>
        public static double[] Edges(ManualCaption c)
        {
            int n = Count(c);
            if (n == 0) return new double[0];
            var e = new double[n + 1];
            double length = Math.Max(0.0, c.end - c.start), min = Math.Min(MinWord, length / n);
            bool timed = Timed(c);
            e[0] = c.start;
            e[n] = c.end;
            for (int k = 1; k < n; k++)
            {
                double at = timed ? c.wordCuts[k - 1] : c.start + length * k / n;
                e[k] = Math.Max(e[k - 1] + min, Math.Min(c.end - (n - k) * min, at));
            }
            return e;
        }

        /// <summary>Where each word stops, for the starts in <paramref name="edges"/>: the next word's start, or earlier at a silence.</summary>
        public static double[] Ends(ManualCaption c, double[] edges)
        {
            int n = Math.Max(0, edges.Length - 1);
            var ends = new double[n];
            bool stored = Timed(c) && c.wordEnds != null && c.wordEnds.Count == n - 1;
            for (int k = 0; k < n; k++)
            {
                ends[k] = edges[k + 1];
                if (stored && k < n - 1)
                    ends[k] = Math.Min(edges[k + 1], Math.Max(Math.Min(edges[k + 1], edges[k] + MinWord), c.wordEnds[k]));
            }
            return ends;
        }

        /// <summary>True when word <paramref name="cut"/> starts after a silence.</summary>
        public static bool HasGap(ManualCaption c, int cut)
        {
            if (cut < 1 || cut >= Count(c)) return false;
            var e = Edges(c);
            return e[cut] - Ends(c, e)[cut - 1] > Eps;
        }

        /// <summary>
        /// Moves the cut before word <paramref name="cut"/> (1..Count-1). <paramref name="side"/> null: the two words
        /// touch and stay touching, one gives the time the other takes. End = only the word before it stops
        /// earlier or later, Start = only the word after it starts earlier or later (a silence lies between them).
        /// Always stops at the next word on that side; no other word moves.
        /// </summary>
        public static bool MoveCut(ManualCaption c, int cut, double time, CaptionEdge? side = null)
        {
            int n = Count(c);
            if (cut < 1 || cut >= n) return false;
            var e = Edges(c);
            var ends = Ends(c, e);
            double min = Math.Min(MinWord, (e[cut + 1] - e[cut - 1]) / 2.0);
            double lo = e[cut - 1] + min, hi = ends[cut] - min;
            if (side == CaptionEdge.End) ends[cut - 1] = Math.Max(lo, Math.Min(e[cut], time));
            else
            {
                if (side == CaptionEdge.Start) lo = ends[cut - 1];
                e[cut] = Math.Max(lo, Math.Min(hi, time));
                if (side == null) ends[cut - 1] = e[cut];
            }
            c.wordCuts = new List<double>(n - 1);
            c.wordEnds = new List<double>(n - 1);
            for (int k = 1; k < n; k++) { c.wordCuts.Add(e[k]); c.wordEnds.Add(ends[k - 1]); }
            return true;
        }
    }
}
