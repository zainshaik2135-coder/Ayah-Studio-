using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.Tests.EditMode
{
    public class CaptionStyleTests
    {
        private static ProjectDocument Doc(params ManualCaption[] caps)
        {
            var doc = new ProjectDocument();
            doc.manualCaptions.AddRange(caps);
            return doc;
        }

        private static ManualCaption Cap(string id) => new ManualCaption { id = id, kind = ManualCaptionKind.Words, surah = 1, ayah = 2 };

        [Test]
        public void Resolve_UsesSchemaDefaults_WhenNothingSet()
        {
            var st = CaptionStyles.Resolve(Doc(), null, CaptionTarget.Arabic);
            Assert.AreEqual(100f, st.Number(CaptionStyleSchema.Size));
            Assert.IsTrue(st.On(CaptionStyleSchema.ShadowOn));
            Assert.IsFalse(st.On(CaptionStyleSchema.OutlineOn));
            Assert.AreEqual("#FFFFFF", st.Raw(CaptionStyleSchema.Color));
        }

        [Test]
        public void ThisCaption_OverridesOnlyThatCaption()
        {
            var a = Cap("a"); var b = Cap("b");
            var doc = Doc(a, b);
            Assert.IsTrue(CaptionStyles.Write(doc, a, CaptionTarget.Arabic, CaptionStyleSchema.Color, "#FFD27A", StyleScope.ThisCaption));
            Assert.AreEqual("#FFD27A", CaptionStyles.Resolve(doc, a, CaptionTarget.Arabic).Raw(CaptionStyleSchema.Color));
            Assert.AreEqual("#FFFFFF", CaptionStyles.Resolve(doc, b, CaptionTarget.Arabic).Raw(CaptionStyleSchema.Color));
        }

        [Test]
        public void AllCaptions_ClearsEveryCaptionsOwnValueForThatKey()
        {
            var a = Cap("a");
            var doc = Doc(a);
            CaptionStyles.Write(doc, a, CaptionTarget.Arabic, CaptionStyleSchema.Color, "#FFD27A", StyleScope.ThisCaption);
            CaptionStyles.Write(doc, a, CaptionTarget.Arabic, CaptionStyleSchema.Size, "150", StyleScope.ThisCaption);
            CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Color, "#60A5FA", StyleScope.AllCaptions);
            var st = CaptionStyles.Resolve(doc, a, CaptionTarget.Arabic);
            Assert.AreEqual("#60A5FA", st.Raw(CaptionStyleSchema.Color), "all captions really means all");
            Assert.AreEqual(150f, st.Number(CaptionStyleSchema.Size), "other own values stay");
        }

        [Test]
        public void Write_ClampsNumbers_AndRefusesBadValues()
        {
            var doc = Doc();
            Assert.IsTrue(CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Size, "9999", StyleScope.AllCaptions));
            Assert.AreEqual(300f, CaptionStyles.Resolve(doc, null, CaptionTarget.Arabic).Number(CaptionStyleSchema.Size));
            Assert.IsFalse(CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Color, "gold", StyleScope.AllCaptions));
            Assert.IsFalse(CaptionStyles.Write(doc, null, CaptionTarget.Arabic, "nope", "1", StyleScope.AllCaptions));
            Assert.IsFalse(CaptionStyles.Write(doc, null, CaptionTarget.Translation, CaptionStyleSchema.Caps, "Sideways", StyleScope.AllCaptions));
        }

        [Test]
        public void ArabicBreakingSettings_AreTranslationOnly()
        {
            var doc = Doc();
            Assert.IsFalse(CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.LetterSpacing, "4", StyleScope.AllCaptions));
            Assert.IsFalse(CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Caps, "UPPER", StyleScope.AllCaptions));
            Assert.IsFalse(CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Italic, "1", StyleScope.AllCaptions));
            Assert.IsTrue(CaptionStyles.Write(doc, null, CaptionTarget.Translation, CaptionStyleSchema.Caps, "UPPER", StyleScope.AllCaptions));
        }

        [Test]
        public void Write_DefaultValueForAll_StoresNothing()
        {
            var doc = Doc();
            CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Size, "150", StyleScope.AllCaptions);
            CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Size, "100", StyleScope.AllCaptions);
            Assert.IsTrue(doc.captionLook.arabic.IsEmpty);
        }

        [Test]
        public void ResetGroup_ThisCaption_KeepsProjectLook()
        {
            var a = Cap("a");
            var doc = Doc(a);
            CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.OutlineOn, "1", StyleScope.AllCaptions);
            CaptionStyles.Write(doc, a, CaptionTarget.Arabic, CaptionStyleSchema.OutlineColor, "#FACC15", StyleScope.ThisCaption);
            CaptionStyles.ResetGroup(doc, a, CaptionTarget.Arabic, CaptionStyleSchema.GroupOutline, StyleScope.ThisCaption);
            var st = CaptionStyles.Resolve(doc, a, CaptionTarget.Arabic);
            Assert.IsTrue(st.On(CaptionStyleSchema.OutlineOn));
            Assert.AreEqual("#000000", st.Raw(CaptionStyleSchema.OutlineColor));
        }

        [Test]
        public void RemovedSettings_AreGone_AndOldStoredKeysIgnored()
        {
            foreach (string key in new[] { "align", "glowOn", "glowColor", "glowSize", "boxOn", "boxColor", "boxOpacity", "boxRadius", "boxPadding" })
                Assert.IsNull(CaptionStyleSchema.Find(key), key);
            var a = Cap("a");
            a.arabicStyle.Set("glowOn", "1");
            var doc = Doc(a);
            Assert.IsNull(CaptionStyles.Resolve(doc, a, CaptionTarget.Arabic).Raw("glowOn"));
        }

        [Test]
        public void ApplyCaptionToAll_PromotesOwnLook()
        {
            var a = Cap("a"); var b = Cap("b");
            var doc = Doc(a, b);
            CaptionStyles.Write(doc, a, CaptionTarget.Translation, CaptionStyleSchema.Bold, "1", StyleScope.ThisCaption);
            CaptionStyles.ApplyCaptionToAll(doc, a);
            Assert.IsTrue(CaptionStyles.Resolve(doc, b, CaptionTarget.Translation).On(CaptionStyleSchema.Bold));
            Assert.IsTrue(a.translationStyle.IsEmpty);
        }

        [Test]
        public void InvalidStoredValue_IsIgnored_NotGuessed()
        {
            var a = Cap("a");
            a.arabicStyle.Set(CaptionStyleSchema.Color, "not-a-colour");
            var doc = Doc(a);
            Assert.AreEqual("#FFFFFF", CaptionStyles.Resolve(doc, a, CaptionTarget.Arabic).Raw(CaptionStyleSchema.Color));
        }

        [Test]
        public void Look_SurvivesJsonRoundTrip()
        {
            var a = Cap("a");
            var doc = Doc(a);
            CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.OutlineOn, "1", StyleScope.AllCaptions);
            CaptionStyles.Write(doc, a, CaptionTarget.Translation, CaptionStyleSchema.Size, "80", StyleScope.ThisCaption);
            CaptionStyles.SetTranslation(doc, 20);
            var copy = JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc));
            Assert.AreEqual(20, copy.captionLook.translationId);
            Assert.IsTrue(CaptionStyles.Resolve(copy, copy.manualCaptions[0], CaptionTarget.Arabic).On(CaptionStyleSchema.OutlineOn));
            Assert.AreEqual(80f, CaptionStyles.Resolve(copy, copy.manualCaptions[0], CaptionTarget.Translation).Number(CaptionStyleSchema.Size));
        }

        [Test]
        public void SessionUndo_RestoresLook()
        {
            var doc = Doc();
            var layout = new FixedLayout();
            var session = new ManualCaptionSession(doc, "m", layout);
            session.MarkUndoPoint();
            CaptionStyles.Write(doc, null, CaptionTarget.Arabic, CaptionStyleSchema.Size, "200", StyleScope.AllCaptions);
            int v = CaptionStyles.Version;
            Assert.IsTrue(session.Undo());
            Assert.AreEqual(100f, CaptionStyles.Resolve(doc, null, CaptionTarget.Arabic).Number(CaptionStyleSchema.Size));
            Assert.Greater(CaptionStyles.Version, v, "undo must restyle the preview");
        }

        private sealed class FixedLayout : IWordLayout
        {
            public int AyahCount(int surah) => 7;
            public int[][] Tiles(int surah, int ayah) => new[] { new[] { 0 }, new[] { 1 }, new[] { 2 }, new[] { 3 } };
        }
    }

    public class BundledTranslationTests
    {
        private static Translations Load()
        {
            var repo = new QuranRepository(Resources.Load<TextAsset>(QuranRepository.ResourcePath));
            return new Translations(Resources.Load<TextAsset>(Translations.Folder + "index"), repo.MushafIndex);
        }

        [Test]
        public void Catalogue_LoadsWithManyLanguages()
        {
            var t = Load();
            Assert.IsEmpty(t.Problem);
            var languages = new HashSet<string>();
            foreach (var i in t.All) languages.Add(i.language);
            Assert.Greater(t.All.Count, 80);
            Assert.Greater(languages.Count, 40);
        }

        [Test]
        public void EveryTranslation_HasAllAyahs()
        {
            var t = Load();
            foreach (var info in t.All)
            {
                Assert.IsNotNull(t.Ayah(info.id, 1, 1), info.name);
                Assert.IsNotNull(t.Ayah(info.id, 114, 6), info.name);
            }
        }

        [Test]
        public void SaheehInternational_FullAyah_NoFootnotes()
        {
            var t = Load();
            string text = t.Ayah(20, 1, 1);
            StringAssert.StartsWith("In the name of All", text);
            StringAssert.DoesNotContain("<sup", text);
        }

        [Test]
        public void PartialCaption_ShowsOnlyItsWords_WholeCaption_ShowsAyah()
        {
            var t = Load();
            // 1:2 "al-hamdu lillahi rabbi l-'alamin" (4 words)
            var part = new ManualCaption { kind = ManualCaptionKind.Words, surah = 1, ayah = 2, startWord = 0, endWord = 1 };
            var whole = new ManualCaption { kind = ManualCaptionKind.Words, surah = 1, ayah = 2, startWord = 0, endWord = 3 };
            string p = t.ForCaption(part, 20, 4);
            string w = t.ForCaption(whole, 20, 4);
            Assert.AreEqual(t.Ayah(20, 1, 2), w);
            Assert.AreEqual(t.Words("en", 1, 2, 0, 1), p);
            StringAssert.DoesNotContain("worlds", p, "part of the ayah never shows the rest of its meaning");
        }

        [Test]
        public void OwnWording_Wins_Auzubillah_HasNoInventedTranslation()
        {
            var t = Load();
            var own = new ManualCaption { kind = ManualCaptionKind.Words, surah = 1, ayah = 2, startWord = 0, endWord = 1, translationText = "Mine" };
            Assert.AreEqual("Mine", t.ForCaption(own, 20, 4));
            var auz = new ManualCaption { kind = ManualCaptionKind.Phrase, phraseKey = ManualCaption.PhraseAuzubillah };
            Assert.AreEqual(string.Empty, t.ForCaption(auz, 20, 4));
            var bism = new ManualCaption { kind = ManualCaptionKind.Phrase, phraseKey = ManualCaption.PhraseBismillah };
            Assert.AreEqual(t.Ayah(20, 1, 1), t.ForCaption(bism, 20, 4));
        }
    }
}
