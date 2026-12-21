using NUnit.Framework;
using AyahStudio.Editor;

namespace AyahStudio.Tests.EditMode
{
    /// <summary>
    /// The fixed-centre-playhead mapping. The scroll offset IS the time (offset = time x pps), the
    /// content is padded by half a viewport on both sides, and these cases guard that mapping and
    /// the padding: it must be exact, independent of the viewport width, always clamped to the
    /// project, and able to put both 0:00 and the end under the playhead.
    /// </summary>
    public class TimelineViewportTests
    {
        private const float Pps = 16f;
        private const float Viewport = 320f;

        // ---- offset <-> time ---------------------------------------------------------------

        [Test]
        public void OffsetForTime_IsTimeTimesScale()
        {
            Assert.AreEqual(0f, TimelineViewport.OffsetForTime(0, Pps, 60), 1e-4);
            Assert.AreEqual(160f, TimelineViewport.OffsetForTime(10, Pps, 60), 1e-3);
            Assert.AreEqual(960f, TimelineViewport.OffsetForTime(60, Pps, 60), 1e-3);
        }

        [Test]
        public void TimeForOffset_IsTheExactInverse()
        {
            foreach (double t in new[] { 0d, 0.5d, 3.25d, 19.99d, 20.01d, 33d, 60d })
            {
                float offset = TimelineViewport.OffsetForTime(t, Pps, 60);
                Assert.AreEqual(t, TimelineViewport.TimeForOffset(offset, Pps, 60), 1e-3, $"time {t}");
            }
        }

        /// <summary>The whole point of the fixed playhead: there is no screen-edge limit.</summary>
        [Test]
        public void TimeForOffset_ReachesPastTheFirstScreenOfTheProject()
        {
            Assert.AreEqual(25d, TimelineViewport.TimeForOffset(400f, Pps, 120), 1e-6,
                "25 s is past the 20 s a 320 px viewport shows, yet a plain scroll reaches it");
            Assert.AreEqual(120d, TimelineViewport.TimeForOffset(Pps * 120f, Pps, 120), 1e-6);
        }

        [Test]
        public void TimeAndOffset_ClampToTheProject()
        {
            Assert.AreEqual(0d, TimelineViewport.TimeForOffset(-500f, Pps, 60), 1e-9);
            Assert.AreEqual(60d, TimelineViewport.TimeForOffset(99999f, Pps, 60), 1e-9);
            Assert.AreEqual(0f, TimelineViewport.OffsetForTime(-5, Pps, 60), 1e-9);
            Assert.AreEqual(960f, TimelineViewport.OffsetForTime(500, Pps, 60), 1e-3);
            Assert.AreEqual(0d, TimelineViewport.TimeForOffset(100f, Pps, 0), 1e-9, "no media: always 0");
            Assert.AreEqual(0f, TimelineViewport.OffsetForTime(5, Pps, 0), 1e-9, "no media: always 0");
        }

        [Test]
        public void Garbage_NeverProducesGarbage()
        {
            Assert.AreEqual(0f, TimelineViewport.OffsetForTime(double.NaN, Pps, 60), 1e-9);
            Assert.AreEqual(0f, TimelineViewport.OffsetForTime(5, 0f, 60), 1e-9);
            Assert.AreEqual(0d, TimelineViewport.TimeForOffset(float.NaN, Pps, 60));
            Assert.AreEqual(0d, TimelineViewport.TimeForOffset(100f, float.NaN, 60));
            Assert.AreEqual(0f, TimelineViewport.ContentX(double.NaN, Pps), 1e-9);
        }

        /// <summary>
        /// An item inside a lane is at t x pps and the scroll offset that centres it is also
        /// t x pps: the padding cancels, so a resize or rotation can never move the time.
        /// </summary>
        [Test]
        public void ItemPosition_And_CentringOffset_AreTheSameNumber()
        {
            foreach (double t in new[] { 0d, 7.5d, 30d, 59d })
                Assert.AreEqual(TimelineViewport.ContentX(t, Pps),
                    TimelineViewport.OffsetForTime(t, Pps, 60), 1e-3, $"time {t}");
        }

        [Test]
        public void ContentX_ClampsNegativeTimesToTheStart()
        {
            Assert.AreEqual(0f, TimelineViewport.ContentX(-3, Pps), 1e-9);
            Assert.AreEqual(160f, TimelineViewport.ContentX(10, Pps), 1e-3);
        }

        // ---- Padding + content width -------------------------------------------------------

        [Test]
        public void Padding_IsHalfTheViewport()
        {
            Assert.AreEqual(160f, TimelineViewport.PaddingFor(Viewport), 1e-4);
            Assert.AreEqual(0f, TimelineViewport.PaddingFor(0f), 1e-9);
            Assert.AreEqual(0f, TimelineViewport.PaddingFor(float.NaN), 1e-9);
            Assert.AreEqual(0f, TimelineViewport.PaddingFor(-20f), 1e-9);
        }

        [Test]
        public void ContentWidth_IsTheProjectPlusAFullViewport()
        {
            // 60 s at 16 px/s = 960 px, plus half a viewport on EACH side.
            Assert.AreEqual(960f + Viewport, TimelineViewport.ContentWidth(60, Pps, Viewport), 1e-3);
        }

        [Test]
        public void ContentWidth_GrowsWithZoom()
        {
            Assert.AreEqual(60f * Pps * 4f + Viewport,
                TimelineViewport.ContentWidth(60, Pps * 4f, Viewport), 1e-3);
        }

        [Test]
        public void ContentWidth_OfAnEmptyProject_IsJustTheViewport()
        {
            Assert.AreEqual(Viewport, TimelineViewport.ContentWidth(0, Pps, Viewport), 1e-3);
            Assert.AreEqual(Viewport, TimelineViewport.ContentWidth(double.NaN, Pps, Viewport), 1e-3);
            Assert.AreEqual(0f, TimelineViewport.ContentWidth(60, 0f, Viewport), 1e-9);
        }

        /// <summary>
        /// 0:00 and the END must each be reachable under the playhead: the scroll range is exactly
        /// [0, duration x pps], so the last reachable offset is the end of the project.
        /// </summary>
        [Test]
        public void ScrollRange_RunsFromTheStartToTheEndOfTheProject()
        {
            float width = TimelineViewport.ContentWidth(60, Pps, Viewport);
            Assert.AreEqual(TimelineViewport.MinimumOffset, 0f, 1e-9);
            Assert.AreEqual(TimelineViewport.OffsetForTime(60, Pps, 60),
                TimelineViewport.MaxOffset(width, Viewport), 1e-3);
        }

        [Test]
        public void ScrollRange_DoesNotDependOnTheViewportWidth()
        {
            foreach (float viewport in new[] { 240f, 320f, 411f, 1080f })
            {
                float width = TimelineViewport.ContentWidth(60, Pps, viewport);
                Assert.AreEqual(960f, TimelineViewport.MaxOffset(width, viewport), 1e-2, $"viewport {viewport}");
            }
        }

        [Test]
        public void MaxOffset_IsNeverNegative()
        {
            Assert.AreEqual(0f, TimelineViewport.MaxOffset(20f, Viewport), 1e-9);
            Assert.AreEqual(0f, TimelineViewport.MaxOffset(float.NaN, Viewport), 1e-9);
        }

        [Test]
        public void ClampOffset_StaysInsideTheReachableRange()
        {
            float width = TimelineViewport.ContentWidth(60, Pps, Viewport);
            Assert.AreEqual(0f, TimelineViewport.ClampOffset(-900f, width, Viewport), 1e-3);
            Assert.AreEqual(960f, TimelineViewport.ClampOffset(1e9f, width, Viewport), 1e-3);
            Assert.AreEqual(120f, TimelineViewport.ClampOffset(120f, width, Viewport), 1e-3);
            Assert.AreEqual(0f, TimelineViewport.ClampOffset(float.NaN, width, Viewport), 1e-9);
        }

        // ---- Pinch zoom ----------------------------------------------------------------

        /// <summary>
        /// Zoom keeps the moment under the CENTRE playhead: the offset is simply time x the new scale,
        /// and reading it back gives the same time.
        /// </summary>
        [Test]
        public void Pinch_KeepsTheMomentUnderThePlayhead()
        {
            double time = 12.5;
            float newPps = TimelineViewport.ZoomedPixelsPerSecond(Pps, 2f);
            Assert.AreEqual(32f, newPps, 1e-4);
            float offsetAfter = TimelineViewport.OffsetForTime(time, newPps, 600);
            Assert.AreEqual(time, TimelineViewport.TimeForOffset(offsetAfter, newPps, 600), 1e-3,
                "the same moment must stay under the centre playhead");
        }

        [Test]
        public void Pinch_IsClampedToTheZoomLimits()
        {
            Assert.AreEqual(PlaybackState.MaxPixelsPerSecond, TimelineViewport.ZoomedPixelsPerSecond(200f, 10f), 1e-3);
            Assert.AreEqual(PlaybackState.MinPixelsPerSecond, TimelineViewport.ZoomedPixelsPerSecond(10f, 0.1f), 1e-3);
            Assert.AreEqual(PlaybackState.DefaultPixelsPerSecond, TimelineViewport.ZoomedPixelsPerSecond(0f, 2f), 1e-3);
            Assert.AreEqual(24f, TimelineViewport.ZoomedPixelsPerSecond(24f, float.NaN), 1e-3);
        }

        [Test]
        public void TouchDistance_IsEuclideanAndSafe()
        {
            Assert.AreEqual(5f, TimelineViewport.TouchDistance(3f, 4f), 1e-4);
            Assert.AreEqual(0f, TimelineViewport.TouchDistance(float.NaN, 4f), 1e-6);
        }

        [Test]
        public void LimitsAreTheAgreedOnes()
        {
            Assert.AreEqual(8f, PlaybackState.MinPixelsPerSecond);
            Assert.AreEqual(240f, PlaybackState.MaxPixelsPerSecond);
        }
    }
}
