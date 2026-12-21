using NUnit.Framework;
using AyahStudio.Editor;

namespace AyahStudio.Tests.EditMode
{
    public class TimelineFlingTests
    {
        /// <summary>A finger moving at <paramref name="speed"/> px/s, sampled at 60 Hz, lifting at t = 0.2 s.</summary>
        private static TimelineFling Swipe(float speed, float stopBeforeLift = 0f)
        {
            var fling = new TimelineFling();
            float x = 0f;
            for (int i = 0; i <= 12; i++)
            {
                float t = i / 60f;
                if (t <= 0.2f - stopBeforeLift) x = speed * t;
                fling.AddSample(t, x);
            }
            return fling;
        }

        [Test]
        public void FastLift_Glides_InTheFingerDirection()
        {
            var fling = Swipe(2000f);
            Assert.IsTrue(fling.TryStart(0.2f));
            Assert.AreEqual(2000f, fling.Velocity, 60f);
            Assert.Greater(fling.Step(1f / 60f), 0f);

            var back = Swipe(-2000f);
            Assert.IsTrue(back.TryStart(0.2f));
            Assert.Less(back.Step(1f / 60f), 0f);
        }

        [Test]
        public void SlowLift_OrFingerThatStopped_DoesNotGlide()
        {
            Assert.IsFalse(Swipe(100f).TryStart(0.2f), "under MinStartSpeed");
            Assert.IsFalse(Swipe(3000f, stopBeforeLift: 0.15f).TryStart(0.2f), "the finger held still before lifting");
            Assert.IsFalse(new TimelineFling().TryStart(1f), "no samples");
        }

        [Test]
        public void Glide_EndsWithinTwoSeconds_AndTravelsVOverDecay()
        {
            var fling = Swipe(2000f);
            Assert.IsTrue(fling.TryStart(0.2f));
            float v0 = fling.Velocity, travelled = 0f, time = 0f;
            while (fling.Active && time < 10f)
            {
                travelled += fling.Step(1f / 60f);
                time += 1f / 60f;
            }
            Assert.IsFalse(fling.Active);
            Assert.Less(time, 2f, "a flick must settle like CapCut (~1.5 s), not glide for ages");
            Assert.AreEqual(v0 / TimelineFling.Decay, travelled, v0 / TimelineFling.Decay * 0.02f);
        }

        [Test]
        public void Glide_IsFrameRateIndependent()
        {
            float Travel(float dt)
            {
                var fling = Swipe(1500f);
                fling.TryStart(0.2f);
                float total = 0f;
                for (int i = 0; i < 2000 && fling.Active; i++) total += fling.Step(dt);
                return total;
            }
            Assert.AreEqual(Travel(1f / 30f), Travel(1f / 120f), 6f);
        }

        [Test]
        public void Hitch_NeverJumps_AndStopEndsAtOnce()
        {
            var fling = Swipe(9000f);
            Assert.IsTrue(fling.TryStart(0.2f));
            Assert.LessOrEqual(fling.Step(2f), TimelineFling.MaxSpeed * 0.05f + 1f, "a 2 s frame is clamped to 50 ms");
            fling.Stop();
            Assert.IsFalse(fling.Active);
            Assert.AreEqual(0f, fling.Step(0.016f));
        }
    }
}
