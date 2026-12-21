using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class TemplateTests
    {
        private static ProjectDocument DocWithCaption(out ManualCaption c)
        {
            var doc = new ProjectDocument();
            c = new ManualCaption { id = "c1" };
            c.arabicStyle.Set(CaptionStyleSchema.Size, "200");
            c.overlayStyle.Set(OverlayRules.CaptionKey(OverlayCatalog.TextGlow, OverlayRules.OnKey), "0");
            doc.manualCaptions.Add(c);
            OverlayRules.SetEnabled(doc, OverlayCatalog.Snow, true);
            return doc;
        }

        [Test]
        public void EveryTemplate_UsesOnlyKnownEffectsAndValues()
        {
            foreach (var t in CaptionTemplates.All)
            {
                Assert.AreSame(t, CaptionTemplates.Find(t.Id));
                foreach (var e in t.Effects)
                {
                    var def = OverlayCatalog.Find(e.Type);
                    Assert.IsNotNull(def, t.Id + " " + e.Type);
                    for (int i = 0; i + 1 < e.Values.Length; i += 2)
                    {
                        var f = OverlayCatalog.FindField(def, e.Values[i]);
                        Assert.IsNotNull(f, t.Id + " " + e.Type + "/" + e.Values[i]);
                        Assert.IsNotNull(CaptionStyleSchema.Normalize(f, e.Values[i + 1]), t.Id + " " + e.Values[i] + "=" + e.Values[i + 1]);
                    }
                }
                foreach (var pairs in new[] { t.Arabic, t.Translation })
                    for (int i = 0; i + 1 < pairs.Length; i += 2)
                        Assert.IsNotNull(CaptionStyleSchema.Normalize(CaptionStyleSchema.Find(pairs[i]), pairs[i + 1]), t.Id + " " + pairs[i]);
            }
        }

        [Test]
        public void Apply_ReplacesTheWholeLook_ForEveryCaption()
        {
            var doc = DocWithCaption(out var c);
            var t = CaptionTemplates.Find("t01");
            CaptionTemplates.Apply(doc, t, 20);

            Assert.AreEqual("t01", doc.templateId);
            Assert.AreEqual(20, doc.captionLook.translationId);
            Assert.IsFalse(OverlayRules.IsOn(doc, OverlayCatalog.Snow), "effects not in the template are gone");
            Assert.IsTrue(OverlayRules.IsOn(doc, OverlayCatalog.BlackWhite));
            Assert.IsTrue(OverlayRules.IsOn(doc, OverlayCatalog.Zoom));
            Assert.IsTrue(OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, c).Enabled, "a caption's own off is dropped");
            var ar = CaptionStyles.Resolve(doc, c, CaptionTarget.Arabic);
            Assert.AreEqual(115f, ar.Number(CaptionStyleSchema.Size), 1e-4);
            var tr = CaptionStyles.Resolve(doc, c, CaptionTarget.Translation);
            Assert.AreEqual(CaptionStyleSchema.FontOptions[1], tr.Choice(CaptionStyleSchema.Font));
            var w = CaptionWordEffects.Resolve(doc, c);
            Assert.IsTrue(w.Accents);
            Assert.AreEqual(0.7, w.Ramp, 1e-6);
            var s = CaptionTransitions.Resolve(doc, c);
            Assert.AreEqual("Soft zoom", s.In);
        }

        [Test]
        public void Apply_KeepsTheProjectsOwnTranslation()
        {
            var doc = new ProjectDocument();
            doc.captionLook.translationId = 85;
            CaptionTemplates.Apply(doc, CaptionTemplates.Find("t01"), 20);
            Assert.AreEqual(85, doc.captionLook.translationId);
        }

        [Test]
        public void KeyWordColours_TakeTurns()
        {
            var w = new WordSpec { Colour = Color.white, Accents = true, Accent1 = Color.green, Accent2 = Color.yellow };
            Assert.AreEqual(Color.white, w.ColourOf(0));
            Assert.AreEqual(Color.green, w.ColourOf(1));
            Assert.AreEqual(Color.white, w.ColourOf(2));
            Assert.AreEqual(Color.yellow, w.ColourOf(3));
            w.Accents = false;
            Assert.AreEqual(Color.white, w.ColourOf(1));
        }

        [Test]
        public void TranslationFont_ClassicSerif_OnlyForLatinScript()
        {
            Assert.AreEqual("cinzel", CaptionStyleSchema.FontKey(CaptionStyleSchema.FontOptions[1], "latin"));
            Assert.AreEqual("urdu", CaptionStyleSchema.FontKey(CaptionStyleSchema.FontOptions[1], "urdu"));
            Assert.AreEqual("latin", CaptionStyleSchema.FontKey(CaptionStyleSchema.FontOptions[0], "latin"));
        }

        [Test]
        public void ShotTimes_FindCutsClipStartAndEnd()
        {
            var doc = new ProjectDocument();
            doc.videoClips.Add(new TimelineClip { id = "a", sourceIn = 0, sourceOut = 4, timelineStart = 0 });
            doc.videoClips.Add(new TimelineClip { id = "b", sourceIn = 0, sourceOut = 6, timelineStart = 4 });
            var p = ShotTimes.At(doc, 3.5);
            Assert.AreEqual(3.5, p.SinceShot, 1e-9);
            Assert.AreEqual(0.5, p.UntilCut, 1e-9);
            Assert.IsTrue(double.IsInfinity(p.SinceCut));
            Assert.AreEqual(6.5, p.UntilEnd, 1e-9);
            p = ShotTimes.At(doc, 5);
            Assert.AreEqual(1, p.SinceShot, 1e-9);
            Assert.AreEqual(1, p.SinceCut, 1e-9);
            Assert.IsTrue(double.IsInfinity(p.UntilCut));
        }

        [Test]
        public void ShotTimes_CountClips_AndFindCaptionChangesOnTheTimeline()
        {
            var doc = new ProjectDocument();
            doc.videoClips.Add(new TimelineClip { id = "a", sourceIn = 0, sourceOut = 4, timelineStart = 0 });
            doc.videoClips.Add(new TimelineClip { id = "b", sourceIn = 10, sourceOut = 16, timelineStart = 4 });
            doc.activeCaptionMediaId = "b";
            doc.manualCaptions.Add(new ManualCaption { id = "1", start = 10, end = 12 });
            doc.manualCaptions.Add(new ManualCaption { id = "2", start = 12, end = 13, kind = ManualCaptionKind.Silence });
            doc.manualCaptions.Add(new ManualCaption { id = "3", start = 13, end = 15 });
            Assert.AreEqual(0, ShotTimes.At(doc, 2).ShotIndex);
            var p = ShotTimes.At(doc, 6.5); // media 12.5
            Assert.AreEqual(1, p.ShotIndex);
            Assert.AreEqual(0.5, p.UntilCaption, 1e-9, "caption 3 starts at timeline 7");
            Assert.IsTrue(double.IsInfinity(p.SinceCaption), "the first caption is no change, a silence neither");
            Assert.AreEqual(1, ShotTimes.At(doc, 8).SinceCaption, 1e-9);
        }

        [Test]
        public void Apply_PlacesEveryCaption_WhenTheTemplateSaysWhere()
        {
            var doc = DocWithCaption(out var c);
            c.hasPlacement = true;
            c.placement = new CaptionPlacement { centerX = 0.9f };
            CaptionTemplates.Apply(doc, CaptionTemplates.Find("t04"), 20);
            Assert.IsFalse(c.hasPlacement);
            Assert.AreEqual(0.27f, doc.captionPlacement.centerX, 1e-6);
            Assert.AreEqual(0, doc.captionLook.translationId, "this template shows no translation");
        }

        [Test]
        public void Settle_LandsBigAndComesToRest()
        {
            Assert.Greater(CaptionMotion.Pose("Settle", 0.05, false).ScaleX, 1.04f);
            Assert.IsTrue(CaptionMotion.Pose("Settle", 1.0, false).AtRest);
            Assert.AreEqual("garamond", CaptionStyleSchema.FontKey(CaptionStyleSchema.FontOptions[2], "latin"));
        }

        [Test]
        public void SoftZoom_GrowsInAndOutWithoutJumping()
        {
            var start = CaptionMotion.Pose("Soft zoom", 0.01, false);
            Assert.AreEqual(0.96f, start.ScaleX, 0.005f);
            var rest = CaptionMotion.Pose("Soft zoom", 1.0, false);
            Assert.IsTrue(rest.AtRest);
        }
    }
}
