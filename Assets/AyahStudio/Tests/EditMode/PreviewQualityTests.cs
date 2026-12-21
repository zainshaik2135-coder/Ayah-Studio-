using NUnit.Framework;
using AyahStudio.Editor;

namespace AyahStudio.Tests.EditMode
{
    public class PreviewQualityTests
    {
        private double _now;
        private float Run(PreviewQuality q, float delta, float seconds, bool changed = true, int effects = 1)
        {
            float scale = 1f;
            for (float t = 0; t < seconds; t += delta) { _now += delta; scale = q.Frame(delta, _now, changed, effects); }
            return scale;
        }

        [Test]
        public void FastPhone_KeepsFullSize() => Assert.AreEqual(1f, Run(new PreviewQuality(), 0.0334f, 20f));

        [Test]
        public void SlowPhone_GoesSmallerWithinTwoSeconds_AndIsSharpAgainAtRest()
        {
            var q = new PreviewQuality();
            Assert.AreEqual(0.375f, Run(q, 0.15f, 2f));
            Assert.AreEqual(1f, Run(q, 0.033f, 0.5f, changed: false), "standing still: full size");
            Assert.IsTrue(q.Reduced);
        }

        [Test]
        public void OneLongWait_ChangesNothing()
        {
            var q = new PreviewQuality();
            Run(q, 0.0334f, 1f);
            Run(q, 2f, 2f);
            Assert.AreEqual(1f, Run(q, 0.0334f, 2f));
        }

        [Test]
        public void SizesThatFailedTwice_AreTriedAgainOnlyForOtherEffects()
        {
            var q = new PreviewQuality();
            for (int i = 0; i < 12; i++) // full size is too slow, 0.75 is fine
            {
                for (int k = 0; k < 60; k++) Run(q, q.MovingScale > 0.9f ? 0.05f : 0.0334f, 0.03f);
                Run(q, 0.033f, 0.5f, changed: false);
            }
            Run(q, 0.0334f, 0.03f);
            Assert.AreEqual(0.75f, q.MovingScale, "no stutter at every Play");
            Run(q, 0.033f, 0.5f, changed: false);
            Run(q, 0.0334f, 0.03f, effects: 2);
            Assert.AreEqual(1f, q.MovingScale, "lighter effects get their full size back");
        }
    }
}
