using System;
using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.Tests.EditMode
{
    /// <summary>The prototype's own checks (Tools/tap-captions/test_tap.mjs) on the C# rules, then grouping and saving.</summary>
    public class TapCaptionTests
    {
        private static TapText _text;
        private static TapText Text
        {
            get
            {
                if (_text != null) return _text;
                var repo = new QuranRepository(Resources.Load<TextAsset>(QuranRepository.ResourcePath));
                return _text = new TapText(s => repo.GetSurah(s).ayahs.Select(a => a.text).ToArray(), ScriptText.AuzubillahHafs);
            }
        }

        private static TapItem W(int s, int i) => new TapItem(s, i);
        private static TapItem Auz(TapItem then) => Text.Opener(TapItem.Auzubillah, then);

        private static TapTimer New(TapItem start, params (double, double)[] gaps)
        {
            var take = new TapTake { cursor = start, gaps = gaps.Select(g => new TapGap { start = g.Item1, end = g.Item2 }).ToList() };
            var t = new TapTimer(Text);
            t.Load(take);
            return t;
        }

        private static void Tap(TapTimer t, params double[] at) { foreach (double x in at) t.Tap(t.Next(x), x); }
        private static int[] Ids(TapTimer t) => t.Taps.Select(x => x.item.word).ToArray();
        private static string Times(IEnumerable<TapSegment> l) => string.Join(" ", l.Select(x => $"{x.Start:0.00}-{x.End:0.00}"));
        private static string Times(TapTimer t, double delay = 0) => Times(t.Segments(delay, 9));
        private static string GapsOf(TapTimer t) => string.Join(" ", t.Gaps.Select(x => $"{x.start:0.00}-{x.end:0.00}"));
        private static void Edge(TapTimer t, bool gap, int i, CaptionEdge e, double at)
        {
            t.Remember();
            t.Resize(t.BeginResize(t.Segments(0, 9), gap, i), e, at, 9);
        }
        private static List<ManualCaption> Caps(TapTimer t, int size, double delay = 0) =>
            CaptionGrouping.FromSegments(Text, t.Segments(delay, 20), 0, 20, size);
        private static int[] Counts(IEnumerable<ManualCaption> c) => c.Select(CaptionWords.Count).ToArray();

        [Test] public void Words_MarksAreNotSaid_AndOpenersComeBeforeASurah()
        {
            var w = Text.Book(2).First(x => x.Ayah == 26);
            Assert.AreEqual((1, 0), (w.Index, w.First), "the rub mark belongs to the word after it");
            Assert.AreEqual(Array.FindIndex(Text.Book(2), x => x.Ayah == 26), Text.Find(2, 26).word);
            Assert.AreEqual(Text.Opener(TapItem.Bismillah, W(113, 0)), Text.Follow(W(112, Text.Book(112).Length - 1)));
            Assert.AreEqual(W(9, 0), Text.Follow(W(8, Text.Book(8).Length - 1)), "no Bismillah before At-Tawbah");
            Assert.IsTrue(Text.Follow(W(114, Text.Book(114).Length - 1)).IsNone);
        }

        [Test] public void Openers_AreTappedWordByWord_AndGrouped()
        {
            var t = New(Auz(W(112, 0)));
            Tap(t, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11);
            Assert.AreEqual("-1:0 -1:1 -1:2 -1:3 -1:4 -2:0 -2:1 -2:2 -2:3 112:0 112:1",
                string.Join(" ", t.Taps.Select(x => x.item.book + ":" + x.item.word)));
            CollectionAssert.AreEqual(new[] { 5, 4, 2 }, Counts(Caps(t, 0)));
            Assert.AreEqual(11, Caps(t, 1).Count);
            var three = Caps(t, 3);
            CollectionAssert.AreEqual(new[] { 3, 2, 3, 1, 2 }, Counts(three));
            Assert.AreEqual((ManualCaptionKind.Phrase, 3, 2), (three[1].kind, three[1].startWord, three[1].phraseWords));
            var script = new ScriptText(new QuranRepository(Resources.Load<TextAsset>(QuranRepository.ResourcePath)), CaptionScript.Hafs);
            CollectionAssert.AreEqual(ScriptText.AuzubillahHafs.Split(' ').Skip(3), script.Runs(three[1]).Select(r => r.Text));
            Assert.AreEqual(2, script.Units(three[1]).Count);
            Assert.AreEqual(1, script.Runs(three[3]).Count);
        }

        [Test] public void Tap_Bounce_Repeat_SeekBack_Undo()
        {
            var t = New(W(112, 0));
            Tap(t, 5, 6, 7);
            Assert.IsFalse(t.Tap(t.Next(7.02), 7.02), "bounce");
            t.Tap(W(112, 0), 8); Tap(t, 9);
            CollectionAssert.AreEqual(new[] { 0, 1, 2, 0, 1 }, Ids(t), "a repeat: the arrow goes on from it");
            t.Seeked(5.5);
            Assert.AreEqual(1, t.Next(6.1).word, "word 1 ended at 6: the same word again");
            Tap(t, 6.1);
            CollectionAssert.AreEqual(new[] { 0, 1 }, Ids(t));
            Assert.Less(t.Taps[1].from, 0, "follows word 0: starts at its end");
            t.Undo(); Assert.AreEqual(5, t.Taps.Count);
            t.Redo(); Assert.AreEqual(2, t.Taps.Count);
            t.Seeked(0.2); Assert.AreEqual(0, t.Next(0.2).word);
            t.Seeked(60); t.Tap(W(2, 500), 61);
            Assert.AreEqual(60, t.Segments(0, 100)[2].Start, 1e-9, "elsewhere: starts where the user went");
        }

        [Test] public void JumpAhead_SharesTheVoicedTime()
        {
            var t = New(W(112, 0), (1.5, 3.5));
            Tap(t, 1); t.Tap(W(112, 3), 4);
            CollectionAssert.AreEqual(new[] { 0, 1, 2, 3 }, Ids(t));
            Assert.IsTrue(t.Taps.Zip(t.Taps.Skip(1), (a, b) => b.t > a.t).All(x => x));
            Assert.IsTrue(t.Taps.All(x => x.t <= 1.5 || x.t >= 3.5));
            Assert.AreEqual(4, t.Taps[3].t);
        }

        [Test] public void Reaction_IsMeasuredAtSilences()
        {
            var gaps = new List<(double start, double end)> { (0, 1), (3, 4), (6, 7), (9, 10) };
            var t = New(W(112, 0));
            Tap(t, 2.2, 3.2, 5.2, 6.25, 9.2);
            Assert.AreEqual(0.2, TapTimer.Reaction(t.Taps, gaps).Value, 1e-6);
            Assert.IsNull(TapTimer.Reaction(t.Taps, gaps.Take(3).ToList()), "two silences are not enough");
            t.AddFound(gaps);
            Assert.AreEqual("1.00-2.00 2.00-3.00 4.00-5.00 5.00-6.00 7.00-9.00", Times(t.Segments(0.2, 12)));
            CollectionAssert.AreEqual(new[] { 4, 1 }, Counts(Caps(t, 0, 0.2)));
            CollectionAssert.AreEqual(new[] { 3, 1, 1 }, Counts(Caps(t, 3, 0.2)));
            t.Undo(); Assert.AreEqual(4, t.Gaps.Count, "silences found late are in the undo steps too");
        }

        [Test] public void Back_GoesAWordPerPress()
        {
            var t = New(W(112, 0));
            Tap(t, 1, 2, 3, 4);
            t.Back(4.2); t.Back(4.3); t.Back(4.4); Assert.AreEqual(1, t.Next(4.5).word);
            t.Undo(); Assert.AreEqual(2, t.Next(4.5).word); t.Redo();
            Tap(t, 5, 6);
            CollectionAssert.AreEqual(new[] { 0, 1, 2, 3, 1, 2 }, Ids(t));
            t.Back(6.1); t.Back(6.2); t.Back(6.3); t.Tap(W(112, 2), 9);
            CollectionAssert.AreEqual(new[] { 0, 1, 2, 3, 1, 2, 0, 1, 2 }, Ids(t), "noticed late: the words since then share the time");
            Assert.IsFalse(New(W(112, 0)).Back(0));
        }

        [Test] public void Silence_Resize_Delete()
        {
            var t = New(W(112, 0));
            Tap(t, 1); t.Silence(1, 2.5); Tap(t, 3, 4);
            Assert.AreEqual("0.00-1.00 2.50-3.00 3.00-4.00", Times(t));
            t.Silence(0.9, 2.6); Assert.AreEqual("1.00-2.50", GapsOf(t), "found already");
            t.Undo(); t.Undo(); t.Undo(); Assert.AreEqual(0, t.Gaps.Count); t.Redo(); t.Redo(); t.Redo();

            Edge(t, false, 1, CaptionEdge.End, 3.4); Assert.AreEqual("0.00-1.00 2.50-3.40 3.40-4.00", Times(t), "the neighbour gives the time");
            Edge(t, false, 1, CaptionEdge.End, 8); Assert.AreEqual("0.00-1.00 2.50-3.90 3.90-4.00", Times(t)); t.Cancel();
            Assert.IsFalse(t.CanRedo);
            StringAssert.EndsWith("2.50-3.40 3.40-4.00", Times(t, 0.3), "the tap delay leaves resized words alone");
            Edge(t, true, 0, CaptionEdge.End, 2); Assert.AreEqual("1.00-2.00 | 0.00-1.00 2.00-3.40 3.40-4.00", GapsOf(t) + " | " + Times(t));
            Edge(t, true, 0, CaptionEdge.Start, 0.5); Assert.AreEqual("0.50-2.00 | 0.00-0.50 2.00-3.40 3.40-4.00", GapsOf(t) + " | " + Times(t));
            Edge(t, false, 0, CaptionEdge.End, 0.8); Assert.AreEqual("0.80-2.00 | 0.00-0.80 2.00-3.40 3.40-4.00", GapsOf(t) + " | " + Times(t));
            t.Remove(t.Segments(0, 9), true, 0); Assert.AreEqual(" | 0.00-2.00 2.00-3.40 3.40-4.00", GapsOf(t) + " | " + Times(t), "no silence after all: no hole");
            t.Remove(t.Segments(0, 9), false, 1); Assert.AreEqual("0.00-2.00 3.40-4.00", Times(t), "a deleted word leaves its time empty");
            Edge(t, false, 1, CaptionEdge.End, 20); StringAssert.EndsWith("3.40-9.00", Times(t));
        }

        [Test] public void SegmentsOfThreeWords_AreCutAtTheAyah_AndStayAsTapped()
        {
            var t = New(W(112, 0), (0, 1), (2, 2.5)); t.Size = 3;
            t.Tap(Text.EndOf(t.Next(4), 3), 4); t.Tap(Text.EndOf(t.Next(5), 3), 5);
            Assert.AreEqual("2/3 3/1", string.Join(" ", t.Taps.Select(x => x.item.word + "/" + x.n)));
            Assert.AreEqual("1.00-4.00 4.00-5.00", Times(t), "the silence stays inside");
            var caps = Caps(t, 0);
            CollectionAssert.AreEqual(new[] { 3, 1 }, Counts(caps));
            Assert.IsFalse(CaptionWords.Timed(caps[0]), "words never tapped have no times");
            Edge(t, true, 1, CaptionEdge.End, 20); Assert.AreEqual(3.9, t.Gaps[1].end, 1e-9, "inside its segment"); t.Undo();
            Edge(t, false, 0, CaptionEdge.End, 1); StringAssert.StartsWith("1.00-2.60", Times(t)); t.Undo();
            t.Back(5.1); t.Tap(W(112, 3), 6); CollectionAssert.AreEqual(new[] { 3, 1, 1 }, t.Taps.Select(x => x.n));
            t.Tap(W(112, 5), 8); CollectionAssert.AreEqual(new[] { 3, 1, 1, 2 }, t.Taps.Select(x => x.n), "a word in the text ends the segment early");

            t = New(W(2, 0)); t.Size = 0;
            t.Tap(Text.EndOf(Text.Find(2, 282), 0), 8);
            Assert.AreEqual(1, t.Taps.Count);
            Assert.AreEqual(Text.LongestAyah(2), t.Taps[0].n);
        }

        [Test] public void SilenceButton()
        {
            var t = New(W(112, 0)); Tap(t, 2, 4);
            t.Quiet(2, 3); Assert.AreEqual("0.00-2.00 3.00-4.00", Times(t)); t.Undo(); Assert.AreEqual(0, t.Gaps.Count);
            Edge(t, false, 0, CaptionEdge.End, 2.2); t.Quiet(1.5, 2.5); Assert.AreEqual("0.00-1.50 2.50-4.00", Times(t), "resized words are cut");
            double? Fits(IList<(double start, double end)> g, IList<TapSegment> s, double at) => TapTimer.SilenceBefore(g, s, at, out double a) ? Math.Round(a, 2) : (double?)null;
            var none = new List<(double start, double end)>(); var segs = t.Segments(0, 9);
            Assert.AreEqual(4.0, Fits(none, segs, 6)); Assert.AreEqual(5.0, Fits(new[] { (4.5, 5.0) }, segs, 6));
            Assert.AreEqual(0.0, Fits(none, new TapSegment[0], 2)); Assert.IsNull(Fits(none, new TapSegment[0], 0));
            Assert.AreEqual(3.5, Fits(none, segs, 4)); Assert.AreEqual(2.6, Fits(none, segs, 2.9));
        }

        // ---------------------------------------------------------------- grouping the captions themselves
        private static List<ManualCaption> WithIds(List<ManualCaption> caps)
        {
            foreach (var c in caps) if (string.IsNullOrEmpty(c.id)) c.id = Guid.NewGuid().ToString("N");
            return caps;
        }

        [Test] public void Regroup_AnySize_AndBack_KeepsEveryWordTime()
        {
            var t = New(W(1, 4), (3.0, 3.4));
            Tap(t, 1, 2, 3, 4, 5, 6, 7, 8, 9); // 1:2 has 4 words, 1:3 two, 1:4 three
            var single = WithIds(Caps(t, 1));
            Assert.AreEqual(1, CaptionGrouping.SizeOf(Text, single));
            var three = WithIds(CaptionGrouping.Regroup(Text, single, 3));
            CollectionAssert.AreEqual(new[] { 3, 1, 2, 3 }, Counts(three));
            Assert.AreEqual(3, CaptionGrouping.SizeOf(Text, three));
            var full = WithIds(CaptionGrouping.Regroup(Text, three, 0));
            CollectionAssert.AreEqual(new[] { 4, 2, 3 }, Counts(full));
            Assert.AreEqual(CaptionGrouping.FullAyah, CaptionGrouping.SizeOf(Text, full));
            Assert.IsTrue(CaptionWords.HasGap(full[0], 3), "the silence stays between its words");
            var again = CaptionGrouping.Regroup(Text, full, 1);
            CollectionAssert.AreEqual(single.Select(c => Math.Round(c.start, 6) + "-" + Math.Round(c.end, 6)),
                again.Select(c => Math.Round(c.start, 6) + "-" + Math.Round(c.end, 6)));
            Assert.IsTrue(CaptionGrouping.Regroup(Text, three, 3).SequenceEqual(three), "nothing to change: the same captions");
        }

        [Test] public void OneCaption_TakesAndGivesWords()
        {
            var t = New(W(1, 4));
            Tap(t, 1, 2, 3, 4, 5, 6, 7, 8, 9);
            var caps = WithIds(Caps(t, 2)); // 2 2 | 2 | 2 1
            caps[0].hasPlacement = true;
            Assert.AreEqual((true, true), CaptionGrouping.Room(Text, caps, caps[0].id));
            Assert.AreEqual((true, false), CaptionGrouping.Room(Text, caps, caps[1].id), "never across an ayah");
            var less = WithIds(CaptionGrouping.Resize(Text, caps, caps[0].id, -1, 2));
            CollectionAssert.AreEqual(new[] { 1, 2, 1, 2, 2, 1 }, Counts(less));
            Assert.IsTrue(less[0].hasPlacement, "the look stays with its words");
            Assert.AreSame(caps[2], less[3]);
            var more = CaptionGrouping.Resize(Text, less, less[0].id, 2, 2);
            CollectionAssert.AreEqual(new[] { 3, 1, 2, 2, 1 }, Counts(more));
        }

        [Test] public void Regroup_LeavesCaptionsWithoutWordTimes()
        {
            var untimed = new ManualCaption { id = "u", surah = 1, ayah = 2, startWord = 0, endWord = 3, start = 0, end = 4 };
            var caps = new List<ManualCaption> { untimed };
            Assert.AreEqual(-1, CaptionGrouping.SizeOf(Text, caps));
            Assert.AreSame(untimed, CaptionGrouping.Regroup(Text, caps, 1).Single());
        }

        [Test] public void MarkedWord_KeepsItsMark()
        {
            var t = New(Text.Find(2, 26)); Tap(t, 1, 2, 3);
            var c = Caps(t, 3).Single();
            Assert.AreEqual((0, 3), (c.startWord, c.endWord), "the rub mark is drawn with its word");
            Assert.AreEqual(3, c.wordCuts.Count);
            c.id = "m";
            CollectionAssert.AreEqual(new[] { 2, 1, 1 }, Counts(CaptionGrouping.Regroup(Text, new[] { c }, 1)));
        }

        [Test] public void Captions_AreCutToTheClip()
        {
            var t = New(W(112, 0)); Tap(t, 1, 2, 3, 4);
            var caps = CaptionGrouping.FromSegments(Text, t.Segments(0, 20), 1.5, 3.02, 1);
            Assert.AreEqual("1.5-2 2-3", string.Join(" ", caps.Select(c => c.start + "-" + c.end)));
        }

        [Test] public void Take_SurvivesSavingAndLoading()
        {
            var t = New(Auz(W(112, 0)), (3, 4)); Tap(t, 1, 2, 5);
            Edge(t, false, 0, CaptionEdge.End, 1.2);
            var take = new TapTake { mediaId = "m" };
            t.Save(take);
            var doc = new ProjectDocument(); doc.tapTakes.Add(take);
            var read = JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc)).tapTakes[0];
            var u = new TapTimer(Text); u.Load(read);
            Assert.AreEqual(Times(t), Times(u));
            Assert.AreEqual(GapsOf(t), GapsOf(u));
            Assert.AreEqual(t.Next(5.5), u.Next(5.5));
            Tap(u, 6); Assert.AreEqual(4, u.Taps.Select(x => x.id).Distinct().Count());
        }

        [Test] public void Fingerprint_SeesEdits_NotIds()
        {
            var t = New(W(112, 0)); Tap(t, 1, 2);
            var a = Caps(t, 1); string f = CaptionGrouping.Fingerprint(a);
            WithIds(a); Assert.AreEqual(f, CaptionGrouping.Fingerprint(a));
            a[1].end += 0.1; Assert.AreNotEqual(f, CaptionGrouping.Fingerprint(a));
        }
    }
}
