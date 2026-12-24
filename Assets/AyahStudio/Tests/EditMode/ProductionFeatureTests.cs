using NUnit.Framework;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.Tests.EditMode
{
    /// <summary>Clip volume, max lines, and the other production settings added 2026-12-22.</summary>
    public class ProductionFeatureTests
    {
        // ---- clip volume ----
        [Test]
        public void ClipGain_FollowsVolumeAndMute()
        {
            var c = new TimelineClip();
            Assert.AreEqual(1f, c.Gain, "new clips play as recorded");
            c.volume = 0.4f;
            Assert.AreEqual(0.4f, c.Gain, 1e-6);
            c.muted = true;
            Assert.AreEqual(0f, c.Gain);
            c.muted = false; c.volume = 3f;
            Assert.AreEqual(1f, c.Gain, "never louder than recorded");
        }

        [Test]
        public void ClipVolume_OldProjectsLoadAtFullVolume()
        {
            var c = JsonUtility.FromJson<TimelineClip>("{\"id\":\"a\",\"sourceOut\":3}");
            Assert.AreEqual(1f, c.volume);
            Assert.IsFalse(c.muted);
        }

        [Test]
        public void SplitAndDuplicate_KeepTheClipsVolume()
        {
            var d = new ProjectDocument();
            d.videoClips.Add(new TimelineClip { id = "a", mediaAssetId = "m", sourceIn = 0, sourceOut = 10, volume = 0.3f, muted = true });
            TimelineLayout.LayoutVideo(d.videoClips);
            var split = ClipEditing.Split(d, "a", 4);
            Assert.IsTrue(split.Ok);
            var second = ClipEditing.Find(d, split.SelectClipId, out _);
            Assert.AreEqual(0.3f, second.volume);
            Assert.IsTrue(second.muted);
            var dup = ClipEditing.Duplicate(d, "a");
            Assert.IsTrue(dup.Ok);
            Assert.AreEqual(0.3f, ClipEditing.Find(d, dup.SelectClipId, out _).volume);
        }

        // ---- max lines ----
        [Test]
        public void MaxLines_FitsAtFullSizeWhenItAlreadyFits()
        {
            var words = new[] { 30f, 30f, 30f };
            Assert.AreEqual(1f, CaptionLines.LargestFit(words, 100f, 1));
            Assert.AreEqual(1f, CaptionLines.LargestFit(words, 50f, 0), "no limit never shrinks");
        }

        [Test]
        public void MaxLines_ShrinksUntilTheWordsTakeTheLimit()
        {
            var words = new[] { 40f, 40f, 40f, 40f }; // 160 px of words in a 100 px box: 2 lines at full size
            Assert.AreEqual(2, CaptionLines.Count(words, 100f, 1f));
            float fit = CaptionLines.LargestFit(words, 100f, 1);
            Assert.LessOrEqual(CaptionLines.Count(words, 100f, fit), 1);
            Assert.AreEqual(100f / 160f, fit, 0.01f, "the largest size that still fits");
        }

        [Test]
        public void MaxLines_AWordWiderThanTheBoxShrinksToo()
        {
            var words = new[] { 150f };
            float fit = CaptionLines.LargestFit(words, 100f, 2);
            Assert.LessOrEqual(150f * fit, 100.5f);
        }

        [Test]
        public void LineSettings_HaveDefaultsThatChangeNothing()
        {
            Assert.AreEqual("100", CaptionStyleSchema.Find(CaptionStyleSchema.LineSpacing).ArabicDefault);
            Assert.AreEqual(CaptionStyleSchema.MaxLineOptions[0], CaptionStyleSchema.Find(CaptionStyleSchema.MaxLines).ArabicDefault);
            Assert.AreEqual(0, CaptionStyleSchema.LineLimit(CaptionStyleSchema.MaxLineOptions[0]));
            Assert.AreEqual(3, CaptionStyleSchema.LineLimit("3"));
            Assert.AreEqual("0", CaptionStyleSchema.Find(CaptionStyleSchema.BoxOn).ArabicDefault, "box is off in old projects");
        }

        // ---- dim layer ----
        [Test]
        public void DimLayer_IsAVideoEffectWithItsSettings()
        {
            var def = OverlayCatalog.Find(OverlayCatalog.Dim);
            Assert.IsNotNull(def);
            Assert.AreEqual(EffectSection.Video, def.Section);
            Assert.IsNotNull(OverlayCatalog.FindField(def, OverlayCatalog.Amount));
            Assert.IsNotNull(OverlayCatalog.FindField(def, OverlayCatalog.Shape));
            Assert.AreEqual(OverlayCatalog.Dim, OverlayCatalog.All[0].Type, "first in the effects list");
        }
        // ---- ayah numbers ----
        [Test]
        public void AyahNumbers_FormatInEachDigitSet()
        {
            Assert.AreEqual("12", CaptionStyleSchema.InDigits(12, "Western"));
            Assert.AreEqual("\u0661\u0662", CaptionStyleSchema.InDigits(12, "Arabic"));
            Assert.AreEqual("\u06F1\u06F2", CaptionStyleSchema.InDigits(12, "Persian"));
            Assert.AreEqual("\uFD3E5\uFD3F", CaptionStyleSchema.AyahNumberText("Brackets", "Western", 5));
            Assert.AreEqual(string.Empty, CaptionStyleSchema.AyahNumberText("Hidden", "Western", 5));
            Assert.IsNull(CaptionStyleSchema.AyahNumberText("Script's sign", "Western", 5), "null = the script's own sign");
        }

        [Test]
        public void TranslationNumber_OffLeavesTextUnchanged()
        {
            Assert.AreEqual("Praise", CaptionStyleSchema.NumberedTranslation("Praise", "Off", "Western", 1, 2));
            Assert.AreEqual("(2) Praise", CaptionStyleSchema.NumberedTranslation("Praise", "(5)", "Western", 1, 2));
            Assert.AreEqual("2. Praise", CaptionStyleSchema.NumberedTranslation("Praise", "5.", "Western", 1, 2));
            Assert.AreEqual("1:2 Praise", CaptionStyleSchema.NumberedTranslation("Praise", "s:5", "Western", 1, 2));
        }

        // ---- phrases ----
        [Test]
        public void Phrases_IstiadhaIsTheScriptsOwnText_AndBooksAreUnique()
        {
            Assert.AreEqual(ScriptText.AuzubillahHafs, CaptionPhrases.ByKey(ManualCaption.PhraseAuzubillah).Hafs);
            var seen = new System.Collections.Generic.HashSet<int>();
            foreach (var p in CaptionPhrases.All)
            {
                Assert.IsTrue(seen.Add(p.Book), "book " + p.Book + " used twice");
                Assert.Less(p.Book, 0, "phrase books never collide with surahs");
                Assert.AreSame(p, CaptionPhrases.ByBook(p.Book));
                if (p.Key != ManualCaption.PhraseBismillah)
                    Assert.AreEqual(p.Hafs.Split(' ').Length, p.WordCount, p.Key);
            }
        }

        // ---- elements ----
        [Test]
        public void Elements_OldProjectsLoadWithNone_AndTimesWork()
        {
            var doc = JsonUtility.FromJson<ProjectDocument>("{\"schemaVersion\":4}");
            Assert.IsFalse(ElementRules.Any(doc));
            var e = ElementRules.Create(ProjectElement.Text);
            Assert.IsTrue(e.ShowsAt(0) && e.ShowsAt(9999), "whole video by default");
            e.start = 2; e.end = 5;
            Assert.IsFalse(e.ShowsAt(1.9));
            Assert.IsTrue(e.ShowsAt(2));
            Assert.IsFalse(e.ShowsAt(5), "end is exclusive");
            Assert.AreEqual("0:02 to 0:05", ElementRules.Timing(e));
        }

        [Test]
        public void SurahName_FollowsTheFirstCaptionUnlessChosen()
        {
            var doc = new ProjectDocument();
            var e = ElementRules.Create(ProjectElement.SurahName);
            Assert.AreEqual(0, ElementRules.SurahOf(doc, e));
            doc.manualCaptions.Add(new ManualCaption { kind = ManualCaptionKind.Phrase, phraseKey = ManualCaption.PhraseBismillah });
            doc.manualCaptions.Add(new ManualCaption { kind = ManualCaptionKind.Words, surah = 67, ayah = 1 });
            Assert.AreEqual(67, ElementRules.SurahOf(doc, e));
            e.surah = 36;
            Assert.AreEqual(36, ElementRules.SurahOf(doc, e));
            string before = ElementRules.ShowingKey(doc, 0);
            doc.elements.Add(e);
            Assert.AreNotEqual(before, ElementRules.ShowingKey(doc, 0));
        }

        [Test]
        public void ElementsRoundTripThroughJson()
        {
            var doc = new ProjectDocument();
            var e = ElementRules.Create(ProjectElement.ReciterName);
            e.text = "Mishary Alafasy"; e.arabic = "مشاري العفاسي"; e.end = 12;
            doc.elements.Add(e);
            var back = JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc));
            Assert.AreEqual(1, back.elements.Count);
            Assert.AreEqual("Mishary Alafasy", back.elements[0].text);
            Assert.AreEqual("مشاري العفاسي", back.elements[0].arabic);
            Assert.AreEqual(12, back.elements[0].end);
        }
        // ---- presets ----
        [Test]
        public void Preset_CarriesTheLookToAnotherProject_WithoutSharingObjects()
        {
            var a = new ProjectDocument { captionScript = 2 };
            a.captionLook.arabic.Set(CaptionStyleSchema.LineSpacing, "140");
            a.overlays.Add(new OverlayEffect { type = OverlayCatalog.Dim, enabled = true });
            a.elements.Add(ElementRules.Create(ProjectElement.SurahName));
            a.elements.Add(ElementRules.Create(ProjectElement.Logo));
            var saved = LookPresets.FromJson(LookPresets.ToJson(new LookPresetList { presets = { LookPresets.Capture(a, "  Night  ") } }));
            var p = saved.presets[0];
            Assert.AreEqual("Night", p.name);
            Assert.AreEqual(1, p.elements.Count, "logos stay with their project");

            var b = new ProjectDocument();
            var logo = ElementRules.Create(ProjectElement.Logo);
            b.elements.Add(logo);
            b.elements.Add(ElementRules.Create(ProjectElement.Text));
            var cap = new ManualCaption { kind = ManualCaptionKind.Words, surah = 1, ayah = 1 };
            cap.arabicStyle.Set(CaptionStyleSchema.LineSpacing, "90");
            b.manualCaptions.Add(cap);
            LookPresets.Apply(b, p);
            Assert.AreEqual(2, b.captionScript);
            Assert.IsTrue(b.captionLook.arabic.TryGet(CaptionStyleSchema.LineSpacing, out string spacing));
            Assert.AreEqual("140", spacing);
            Assert.IsFalse(cap.arabicStyle.TryGet(CaptionStyleSchema.LineSpacing, out _), "own values dropped, as a template does");
            Assert.AreEqual(1, b.overlays.Count);
            Assert.Contains(logo, b.elements);
            Assert.AreEqual(2, b.elements.Count, "text elements replaced, logo kept");
            b.overlays[0].enabled = false;
            Assert.IsTrue(p.overlays[0].enabled, "the preset keeps its own copy");
        }

        [Test]
        public void Presets_UnreadableFileGivesNull()
        {
            Assert.IsNull(LookPresets.FromJson("{ not json"));
            Assert.AreEqual(0, LookPresets.FromJson(string.Empty).presets.Count);
        }
        // ---- clip transitions ----
        [Test]
        public void ClipTransition_RunsAroundItsCutOnly()
        {
            var doc = new ProjectDocument();
            doc.videoClips.Add(new TimelineClip { id = "a", sourceIn = 0, sourceOut = 4, timelineStart = 0, transition = "flash" });
            doc.videoClips.Add(new TimelineClip { id = "b", sourceIn = 0, sourceOut = 4, timelineStart = 4, transition = "dip", transitionLength = 1f });
            Assert.IsTrue(ClipTransitions.Any(doc));
            Assert.IsFalse(ClipTransitions.At(doc, 0.1, out _, out _, out _, out _), "the first clip has no cut before it");
            Assert.IsFalse(ClipTransitions.At(doc, 3.4, out _, out _, out _, out _));
            Assert.IsTrue(ClipTransitions.At(doc, 3.6, out int kind, out float length, out double since, out double until));
            Assert.AreEqual(2, kind, "dip to black = the cut shader's kind 2");
            Assert.AreEqual(1f, length);
            Assert.AreEqual(0.4, until, 1e-9);
            Assert.IsTrue(double.IsPositiveInfinity(since));
            Assert.IsTrue(ClipTransitions.At(doc, 4.2, out _, out _, out since, out _));
            Assert.AreEqual(0.2, since, 1e-9);
        }

        [Test]
        public void ClipTransition_SplitStartsPlain_DuplicateKeepsIt()
        {
            var doc = new ProjectDocument();
            doc.videoClips.Add(new TimelineClip { id = "a", mediaAssetId = "m", sourceIn = 0, sourceOut = 4 });
            doc.videoClips.Add(new TimelineClip { id = "b", mediaAssetId = "m", sourceIn = 0, sourceOut = 4, timelineStart = 4, transition = "glitch" });
            var split = ClipEditing.Split(doc, "b", 6);
            Assert.IsTrue(split.Ok, split.Reason);
            Assert.AreEqual(string.Empty, ClipEditing.Find(doc, split.SelectClipId, out _).transition, "a split is no cut");
            var dup = ClipEditing.Duplicate(doc, "b");
            Assert.AreEqual("glitch", ClipEditing.Find(doc, dup.SelectClipId, out _).transition);
        }
    }
}
