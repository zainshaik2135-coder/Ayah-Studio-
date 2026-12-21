using System.Collections.Generic;
using System.Linq;
using AyahStudio.Editor;
using AyahStudio.Projects;
using NUnit.Framework;

namespace AyahStudio.Tests
{
    public class WordEffectTests
    {
        private static readonly List<double> Starts = new List<double> { 0, 1, 2 };

        private static CaptionMotion At(WordSpec w, double t, TransitionSpec s = default, List<double> translation = null)
        {
            var m = new CaptionMotion();
            m.Evaluate(s, w, t, 4, Starts, translation);
            return m;
        }

        private static WordSpec Spec(string appear = "None", string highlight = "None", string leave = "None") => new WordSpec
        {
            Appear = appear, Highlight = highlight, Leave = leave, AppearSeconds = 0.3, LeaveSeconds = 0.3,
            AppearRecited = true, LeaveRecited = true, Arabic = true
        };

        [Test]
        public void Appear_ShowsEachWordWhenItIsSaid_OrQuicklyOneByOne()
        {
            var w = Spec("Pop");
            Assert.AreEqual(0f, At(w, 0.99).Words[1].Alpha);
            Assert.Greater(At(w, 1.1).Words[1].Alpha, 0f);
            Assert.AreEqual(0f, At(w, 1.1).Words[2].Alpha);
            Assert.IsTrue(At(w, 2.4).AtRest);
            w.AppearRecited = false;
            var m = At(w, 0.2);
            Assert.Greater(m.Words[0].Alpha, m.Words[2].Alpha);
            Assert.IsTrue(At(w, 0.61).AtRest, "all in after 0.3 s and two half steps");
        }

        [Test]
        public void Leave_TakesEachWordAfterItWasSaid_AndAllAreGoneAtTheEnd()
        {
            var w = Spec(leave: "Fade");
            Assert.IsTrue(At(w, 0.9).AtRest);
            Assert.AreEqual(0f, At(w, 1.5).Words[0].Alpha);
            Assert.AreEqual(1f, At(w, 1.5).Words[1].Alpha);
            Assert.IsTrue(At(w, 4).Words.All(p => p.Alpha == 0f));
            w.LeaveRecited = false;
            Assert.IsTrue(At(w, 3.3).AtRest);
            Assert.Less(At(w, 3.7).Words[0].Alpha, At(w, 3.7).Words[2].Alpha, "the first word leaves first");
            Assert.IsTrue(At(w, 4).Words.All(p => p.Alpha < 1e-3f));
        }

        [Test]
        public void Highlight_MarksTheWordBeingRecited_OrAllSoFar()
        {
            var w = Spec(highlight: "Colour");
            CollectionAssert.AreEqual(new[] { 0f, 1f, 0f }, At(w, 1.5).Marks);
            CollectionAssert.AreEqual(new[] { 0f, 0f, 1f }, At(w, 3.9).Marks, "the last one to the end");
            w.Trail = true;
            CollectionAssert.AreEqual(new[] { 1f, 1f, 0f }, At(w, 1.5).Marks);
            var m = At(Spec(highlight: "Only this word"), 1.5);
            CollectionAssert.AreEqual(new[] { 0f, 1f, 0f }, m.Words.Select(p => p.Alpha));
            foreach (string h in CaptionWordEffects.Highlights.Skip(1))
                Assert.IsTrue(Enumerable.Range(0, 30).Any(k => !At(Spec(highlight: h), 1 + k * 0.03).AtRest), h + " does something");
            Assert.AreEqual(At(w, 1.5).Signature(), At(w, 1.6).Signature(), "a still highlight needs no repaint");
            Assert.AreNotEqual(At(w, 1.5).Signature(), At(w, 2.05).Signature());
        }

        [Test]
        public void ArabicAndTranslation_EachOnlyWhenAsked_AndWordsTakeOverFromTheTransition()
        {
            var tr = new List<double> { 0, 0.5, 2, 3 };
            var slide = new TransitionSpec { In = "Slide up", Out = "Slide up", InSeconds = 0.4, OutSeconds = 0.4, Arabic = true, Translation = true };
            var w = Spec("Fade");
            var m = At(w, 0.1, slide, tr);
            Assert.IsTrue(m.Block.AtRest, "the words bring the Arabic in");
            Assert.IsFalse(m.Translation.AtRest, "the translation still slides");
            Assert.AreEqual(0, m.TranslationWords.Count);
            Assert.IsFalse(At(w, 3.9, slide, tr).Block.AtRest, "and the transition still takes it out");
            w.Arabic = false;
            w.Translation = true;
            m = At(w, 0.6, slide, tr);
            Assert.AreEqual(0, m.Words.Count);
            Assert.Greater(m.TranslationWords[1].Alpha, 0f);
            Assert.AreEqual(0f, m.TranslationWords[2].Alpha);
        }

        [Test]
        public void TranslationTimes_FollowTheirOwnWord_OrTheRecitationWithItsSilences()
        {
            var edges = new[] { 10.0, 11, 13, 14 };
            var into = new List<double>();
            var glosses = new[] { "In (the) name", "(of) Allah", "" };
            var tokens = CaptionWordEffects.Tokens("In (the) name (of) Allah");
            var of = CaptionWordEffects.WordsOf(tokens, glosses, null);
            CollectionAssert.AreEqual(new[] { 0, 0, 0, 1, 1 }, of);
            CaptionWordEffects.TranslationStarts(tokens, of, edges, new[] { 11.0, 13, 14 }, null, into);
            CollectionAssert.AreEqual(new[] { 0.0, 0, 0, 1, 1 }, into, "each meaning with its own word");
            CaptionWordEffects.TranslationStarts(tokens, of, edges, new[] { 11.0, 13, 14 }, new[] { 0.0, 3 }, into);
            CollectionAssert.AreEqual(new[] { 0.0, 0, 0, 0, 0 }, into, "two words the script writes as one: their meanings together");

            // Nothing to match it to: shared out by length over 3 s of voice (word 2 stops at 12), whole words at once.
            CaptionWordEffects.TranslationStarts(CaptionWordEffects.Tokens("aa bb cc dd ee ff"), null, edges, new[] { 11.0, 12, 14 }, null, into);
            CollectionAssert.AreEqual(new[] { 0.0, 0, 1, 1, 3, 3 }, into);
        }

        [Test]
        public void Highlight_MarksAllThatMeansOneWord_Together()
        {
            var w = Spec(highlight: "Colour");
            w.Arabic = false;
            w.Translation = true;
            // Pieces 1 and 4 belong to the word said at 1 s, the one between them to the word at 2 s.
            var tr = new List<double> { 0, 1, 1, 2, 1 };
            CollectionAssert.AreEqual(new[] { 0f, 1f, 1f, 0f, 1f }, At(w, 1.5, default, tr).TranslationMarks);
            CollectionAssert.AreEqual(new[] { 0f, 0f, 0f, 1f, 0f }, At(w, 3.9, default, tr).TranslationMarks);
            CollectionAssert.AreEqual(new[] { false, true, false, false, false }, At(w, 1.5, default, tr).TranslationJoined);
            w = Spec("Fade", leave: "Fade");
            w.Translation = true;
            var m = At(w, 1.1, default, tr);
            Assert.Greater(m.TranslationWords[1].Alpha, 0f);
            Assert.AreEqual(m.TranslationWords[1].Alpha, m.TranslationWords[2].Alpha, "they come together");
            Assert.AreEqual(m.TranslationWords[1].Alpha, m.TranslationWords[4].Alpha);
            m = At(w, 2.1, default, tr);
            Assert.AreEqual(m.TranslationWords[1].Alpha, m.TranslationWords[4].Alpha, "and go together");
        }

        [Test]
        public void AyahNumber_IsHighlightedWithTheLastWord_UnlessSwitchedOff()
        {
            Assert.IsTrue(CaptionWordEffects.Resolve(new ProjectDocument(), null).Number, "on until the user switches it off");
            var w = Spec(highlight: "Colour");
            w.Number = true;
            Assert.AreEqual(0f, At(w, 1.5).SignMark);
            Assert.AreEqual(1f, At(w, 2.5).SignMark);
            w.Number = false;
            Assert.AreEqual(0f, At(w, 2.5).SignMark);
            w.Highlight = "Grow";
            Assert.IsTrue(At(w, 2.5).Sign.AtRest);
            w.Appear = "Fade";
            Assert.AreEqual(0f, At(w, 1.5).Sign.Alpha, "it still comes in with the last word");
            w.Number = true;
            Assert.Greater(At(w, 2.9).Sign.ScaleX, 1f);
        }

        [Test]
        public void Sentence_IsMatchedToTheRecitedWords()
        {
            string[] Of(string sentence, params string[] meanings)
            {
                var tokens = CaptionWordEffects.Tokens(sentence);
                var of = TranslationMatch.Align(tokens, meanings);
                return of == null ? null : meanings.Select((_, k) => string.Join(" ", tokens.Where((t, i) => of[i] == k))).ToArray();
            }
            CollectionAssert.AreEqual(new[] { "In the name", "of Allāh,", "the Entirely Merciful,", "the Especially Merciful." },
                Of("In the name of Allāh, the Entirely Merciful, the Especially Merciful.",
                    "In (the) name", "(of) Allah", "the Most Gracious", "the Most Merciful"));
            CollectionAssert.AreEqual(new[] { "Guide us", "to the path -", "straight" },
                Of("Guide us to the straight path -", "Guide us", "(to) the path", "the straight"), "the order may differ");
            CollectionAssert.AreEqual(new[] { "It is You", "we worship", "and You", "we ask for help." },
                Of("It is You we worship and You we ask for help.", "You Alone", "we worship", "and You Alone", "we ask for help"));
            Assert.IsNull(Of("eins zwei drei vier fünf", "one", "two"), "nothing alike: no guess");
            Assert.IsNull(TranslationMatch.Align(new string[0], new[] { "a" }));
            Assert.IsNull(TranslationMatch.Align(new[] { "a" }, null));
        }

        [Test]
        public void OlderProjects_KeepTheirWordByWordTransition()
        {
            var doc = new ProjectDocument();
            var a = new ManualCaption { id = "a" };
            var b = new ManualCaption { id = "b" };
            doc.manualCaptions.Add(a);
            doc.manualCaptions.Add(b);
            Assert.IsFalse(CaptionWordEffects.AdoptOldTransitions(doc), "nothing to do");
            var values = new StyleOverrides();
            values.Set("in", "Pop"); values.Set("inTime", "0.5"); values.Set("inWords", "As recited"); values.Set("out", "Fade");
            doc.overlays.Add(new OverlayEffect { type = "transition", values = values });
            b.overlayStyle.Set("transition/in", "Spin");
            b.overlayStyle.Set("transition/inWords", "Together");
            Assert.IsTrue(CaptionWordEffects.AdoptOldTransitions(doc));
            var w = CaptionWordEffects.Resolve(doc, a);
            Assert.AreEqual("Pop", w.Appear);
            Assert.AreEqual(0.5, w.AppearSeconds, 1e-6);
            Assert.IsTrue(w.AppearRecited);
            Assert.AreEqual("None", CaptionTransitions.Resolve(doc, a).In);
            Assert.AreEqual("Fade", CaptionTransitions.Resolve(doc, a).Out);
            Assert.AreEqual("Spin", CaptionTransitions.Resolve(doc, b).In, "a caption that moved as a block still does");
            Assert.AreEqual("None", CaptionWordEffects.Resolve(doc, b).Appear);
            Assert.IsFalse(CaptionWordEffects.AdoptOldTransitions(doc), "once");
        }
    }
}
