using System.Collections.Generic;
using AyahStudio.Editor;
using AyahStudio.Projects;
using NUnit.Framework;

namespace AyahStudio.Tests
{
    public class AiCaptionsTests
    {
        private static AiWord W(int surah, int ayah, int word, double start, double end, string text = "x", bool estimated = false) =>
            new AiWord { surah = surah, ayah = ayah, word = word, start = start, end = end, text = text, estimated = estimated };

        private static List<AiWord> Run(int surah, int ayah, int from, int to, double start, double step = 0.5)
        {
            var list = new List<AiWord>();
            for (int k = from; k <= to; k++) list.Add(W(surah, ayah, k, start + (k - from) * step, start + (k - from + 1) * step));
            return list;
        }

        private static void NoOverlap(List<ManualCaption> caps)
        {
            for (int i = 0; i < caps.Count; i++)
            {
                Assert.GreaterOrEqual(caps[i].end - caps[i].start, CaptionChain.MinDuration - 1e-6);
                if (i > 0) Assert.GreaterOrEqual(caps[i].start, caps[i - 1].end - 1e-9);
            }
        }

        [Test]
        public void RepeatedWords_AreCaptionedAgain()
        {
            // Haqqah 69:30 as heard on the phone: khudhuhu x3, then both words, twice.
            var w = new List<AiWord> { W(69, 30, 0, 7.4, 12.0), W(69, 30, 0, 12.6, 16.0), W(69, 30, 0, 16.3, 17.1), W(69, 30, 1, 17.1, 19.5),
                W(69, 30, 0, 19.7, 20.5), W(69, 30, 1, 20.5, 25.2) };
            var caps = AiCaptions.Build(w, 0, 60, 3);
            Assert.AreEqual(4, caps.Count);
            Assert.AreEqual((0, 0), (caps[0].startWord, caps[0].endWord));
            Assert.AreEqual((0, 1), (caps[2].startWord, caps[2].endWord));
            Assert.AreEqual((0, 1), (caps[3].startWord, caps[3].endWord));
            Assert.AreEqual(7.4, caps[0].start, 1e-6);
            Assert.AreEqual(12.6, caps[0].end, 1e-6, "a short gap is closed");
            NoOverlap(caps);
        }

        [Test]
        public void ChosenWordCount_IsKept_AcrossPauses_AndAyahChangeStartsAgain()
        {
            var w = Run(25, 76, 0, 4, 1);
            w.AddRange(Run(25, 77, 0, 2, 3.5));
            w.AddRange(Run(25, 77, 3, 4, 6.8)); // a pause inside the second caption
            var caps = AiCaptions.Build(w, 0, 60, 3);
            CollectionAssert.AreEqual(new[] { (76, 0, 2), (76, 3, 4), (77, 0, 2), (77, 3, 4) },
                caps.ConvertAll(c => (c.ayah, c.startWord, c.endWord)));
            Assert.AreEqual(2, AiCaptions.Build(w, 0, 60, AiCaptions.FullAyah).Count);
            Assert.AreEqual(10, AiCaptions.Build(w, 0, 60, 1).Count);
            foreach (int n in new[] { 1, 2, 3, 4, 128, AiCaptions.FullAyah }) NoOverlap(AiCaptions.Build(w, 0, 60, n));
        }

        [Test]
        public void Captions_KeepEveryWordsTime()
        {
            var w = new List<AiWord> { W(112, 1, 0, 1, 1.4), W(112, 1, 1, 1.6, 2), W(112, 1, 2, 2, 3.5), W(112, 1, 3, 3.5, 5) };
            var c = AiCaptions.Build(w, 0, 60, AiCaptions.FullAyah)[0];
            CollectionAssert.AreEqual(new[] { 1.6, 2, 3.5 }, c.wordCuts);
            Assert.IsTrue(CaptionWords.Timed(c));
        }

        private static ManualCaption Cap(int words, double start, double end) => new ManualCaption
            { id = "c", mediaId = "a", kind = ManualCaptionKind.Words, surah = 1, ayah = 1, startWord = 0, endWord = words - 1, start = start, end = end };

        [Test]
        public void WordResize_MovesOneCut_AndStopsAtTheNextWord()
        {
            var c = Cap(4, 0, 4);
            CollectionAssert.AreEqual(new double[] { 0, 1, 2, 3, 4 }, CaptionWords.Edges(c));
            Assert.IsTrue(CaptionWords.MoveCut(c, 2, 2.6));
            CollectionAssert.AreEqual(new double[] { 0, 1, 2.6, 3, 4 }, CaptionWords.Edges(c));
            CaptionWords.MoveCut(c, 2, 9);
            Assert.AreEqual(3 - CaptionWords.MinWord, CaptionWords.Edges(c)[2], 1e-9);
            Assert.IsFalse(CaptionWords.MoveCut(c, 0, 1));
            Assert.IsFalse(CaptionWords.MoveCut(c, 4, 1));
        }

        [Test]
        public void TrimmingTheCaption_SqueezesWords_AndTrimmingBackRestoresThem()
        {
            var c = Cap(4, 0, 4);
            CaptionWords.MoveCut(c, 3, 3.5);
            c.end = 2;
            var e = CaptionWords.Edges(c);
            for (int k = 1; k < e.Length; k++) Assert.Greater(e[k], e[k - 1]);
            Assert.AreEqual(2, e[4], 1e-9);
            c.end = 4;
            Assert.AreEqual(3.5, CaptionWords.Edges(c)[3], 1e-9);
        }

        [Test]
        public void WordResize_IsOneUndoStep_AndAnUnmovedGripLeavesNothing()
        {
            var doc = new ProjectDocument();
            doc.manualCaptions.Add(Cap(4, 5, 9));
            var session = new ManualCaptionSession(doc, "a", new FourWords()) { Floor = 0, Ceiling = 20 };
            Assert.IsTrue(session.BeginWordTrim("c", 1));
            Assert.IsFalse(session.CommitTrim());
            Assert.IsFalse(session.CanUndo);
            Assert.IsFalse(session.BeginWordTrim("c", 4));
            Assert.IsTrue(session.BeginWordTrim("c", 1));
            session.ApplyWordTrim(6.5);
            session.ApplyTrim(CaptionEdge.End, 7); // never the caption's own edge during a word resize
            Assert.IsTrue(session.CommitTrim());
            Assert.AreEqual(6.5, CaptionWords.Edges(session.Find("c"))[1], 1e-9);
            Assert.AreEqual(9, session.Find("c").end, 1e-9);
            Assert.IsTrue(session.Undo());
            Assert.IsFalse(CaptionWords.Timed(session.Find("c")));
            Assert.IsTrue(session.Redo());
            Assert.AreEqual(6.5, CaptionWords.Edges(session.Find("c"))[1], 1e-9);
            session.BeginWordTrim("c", 2);
            session.ApplyWordTrim(8);
            session.AbortTrim();
            Assert.AreEqual(7, CaptionWords.Edges(session.Find("c"))[2], 1e-9);
        }

        [Test]
        public void Openers_BecomePhrases_StrayOpenerWordsDoNot()
        {
            var w = Run(0, -1, 0, 4, 0);
            w.AddRange(Run(69, 0, 0, 3, 3));
            w.AddRange(Run(69, 1, 0, 0, 6));
            w.Add(W(0, -1, 2, 20, 20.4));
            var caps = AiCaptions.Build(w, 0, 60, 3);
            Assert.AreEqual(3, caps.Count);
            Assert.AreEqual(ManualCaption.PhraseAuzubillah, caps[0].phraseKey);
            Assert.AreEqual(ManualCaption.PhraseBismillah, caps[1].phraseKey);
            Assert.AreEqual(ManualCaptionKind.Words, caps[2].kind);
        }

        [Test]
        public void Silence_LeavesTheScreenEmpty_AndTimesStayInsideTheClip()
        {
            var w = Run(1, 2, 0, 3, 4);
            w.AddRange(Run(1, 3, 0, 1, 12));
            var caps = AiCaptions.Build(w, 5, 12.8, 3);
            Assert.AreEqual(5, caps[0].start, 1e-6);
            Assert.AreEqual(6.4, caps[0].end, 1e-6);
            Assert.AreEqual(12.8, caps[1].end, 1e-6);
            Assert.IsEmpty(AiCaptions.Build(w, 20, 30, 3));
        }

        private sealed class FourWords : IWordLayout
        {
            public int AyahCount(int surah) => 7;
            public int[][] Tiles(int surah, int ayah) => new[] { new[] { 0 }, new[] { 1 }, new[] { 2 }, new[] { 3 } };
        }

        [Test]
        public void ReplaceAll_IsOneUndoStep_AndKeepsOtherMediaAndTrimmedPart()
        {
            var doc = new ProjectDocument();
            doc.manualCaptions.Add(new ManualCaption { id = "other", mediaId = "b", start = 1, end = 2 });
            doc.manualCaptions.Add(new ManualCaption { id = "outside", mediaId = "a", start = 1, end = 2 });
            doc.manualCaptions.Add(new ManualCaption { id = "old", mediaId = "a", start = 6, end = 7 });
            var session = new ManualCaptionSession(doc, "a", new FourWords()) { Floor = 5, Ceiling = 20 };
            session.ReplaceAll(AiCaptions.Build(Run(3, 2, 0, 3, 6), 5, 20, 4));
            Assert.IsNull(session.Find("old"));
            Assert.IsNotNull(session.Find("outside"));
            Assert.AreEqual(3, doc.manualCaptions.Count);
            Assert.AreEqual((3, 2), (session.Surah, session.Ayah));
            Assert.IsTrue(session.Undo());
            Assert.IsNotNull(session.Find("old"));
            Assert.AreEqual(3, doc.manualCaptions.Count);
            Assert.IsFalse(session.CanUndo);
        }
    }
}
