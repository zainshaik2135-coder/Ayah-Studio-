using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Which recited word each word of a translation sentence belongs to, found through the word meanings bundled for
    /// the same language ("Guide us to the straight path": straight goes to the third Arabic word, path to the second).
    /// One pass over the sentence: equal or related words pull to their meaning, the place in the sentence decides the
    /// rest, and neighbours stay together unless there is a reason to part (cheapest after a comma). Pure.
    /// </summary>
    public static class TranslationMatch
    {
        private const double Off = 2.5, OffMatched = 1.2, Unmatched = 0.3, NoMeaning = 0.4, Step = 0.6, StepAfterStop = 0.1,
            Skip = 0.12, Back = 0.5;
        private const string Stops = ",;.:،؛۔!?؟";

        // The bundled English meanings say "Most Gracious, Most Merciful"; translations word the two names differently.
        private static readonly Dictionary<string, string> Same = new Dictionary<string, string>
        {
            { "entirely", "gracious" }, { "beneficent", "gracious" }, { "compassionate", "gracious" }, { "especially", "merciful" }
        };

        /// <summary>The recited word (index in <paramref name="meanings"/>) of each token; null when too little matches to tell.</summary>
        public static int[] Align(string[] tokens, string[] meanings)
        {
            int n = tokens?.Length ?? 0, words = meanings?.Length ?? 0;
            if (n == 0 || words == 0) return null;
            var t = new string[n];
            var count = new Dictionary<string, int>();
            double total = 0, totalMeaning = 0;
            for (int i = 0; i < n; i++)
            {
                t[i] = Plain(tokens[i]);
                count[t[i]] = count.TryGetValue(t[i], out int c) ? c + 1 : 1;
                total += Math.Max(1, t[i].Length);
            }
            var m = new string[words][];
            var meaningCount = new Dictionary<string, int>();
            var place = new double[words];
            foreach (string s in meanings) totalMeaning += Math.Max(1, s?.Length ?? 0);
            double before = 0;
            for (int k = 0; k < words; k++)
            {
                m[k] = CaptionWordEffects.Tokens(meanings[k]);
                for (int j = 0; j < m[k].Length; j++)
                {
                    m[k][j] = Plain(m[k][j]);
                    meaningCount[m[k][j]] = meaningCount.TryGetValue(m[k][j], out int c) ? c + 1 : 1;
                }
                double length = Math.Max(1, meanings[k]?.Length ?? 0);
                place[k] = (before + length / 2) / totalMeaning;
                before += length;
            }

            var best = new double[words];
            var next = new double[words];
            var alike = new double[words];
            var back = new int[n, words];
            int matched = 0, real = 0;
            before = 0;
            for (int i = 0; i < n; i++)
            {
                double length = Math.Max(1, t[i].Length), at = (before + length / 2) / total;
                before += length;
                int hits = 0;
                for (int k = 0; k < words; k++)
                {
                    alike[k] = 0;
                    foreach (string other in m[k]) alike[k] = Math.Max(alike[k], Alike(t[i], other));
                    if (alike[k] > 0) hits++;
                }
                if (t[i].Length > 0) { real++; if (hits > 0) matched++; }
                // Said more often than the meanings have it: it tells little about where it belongs.
                double repeated = Math.Max(1.0, count[t[i]] / (double)Math.Max(1, meaningCount.TryGetValue(t[i], out int has) ? has : 0));
                double weight = hits == 0 ? 0 : Math.Min(t[i].Length, 6) / 2.0 / Math.Sqrt(hits) / (repeated * repeated * repeated);
                double step = i > 0 && tokens[i].Length > 0 && Stops.IndexOf(tokens[i - 1][tokens[i - 1].Length - 1]) >= 0 ? StepAfterStop : Step;
                for (int k = 0; k < words; k++)
                {
                    double cost = 0;
                    if (t[i].Length > 0)
                    {
                        cost = (hits == 1 && repeated <= 1 && alike[k] > 0 ? OffMatched : Off) * Math.Abs(at - place[k]) - weight * alike[k];
                        if (hits > 0 && alike[k] == 0) cost += Unmatched;
                        if (m[k].Length == 0) cost += NoMeaning;
                    }
                    if (i == 0) { next[k] = cost + 0.15 * k; continue; }
                    double least = best[k];
                    int from = k;
                    for (int j = 0; j < words; j++)
                    {
                        if (j == k) continue;
                        double c = best[j] + step + (j < k ? Skip * (k - j - 1) : Back + Skip * (j - k - 1));
                        if (c < least) { least = c; from = j; }
                    }
                    next[k] = least + cost;
                    back[i, k] = from;
                }
                (best, next) = (next, best);
            }
            if (matched * 4 < real) return null;
            var result = new int[n];
            int word = 0;
            for (int k = 1; k < words; k++) if (best[k] < best[word]) word = k;
            for (int i = n - 1; i >= 0; i--)
            {
                result[i] = word;
                if (i > 0) word = back[i, word];
            }
            return result;
        }

        private static double Alike(string a, string b)
        {
            if (a.Length == 0 || b.Length == 0) return 0;
            if (a == b || (Same.TryGetValue(a, out var s) && s == b)) return 1;
            int shared = 0, shorter = Math.Min(a.Length, b.Length);
            while (shared < shorter && a[shared] == b[shared]) shared++;
            return shared >= 4 && shared >= 0.6 * shorter && shared >= 0.45 * Math.Max(a.Length, b.Length) ? 0.75 : 0;
        }

        /// <summary>Letters and digits only, lower case, without accents.</summary>
        private static string Plain(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            var sb = new StringBuilder(s.Length);
            foreach (char c in s.ToLowerInvariant().Normalize(NormalizationForm.FormD))
                if (char.IsLetterOrDigit(c) && CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark) sb.Append(c);
            return sb.ToString();
        }
    }
}
