using System;
using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>One recited word the aligner timed (media seconds). Mirrors AlignPipeline.kt's JSON.</summary>
    [Serializable]
    public class AiWord
    {
        public int surah;
        /// <summary>0 = the Bismillah before a surah, -1 = A'udhu.</summary>
        public int ayah;
        /// <summary>0-based canonical word index.</summary>
        public int word;
        public string text;
        public double start, end;
        /// <summary>The model did not write this word; it stands between two it did write.</summary>
        public bool estimated;
    }

    [Serializable]
    public class AiAlignment
    {
        public List<AiWord> words = new List<AiWord>();
        public long audioMs, modelMs, totalMs;
    }

    /// <summary>
    /// Timed words -> captions of the size the user chose: every N words, or the whole ayah. A caption is one
    /// contiguous run of words of one ayah, so it also ends where the reciter goes back or the ayah changes; a
    /// repeated phrase is captioned again. Every word keeps its own time and stops at a silence; a caption shows nothing
    /// in the silence after it. Captions never overlap. Pure.
    /// </summary>
    public static class AiCaptions
    {
        public const int FullAyah = 0;
        /// <summary>No known silence in between: a gap up to this long is closed, after a longer one the text stays this much.</summary>
        public const double BridgeSeconds = 1.0, LingerSeconds = 0.4;

        /// <param name="wordsPerCaption">1 or more, or <see cref="FullAyah"/>.</param>
        /// <param name="silences">The recording's silences (<see cref="SpeechGaps.Find"/>); null = not known.</param>
        public static List<ManualCaption> Build(IList<AiWord> words, double floor, double ceiling, int wordsPerCaption,
            IList<(double start, double end)> silences = null)
        {
            var sorted = new List<AiWord>();
            foreach (var w in words) if (w != null && w.start < ceiling && w.end > floor) sorted.Add(w);
            sorted.Sort((a, b) => a.start != b.start ? a.start.CompareTo(b.start) : a.end.CompareTo(b.end));
            sorted = SpeechGaps.Fit(sorted, silences);

            var result = new List<ManualCaption>();
            for (int i = 0; i < sorted.Count;)
            {
                bool opener = sorted[i].ayah <= 0; // A'udhu / Bismillah: always one caption
                int j = i;
                while (j + 1 < sorted.Count && Continues(sorted[j], sorted[j + 1])
                    && (opener || wordsPerCaption <= FullAyah || j - i + 1 < wordsPerCaption)) j++;
                if (opener) AddPhrase(result, sorted, i, j);
                else result.Add(WithCuts(new ManualCaption
                {
                    kind = ManualCaptionKind.Words, surah = sorted[i].surah, ayah = sorted[i].ayah,
                    startWord = sorted[i].word, endWord = sorted[j].word
                }, sorted, i, j));
                i = j + 1;
            }
            Time(result, floor, ceiling, silences);
            return result;
        }

        private static bool Continues(AiWord a, AiWord b) =>
            a.surah == b.surah && a.ayah == b.ayah && b.word == a.word + 1;

        private static void AddPhrase(List<ManualCaption> result, List<AiWord> w, int i, int j)
        {
            int heard = 0;
            for (int k = i; k <= j; k++) if (!w[k].estimated) heard++;
            if (heard < 3) return; // one or two stray words are not an opener
            result.Add(WithCuts(new ManualCaption
            {
                kind = ManualCaptionKind.Phrase,
                phraseKey = w[i].ayah == 0 ? ManualCaption.PhraseBismillah : ManualCaption.PhraseAuzubillah
            }, w, i, j));
        }

        /// <summary>Times the caption and its words; a word lasts until the next one starts, or until the silence before it.</summary>
        private static ManualCaption WithCuts(ManualCaption c, List<AiWord> w, int i, int j)
        {
            c.start = w[i].start;
            c.end = w[j].end;
            if (j - i + 1 == CaptionWords.Count(c)) // an opener with a word missing stays untimed
                for (int k = i + 1; k <= j; k++)
                {
                    c.wordCuts.Add(w[k].start);
                    c.wordEnds.Add(w[k].start - w[k - 1].end >= SpeechGaps.MinSilence - 1e-6 ? w[k - 1].end : w[k].start);
                }
            return c;
        }

        private static void Time(List<ManualCaption> caps, double floor, double ceiling, IList<(double start, double end)> silences)
        {
            for (int i = 0; i < caps.Count; i++)
            {
                var c = caps[i];
                c.start = Math.Max(c.start, i > 0 ? caps[i - 1].end : floor);
                double next = i + 1 < caps.Count ? Math.Min(ceiling, caps[i + 1].start) : ceiling;
                double end = Math.Min(c.end, next);
                bool bridge = i + 1 < caps.Count && next - end <= BridgeSeconds;
                if (!SpeechGaps.Between(silences, end, bridge ? next : end + LingerSeconds))
                    end = bridge ? next : Math.Min(next, end + LingerSeconds);
                c.end = Math.Min(ceiling, Math.Max(end, c.start + CaptionChain.MinDuration));
                if (c.end - c.start < CaptionChain.MinDuration - 1e-9) { caps.RemoveAt(i); i--; } // no room left before the clip's end
            }
        }
    }
}
