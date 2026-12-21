using NUnit.Framework;
using AyahStudio.Core;

namespace AyahStudio.Tests.EditMode
{
    public class AspectRatioTests
    {
        [Test]
        public void Ratios_HaveCorrectWidthOverHeight()
        {
            Assert.AreEqual(16f / 9f, AspectRatio.Landscape16x9.WidthOverHeight(), 0.0001f);
            Assert.AreEqual(1f, AspectRatio.Square1x1.WidthOverHeight(), 0.0001f);
            Assert.AreEqual(4f / 5f, AspectRatio.Portrait4x5.WidthOverHeight(), 0.0001f);
            Assert.AreEqual(9f / 16f, AspectRatio.Portrait9x16.WidthOverHeight(), 0.0001f);
        }

        // --- auto-detected canvas -------------------------------------------------

        [Test]
        public void Detect_RealVideoSizes_MapToExpectedCanvas()
        {
            Assert.AreEqual(AspectRatio.Landscape16x9, AspectRatioExtensions.Detect(1920, 1080));
            Assert.AreEqual(AspectRatio.Landscape16x9, AspectRatioExtensions.Detect(1280, 720));
            Assert.AreEqual(AspectRatio.Portrait9x16, AspectRatioExtensions.Detect(1080, 1920));
            Assert.AreEqual(AspectRatio.Portrait9x16, AspectRatioExtensions.Detect(720, 1280));
            Assert.AreEqual(AspectRatio.Square1x1, AspectRatioExtensions.Detect(1080, 1080));
            Assert.AreEqual(AspectRatio.Portrait4x5, AspectRatioExtensions.Detect(1080, 1350));
        }

        [Test]
        public void Detect_NearMatches_SnapToNearestSupported()
        {
            // Slightly off 16:9 (common camera crops) must still be landscape.
            Assert.AreEqual(AspectRatio.Landscape16x9, AspectRatioExtensions.Detect(1918, 1080));
            // 2:3 social portrait (0.667) sits between 4:5 (0.800) and 9:16 (0.563) and is
            // closest to 9:16 in log space - that is the intended, symmetric behaviour.
            Assert.AreEqual(AspectRatio.Portrait9x16, AspectRatioExtensions.Detect(1080, 1620));
            // A tall phone video that is not exactly 9:16.
            Assert.AreEqual(AspectRatio.Portrait9x16, AspectRatioExtensions.Detect(1080, 2340));
        }

        [Test]
        public void Detect_UnusableSize_ReturnsNull()
        {
            Assert.IsNull(AspectRatioExtensions.Detect(0, 0));
            Assert.IsNull(AspectRatioExtensions.Detect(1, 1));
            Assert.IsNull(AspectRatioExtensions.Detect(-20, 100));
            Assert.IsNull(AspectRatioExtensions.Detect(100, 0));
        }

        [Test]
        public void Detect_IsSymmetric_AroundSquare()
        {
            // Log-space comparison keeps tall and wide clips on their own sides of the
            // canvas: a mild portrait must never be pulled into a wide bucket.
            Assert.AreEqual(AspectRatio.Portrait4x5, AspectRatioExtensions.Detect(800, 1000));
            // 1000x800 (1.25) is nearer square (1.0) than 16:9 (1.78) in log space.
            Assert.AreEqual(AspectRatio.Square1x1, AspectRatioExtensions.Detect(1000, 800));
            // A genuinely wide clip still lands landscape.
            Assert.AreEqual(AspectRatio.Landscape16x9, AspectRatioExtensions.Detect(1600, 900));
        }

        [Test]
        public void Mismatches_TrueOnlyWhenClipDoesNotFitCanvas()
        {
            Assert.IsFalse(AspectRatio.Landscape16x9.Mismatches(1920, 1080));
            Assert.IsTrue(AspectRatio.Landscape16x9.Mismatches(1080, 1920));
            Assert.IsFalse(AspectRatio.Portrait9x16.Mismatches(1080, 1920));
            Assert.IsTrue(AspectRatio.Portrait9x16.Mismatches(1920, 1080));
            // Unknown size is never reported as a mismatch (nothing to warn about).
            Assert.IsFalse(AspectRatio.Landscape16x9.Mismatches(0, 0));
        }

        [Test]
        public void ExportDimensions_Landscape_UsesLongEdgeWidth()
        {
            AspectRatio.Landscape16x9.ExportDimensions(1920, out int w, out int h);
            Assert.AreEqual(1920, w);
            Assert.AreEqual(1080, h);
        }

        [Test]
        public void ExportDimensions_Portrait_UsesLongEdgeHeight()
        {
            AspectRatio.Portrait9x16.ExportDimensions(1920, out int w, out int h);
            Assert.AreEqual(1920, h);
            Assert.AreEqual(1080, w);
        }

        [Test]
        public void ExportDimensions_AreAlwaysEven()
        {
            foreach (AspectRatio ratio in System.Enum.GetValues(typeof(AspectRatio)))
            {
                ratio.ExportDimensions(1920, out int w, out int h);
                Assert.AreEqual(0, w % 2, $"{ratio} width odd");
                Assert.AreEqual(0, h % 2, $"{ratio} height odd");
            }
        }

        [TestCase(AspectRatio.Landscape16x9, 1080, 1920, 1080)]
        [TestCase(AspectRatio.Portrait9x16, 1080, 1080, 1920)]
        [TestCase(AspectRatio.Square1x1, 1080, 1080, 1080)]
        [TestCase(AspectRatio.Portrait4x5, 1080, 1080, 1350)]
        [TestCase(AspectRatio.Landscape16x9, 720, 1280, 720)]
        public void VideoDimensions_ShortEdgeIsTheNamedResolution(AspectRatio ratio, int edge, int w, int h)
        {
            ratio.VideoDimensions(edge, out int width, out int height);
            Assert.AreEqual(w, width);
            Assert.AreEqual(h, height);
            Assert.AreEqual(0, width % 8);
            Assert.AreEqual(0, height % 2);
        }
    }
}
