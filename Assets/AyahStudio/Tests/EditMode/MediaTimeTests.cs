using System;
using NUnit.Framework;
using AyahStudio.Media.Playback;

namespace AyahStudio.Tests.EditMode
{
    public class MediaTimeTests
    {
        [Test]
        public void MicrosecondRoundTripIsExactForDecodedTimes()
        {
            Assert.AreEqual(1_500_000L, MediaTime.ToMicroseconds(1.5));
            Assert.AreEqual(33_333L, MediaTime.ToMicroseconds(0.033333));
            Assert.AreEqual(1.5, MediaTime.ToSeconds(1_500_000L), 0.0000001);
            Assert.AreEqual(0L, MediaTime.ToMicroseconds(-2.0), "negative times clamp to zero");
            Assert.AreEqual(0.0, MediaTime.ToSeconds(-1L), "unknown positions read as zero");
            Assert.AreEqual(0.0, MediaTime.ToSeconds(0L));
        }

        [Test]
        public void PlaneLayoutMatches420Subsampling()
        {
            Assert.AreEqual(1920 * 1080, MediaTime.YPlaneBytes(1920, 1080));
            Assert.AreEqual(1920 * 1080 / 2, MediaTime.UvPlaneBytes(1920, 1080),
                "interleaved UV pairs are two bytes per 2x2 block");
            Assert.AreEqual(0, MediaTime.YPlaneBytes(0, 1080));
            Assert.AreEqual(0, MediaTime.UvPlaneBytes(1, 1), "chroma needs an even frame");
        }

        [Test]
        public void ColorMatrixSelectionFollowsStandardThenSizeHeuristic()
        {
            Assert.IsTrue(MediaTime.UseBt709(1, 640, 360), "BT.709 metadata wins over size");
            Assert.IsFalse(MediaTime.UseBt709(2, 1920, 1080), "BT.601 metadata wins over size");
            Assert.IsFalse(MediaTime.UseBt709(3, 1920, 1080));
            Assert.IsTrue(MediaTime.UseBt709(0, 1280, 720), "unspecified: HD sizes assume 709");
            Assert.IsFalse(MediaTime.UseBt709(0, 640, 480));
            Assert.IsTrue(MediaTime.UseBt709(0, 320, 576), "heuristic boundary is height 576");
            Assert.IsFalse(MediaTime.UseBt709(0, 320, 574));
        }

        [Test]
        public void RangeConstantsFollowAndroidColorRangeCodes()
        {
            Assert.IsTrue(MediaTime.IsFullRange(1));
            Assert.IsFalse(MediaTime.IsFullRange(2));
            Assert.IsFalse(MediaTime.IsFullRange(0), "unspecified defaults to limited");

            MediaTime.YuvConstants(1, out float yOff, out float yScale, out float cScale);
            Assert.AreEqual(0f, yOff);
            Assert.AreEqual(1f, yScale);
            Assert.AreEqual(1f, cScale);

            MediaTime.YuvConstants(2, out yOff, out yScale, out cScale);
            Assert.AreEqual(16f, yOff);
            Assert.AreEqual(255f / 219f, yScale, 0.0001f);
            Assert.AreEqual(255f / 224f, cScale, 0.0001f);
        }
    }
}
