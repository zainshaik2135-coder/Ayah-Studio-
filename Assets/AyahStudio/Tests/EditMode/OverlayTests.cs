using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class OverlayTests
    {
        [Test]
        public void Resolve_UsesDefaults_AndOffUntilEnabled()
        {
            var doc = new ProjectDocument();
            var s = OverlayRules.Resolve(doc, OverlayCatalog.TextGlow);
            Assert.IsFalse(s.Enabled);
            Assert.AreEqual(0.6f, s.Number(OverlayCatalog.GlowIntensity), 1e-4);
            Assert.IsFalse(OverlayRules.AnyOn(doc));
            Assert.IsTrue(OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true));
            Assert.IsTrue(OverlayRules.AnyOn(doc));
        }

        [Test]
        public void Write_ClampsRefusesBad_AndDefaultStoresNothing()
        {
            var doc = new ProjectDocument();
            Assert.IsTrue(OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity, "9999"));
            Assert.AreEqual(10f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow).Number(OverlayCatalog.GlowIntensity));
            Assert.IsFalse(OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.GlowColor, "gold"));
            Assert.IsFalse(OverlayRules.Write(doc, OverlayCatalog.TextGlow, "nope", "1"));
            Assert.IsFalse(OverlayRules.Write(doc, "unknown", "x", "1"));
            OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity, "0.6");
            Assert.IsTrue(OverlayRules.Find(doc, OverlayCatalog.TextGlow).values.IsEmpty);
        }

        [Test]
        public void Overlays_SurviveJson_AndReset()
        {
            var doc = new ProjectDocument();
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true);
            OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.TextGlowScattering, "4");
            var copy = JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc));
            Assert.IsTrue(OverlayRules.IsOn(copy, OverlayCatalog.TextGlow));
            Assert.AreEqual(4f, OverlayRules.Resolve(copy, OverlayCatalog.TextGlow).Number(OverlayCatalog.TextGlowScattering));
            OverlayRules.Reset(copy, OverlayCatalog.TextGlow);
            Assert.AreEqual(10f, OverlayRules.Resolve(copy, OverlayCatalog.TextGlow).Number(OverlayCatalog.TextGlowScattering));
            Assert.IsTrue(OverlayRules.IsOn(copy, OverlayCatalog.TextGlow));
        }

        private static ProjectDocument TwoCaptions(out ManualCaption a, out ManualCaption b)
        {
            var doc = new ProjectDocument();
            a = new ManualCaption { id = "a" };
            b = new ManualCaption { id = "b" };
            doc.manualCaptions.Add(a);
            doc.manualCaptions.Add(b);
            return doc;
        }

        [Test]
        public void ThisCaption_OverridesOnlyThatCaption()
        {
            var doc = TwoCaptions(out var a, out var b);
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true);
            Assert.IsTrue(OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity, "3", a));
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, false, b);
            Assert.AreEqual(3f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Number(OverlayCatalog.GlowIntensity), 1e-4);
            Assert.AreEqual(0.6f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, b).Number(OverlayCatalog.GlowIntensity), 1e-4);
            Assert.IsTrue(OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Enabled);
            Assert.IsFalse(OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, b).Enabled);
            Assert.IsTrue(OverlayRules.HasOwn(a, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity));
        }

        [Test]
        public void AllCaptions_ClearsCaptionValues_AndResetScopes()
        {
            var doc = TwoCaptions(out var a, out var b);
            OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity, "3", a);
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true, b);
            Assert.IsTrue(OverlayRules.OnAnywhere(doc, OverlayCatalog.TextGlow));
            OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity, "5");
            Assert.IsFalse(OverlayRules.HasOwn(a, OverlayCatalog.TextGlow, OverlayCatalog.GlowIntensity));
            Assert.AreEqual(5f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Number(OverlayCatalog.GlowIntensity), 1e-4);
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, false);
            Assert.IsFalse(OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, b).Enabled);

            OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.TextGlowScattering, "2", a);
            OverlayRules.Reset(doc, OverlayCatalog.TextGlow, a);
            Assert.AreEqual(5f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Number(OverlayCatalog.GlowIntensity), 1e-4);
            Assert.AreEqual(10f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Number(OverlayCatalog.TextGlowScattering), 1e-4);
            OverlayRules.Reset(doc, OverlayCatalog.TextGlow);
            Assert.AreEqual(0.6f, OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Number(OverlayCatalog.GlowIntensity), 1e-4);
        }

        [Test]
        public void LegacyTranslationOnlyTarget_MeansArabicDoesNotGlow()
        {
            var doc = new ProjectDocument();
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true);
            var o = OverlayRules.Find(doc, OverlayCatalog.TextGlow);
            o.values = new StyleOverrides();
            o.values.Set(OverlayCatalog.LegacyTarget, OverlayCatalog.LegacyTargetTranslation);
            var s = OverlayRules.Resolve(doc, OverlayCatalog.TextGlow);
            Assert.AreEqual("Off", s.Raw(OverlayCatalog.TextGlowArabic));
            Assert.AreEqual("On", s.Raw(OverlayCatalog.TextGlowTranslation));
            OverlayRules.Write(doc, OverlayCatalog.TextGlow, OverlayCatalog.TextGlowArabic, "On");
            Assert.AreEqual("On", OverlayRules.Resolve(doc, OverlayCatalog.TextGlow).Raw(OverlayCatalog.TextGlowArabic));
        }

        [Test]
        public void EveryEffect_HasAPlaceAName_AndSettingsThatSurviveSaving()
        {
            var types = new HashSet<string>();
            var slots = new HashSet<int>();
            foreach (var def in OverlayCatalog.All)
            {
                Assert.IsTrue(types.Add(def.Type), def.Type);
                Assert.IsNotEmpty(def.Label);
                Assert.IsNotEmpty(def.Group);
                if (def.Section == EffectSection.Video) Assert.IsTrue(slots.Add(def.Slot), "one slot each: " + def.Type);
                else Assert.IsNotNull(OverlayCatalog.FindField(def, OverlayCatalog.TextGlowArabic), def.Type);
                foreach (var f in def.Fields)
                    Assert.AreEqual(f.ArabicDefault, CaptionStyleSchema.Normalize(f, f.ArabicDefault), def.Type + "/" + f.Key);
                for (int k = 0; def.Sample != null && k < def.Sample.Length; k += 2)
                {
                    var f = OverlayCatalog.FindField(def, def.Sample[k]);
                    Assert.AreEqual(def.Sample[k + 1], CaptionStyleSchema.Normalize(f, def.Sample[k + 1]), def.Type + " sample " + def.Sample[k]);
                }
                var doc = new ProjectDocument();
                Assert.IsFalse(OverlayRules.Resolve(doc, def.Type).Enabled);
                OverlayRules.SetEnabled(doc, def.Type, true);
                var copy = JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc));
                Assert.IsTrue(OverlayRules.IsOn(copy, def.Type));
            }
            Assert.AreEqual(OverlayCatalog.TextGlow, OverlayCatalog.In(EffectSection.Text).First().Type, "text glow comes first");
        }

        [Test]
        public void NodeEffects_KeepNodesSettings_InOneList()
        {
            Assert.GreaterOrEqual(NodeEffects.All.Count, 45);
            var labels = new HashSet<string>();
            foreach (var def in OverlayCatalog.All) Assert.IsTrue(labels.Add(def.Label), "one name each in the list: " + def.Label);
            var block = OverlayCatalog.Find("nvGlitchBlock");
            Assert.AreEqual("Block Glitch", block.Label);
            Assert.AreEqual("Glitch", block.Group);
            var strength = OverlayCatalog.FindField(block, "strength");
            Assert.AreEqual("0.1", strength.ArabicDefault);
            Assert.AreEqual(-1f, strength.Min);
            Assert.AreEqual(1f, strength.Max);
            var jump = OverlayCatalog.FindField(OverlayCatalog.Find("nvGlitchJump"), "direction");
            Assert.AreEqual(2, jump.Options.Length, "Node's two choices");
            Assert.IsNull(OverlayCatalog.FindField(OverlayCatalog.Find("nvShiftChannels"), "a_source"), "alpha: video has none");
            foreach (var def in NodeEffects.All) Assert.AreEqual(EffectSection.Video, def.Section);
        }
    }
}
