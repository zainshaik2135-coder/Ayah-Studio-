using System;
using System.Collections.Generic;
using AyahStudio.Editor;
using AyahStudio.Projects;
using NUnit.Framework;

namespace AyahStudio.Tests
{
    public class SpeechGapsTests
    {
        private static AiWord W(int ayah, int word, double start, double end) =>
            new AiWord { surah = 96, ayah = ayah, word = word, start = start, end = end, text = "x" };

        /// <summary>100 peaks a second: voice everywhere but in <paramref name="quiet"/>.</summary>
        private static float[] Voice(double seconds, float floor, params (double a, double b)[] quiet)
        {
            var v = new float[(int)(seconds * 100)];
            for (int i = 0; i < v.Length; i++)
            {
                v[i] = 0.5f + 0.2f * (float)Math.Sin(i * 0.7);
                foreach (var (a, b) in quiet) if (i >= a * 100 && i < b * 100) v[i] = floor;
            }
            return v;
        }

        [Test]
        public void Find_GivesStops_NotConsonants_AlsoInAnEcho()
        {
            foreach (float floor in new[] { 0.001f, 0.08f }) // dead silence, then a hall that never goes quiet
            {
                var gaps = SpeechGaps.Find(Voice(12, floor, (2, 2.8), (5, 5.2), (8, 8.5)), 100, 0, 12);
                Assert.AreEqual(2, gaps.Count, "floor " + floor);
                Assert.AreEqual(2, gaps[0].start, 0.04); Assert.AreEqual(2.8, gaps[0].end, 0.04);
                Assert.AreEqual(8, gaps[1].start, 0.04); Assert.AreEqual(8.5, gaps[1].end, 0.04);
            }
            Assert.IsEmpty(SpeechGaps.Find(null, 100, 0, 12));
            Assert.IsEmpty(SpeechGaps.Find(Voice(5, 0.001f), 100, 0, 5));
        }

        [Test]
        public void OneWordCaptions_EndAtTheSilence_AndStartWhenTheVoiceDoes()
        {
            // As on the phone (96:3-4): each word was stretched to the next one, through the pause.
            var words = new List<AiWord> { W(3, 1, 25.60, 26.48), W(3, 2, 26.48, 28.05), W(4, 0, 28.05, 28.95), W(4, 1, 28.95, 29.64) };
            var gaps = new List<(double, double)> { (27.49, 28.19) };
            var caps = AiCaptions.Build(words, 0, 60, 1, gaps);
            Assert.AreEqual(4, caps.Count);
            Assert.AreEqual(26.48, caps[0].end, 1e-6, "no silence: back to back");
            Assert.AreEqual(27.49, caps[1].end, 1e-6);
            Assert.AreEqual(28.19, caps[2].start, 1e-6);
            Assert.AreEqual(28.95, caps[2].end, 1e-6);
            Assert.AreEqual(28.05, AiCaptions.Build(words, 0, 60, 1)[1].end, 1e-6, "silences unknown: as the aligner timed it");
        }

        [Test]
        public void Fit_GivesTheVoiceOnEachSideToTheWordBesideIt()
        {
            var gaps = new List<(double, double)> { (3, 4) };
            var held = SpeechGaps.Fit(new List<AiWord> { W(1, 0, 1, 4.2), W(1, 1, 4.2, 5) }, gaps);
            Assert.AreEqual((1.0, 3.0), (held[0].start, held[0].end));
            Assert.AreEqual((4.0, 5.0), (held[1].start, held[1].end));
            var early = SpeechGaps.Fit(new List<AiWord> { W(1, 0, 1, 2.8), W(1, 1, 2.8, 5) }, gaps);
            Assert.AreEqual((1.0, 3.0), (early[0].start, early[0].end));
            Assert.AreEqual((4.0, 5.0), (early[1].start, early[1].end));
        }

        [Test]
        public void SilenceInsideACaption_IsAGapBetweenItsWords_EachSideTrimsAlone()
        {
            var words = new List<AiWord> { W(1, 0, 1, 2), W(1, 1, 2, 4), W(1, 2, 4, 5) };
            var caps = AiCaptions.Build(words, 0, 60, AiCaptions.FullAyah, new List<(double, double)> { (3, 3.9) });
            var c = caps[0];
            c.id = "c"; c.mediaId = "a";
            var edges = CaptionWords.Edges(c);
            CollectionAssert.AreEqual(new[] { 2.0, 3.0, c.end }, CaptionWords.Ends(c, edges));
            Assert.AreEqual(3.9, edges[2], 1e-6);
            Assert.IsFalse(CaptionWords.HasGap(c, 1));
            Assert.IsTrue(CaptionWords.HasGap(c, 2));

            var doc = new ProjectDocument();
            doc.manualCaptions.Add(c);
            var session = new ManualCaptionSession(doc, "a", new Layout()) { Floor = 0, Ceiling = 20 };
            Assert.IsTrue(session.BeginWordTrim("c", 2, CaptionEdge.End));
            session.ApplyWordTrim(3.5);
            session.ApplyWordTrim(9); // stops at the next word
            session.ApplyWordTrim(3.2);
            Assert.IsTrue(session.CommitTrim());
            c = session.Find("c");
            Assert.AreEqual(3.2, CaptionWords.Ends(c, CaptionWords.Edges(c))[1], 1e-6);
            Assert.AreEqual(3.9, CaptionWords.Edges(c)[2], 1e-6, "the word after the silence stays");
            session.BeginWordTrim("c", 2, CaptionEdge.Start);
            session.ApplyWordTrim(3.6);
            session.AbortTrim();
            Assert.AreEqual(3.9, CaptionWords.Edges(session.Find("c"))[2], 1e-6);
            session.BeginWordTrim("c", 1, CaptionEdge.End);
            session.ApplyWordTrim(2.4);
            session.CommitTrim();
            c = session.Find("c");
            Assert.AreEqual(2.4, CaptionWords.Edges(c)[1], 1e-6, "touching words move together");
            Assert.AreEqual(2.4, CaptionWords.Ends(c, CaptionWords.Edges(c))[0], 1e-6);
            Assert.AreEqual(3.2, CaptionWords.Ends(c, CaptionWords.Edges(c))[1], 1e-6);
        }

        private sealed class Layout : IWordLayout
        {
            public int AyahCount(int surah) => 19;
            public int[][] Tiles(int surah, int ayah) => new[] { new[] { 0 }, new[] { 1 }, new[] { 2 } };
        }
    }
}
