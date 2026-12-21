using System.Collections.Generic;
using AyahStudio.Editor;
using AyahStudio.Projects;
using NUnit.Framework;
using UnityEngine;

namespace AyahStudio.Tests
{
    public class TransitionTests
    {
        private static readonly List<double> Starts = new List<double> { 0, 1, 2 };

        private static TransitionSpec Spec(string @in, string @out = CaptionTransitions.None) =>
            new TransitionSpec { In = @in, Out = @out, InSeconds = 0.4, OutSeconds = 0.4, Arabic = true, Translation = true };

        private static CaptionMotion At(TransitionSpec s, double t, double length = 4)
        {
            var m = new CaptionMotion();
            m.Evaluate(s, default, t, length, Starts);
            return m;
        }

        [Test]
        public void EveryEffect_StartsInvisible_AndLandsExactlyInPlace_BothWays()
        {
            foreach (string effect in CaptionTransitions.Effects)
                foreach (bool leaving in new[] { false, true })
                {
                    Assert.IsTrue(CaptionMotion.Pose(effect, 1, leaving).AtRest, effect);
                    if (effect == CaptionTransitions.None) continue;
                    Assert.AreEqual(0f, CaptionMotion.Pose(effect, 0, leaving).Alpha, effect);
                    Assert.IsFalse(CaptionMotion.Pose(effect, 0.12, leaving).AtRest && effect != "Appear", effect + " does something");
                    for (int k = 1; k < 50; k++)
                    {
                        var p = CaptionMotion.Pose(effect, k / 50.0, leaving);
                        Assert.IsTrue(p.Alpha >= 0f && p.Alpha <= 1f && p.ScaleX >= 0f && p.ScaleY >= 0f, effect + " at " + k);
                    }
                    var near = CaptionMotion.Pose(effect, 0.999, leaving);
                    Assert.IsTrue(near.Alpha > 0.7f && Mathf.Abs(near.X) < 0.05f && Mathf.Abs(near.Y) < 0.05f
                        && Mathf.Abs(near.ScaleX - 1f) < 0.05f && Mathf.Abs(near.Angle) < 2f, effect + " jumps at the end");
                }
        }

        [Test]
        public void Together_MovesTheBlock_AndLeavesTheWordsAlone()
        {
            var m = At(Spec("Slide up", "Slide up"), 0.1);
            Assert.Greater(m.Block.Y, 0f, "comes from below");
            Assert.AreEqual(0, m.Words.Count);
            Assert.IsTrue(At(Spec("Slide up", "Slide up"), 2).AtRest);
            Assert.Less(At(Spec("Slide up", "Slide up"), 3.9).Block.Y, 0f, "leaves at the top");
            Assert.AreEqual(0f, At(Spec("Slide up", "Slide up"), 4).Block.Alpha);
        }

        [Test]
        public void ShortCaption_SharesItsTimeBetweenInAndOut()
        {
            var s = Spec("Fade", "Fade");
            Assert.AreEqual(1f, At(s, 0.2, 0.4).Block.Alpha, 1e-3, "fully there once, in the middle");
            Assert.Less(At(s, 0.05, 0.4).Block.Alpha, 1f);
            Assert.Less(At(s, 0.35, 0.4).Block.Alpha, 1f);
        }

        [Test]
        public void StoredLikeAnOverlay_AllOrThisOne_AndNeverDrawnAsOne()
        {
            var doc = new ProjectDocument();
            var a = new ManualCaption { id = "a" };
            var b = new ManualCaption { id = "b" };
            doc.manualCaptions.Add(a);
            doc.manualCaptions.Add(b);
            Assert.IsFalse(CaptionTransitions.Resolve(doc, a).Any);
            Assert.IsTrue(OverlayRules.Write(doc, CaptionTransitions.Type, CaptionTransitions.In, "Pop"));
            Assert.IsTrue(OverlayRules.Write(doc, CaptionTransitions.Type, CaptionTransitions.In, "Spin", b));
            Assert.IsFalse(OverlayRules.Write(doc, CaptionTransitions.Type, CaptionTransitions.In, "Explode"));
            Assert.AreEqual("Pop", CaptionTransitions.Resolve(doc, a).In);
            Assert.AreEqual("Spin", CaptionTransitions.Resolve(doc, b).In);
            Assert.IsFalse(OverlayRules.AnyOn(doc), "no picture overlay runs");
            Assert.IsFalse(OverlayRules.Resolve(doc, OverlayCatalog.TextGlow, a).Enabled);
            var copy = JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc));
            Assert.AreEqual("Spin", CaptionTransitions.Resolve(copy, copy.manualCaptions[1]).In);
            OverlayRules.Write(doc, CaptionTransitions.Type, CaptionTransitions.In, "Fade");
            Assert.AreEqual("Fade", CaptionTransitions.Resolve(doc, b).In, "All captions clears a caption's own");
        }
    }
}
