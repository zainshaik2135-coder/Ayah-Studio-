using System;
using System.Collections.Generic;

namespace AyahStudio.Editor
{
    /// <summary>
    /// The silences of a recitation, read from the same waveform the caption timeline draws, and AI words placed
    /// between them: a word never runs through a silence, the next one starts where the voice starts again. Pure.
    /// </summary>
    public static class SpeechGaps
    {
        /// <summary>Shorter quiet is a consonant inside the recitation (measured: up to 0.26 s), not a stop.</summary>
        public const double MinSilence = 0.3;
        // Quiet = this far below the file's loud speech, or below the loud speech around it (echo and music never go silent).
        private const float BelowFile = 22f, BelowLocal = 12f;
        private const double LocalSeconds = 1.5;
        /// <summary>Voice without a word of its own up to this long belongs to the word before it (a held sound) or after it.</summary>
        private const double MaxTail = 1.0, MaxLead = 0.5;
        private const double MinVoice = 0.05;

        /// <summary>Silences between <paramref name="from"/> and <paramref name="to"/> (seconds), in order.</summary>
        public static List<(double start, double end)> Find(float[] peaks, double perSecond, double from, double to)
        {
            var gaps = new List<(double, double)>();
            if (peaks == null || perSecond <= 0) return gaps;
            int first = Math.Max(0, (int)Math.Floor(from * perSecond)), last = Math.Min(peaks.Length, (int)Math.Ceiling(to * perSecond));
            int n = last - first;
            if (n < 2) return gaps;

            int half = Math.Max(1, (int)Math.Round(0.02 * perSecond)); // 50 ms mean
            var raw = new float[n];
            for (int i = 0; i < n; i++) raw[i] = 20f * (float)Math.Log10(Math.Abs(peaks[first + i]) + 1e-6f);
            var db = new float[n];
            for (int i = 0; i < n; i++)
            {
                float sum = 0f; int count = 0;
                for (int k = Math.Max(0, i - half); k <= Math.Min(n - 1, i + half); k++) { sum += raw[k]; count++; }
                db[i] = sum / count;
            }
            float file = Percentile(db, 0, n, 0.9f) - BelowFile;
            int around = Math.Max(1, (int)Math.Round(LocalSeconds * perSecond)), step = Math.Max(1, (int)Math.Round(0.1 * perSecond));
            float local = 0f;
            int quietFrom = -1;
            for (int i = 0; i <= n; i++)
            {
                bool quiet = false;
                if (i < n)
                {
                    if (i % step == 0)
                    {
                        int a = Math.Max(0, i - around), b = Math.Min(n, i + around + 1);
                        local = Percentile(db, a, b - a, 0.8f) - BelowLocal;
                    }
                    quiet = db[i] < file || db[i] < local;
                }
                if (quiet) { if (quietFrom < 0) quietFrom = i; continue; }
                if (quietFrom >= 0 && (i - quietFrom) / perSecond >= MinSilence - 1e-9)
                    gaps.Add(((first + quietFrom) / perSecond, (first + i) / perSecond));
                quietFrom = -1;
            }
            return gaps;
        }

        private static float Percentile(float[] v, int at, int count, float q)
        {
            var sorted = new float[count];
            Array.Copy(v, at, sorted, 0, count);
            Array.Sort(sorted);
            return sorted[Math.Min(count - 1, (int)(count * q))];
        }

        /// <summary>
        /// Copies of <paramref name="words"/> (in time order) fitted between the silences. A word the aligner let run
        /// through a silence keeps its longest voiced part; the voice on the other side goes to the word beside it.
        /// </summary>
        public static List<AiWord> Fit(IList<AiWord> words, IList<(double start, double end)> gaps)
        {
            var fitted = new List<AiWord>();
            foreach (var w in words)
                fitted.Add(new AiWord { surah = w.surah, ayah = w.ayah, word = w.word, text = w.text, start = w.start, end = w.end, estimated = w.estimated });
            if (gaps == null || gaps.Count == 0) return fitted;

            foreach (var w in fitted)
            {
                double bestStart = w.start, bestEnd = w.end, best = 0, at = w.start;
                foreach (var g in gaps)
                {
                    if (g.end <= w.start) continue;
                    if (g.start >= w.end) break;
                    Keep(at, g.start);
                    at = g.end;
                }
                Keep(at, w.end);
                if (best < MinVoice) continue; // all in silence: no better place is known
                w.start = bestStart;
                w.end = bestEnd;

                void Keep(double a, double b)
                {
                    if (b - a <= best) return;
                    best = b - a; bestStart = a; bestEnd = b;
                }
            }
            for (int i = 0; i < fitted.Count; i++)
            {
                var w = fitted[i];
                // The voice right before the word: back to the silence, when no other word owns it.
                double before = i > 0 ? fitted[i - 1].end : double.NegativeInfinity, opens = double.NaN;
                foreach (var g in gaps) { if (g.end > w.start + 1e-9) break; opens = g.end; }
                if (opens >= before - 1e-9 && w.start - opens <= MaxLead) w.start = opens;
                // The voice right after it: up to the silence or the next word.
                double after = i + 1 < fitted.Count ? fitted[i + 1].start : double.PositiveInfinity;
                foreach (var g in gaps)
                {
                    if (g.start < w.end - 1e-9) continue;
                    after = Math.Min(after, g.start);
                    break;
                }
                if (after > w.end && after - w.end <= MaxTail) w.end = after;
            }
            return fitted;
        }

        /// <summary>True when a silence lies between the two times.</summary>
        public static bool Between(IList<(double start, double end)> gaps, double a, double b)
        {
            if (gaps != null)
                foreach (var g in gaps) if (g.start < b - 1e-6 && g.end > a + 1e-6) return true;
            return false;
        }
    }
}
