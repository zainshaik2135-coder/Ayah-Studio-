using NUnit.Framework;
using AyahStudio.Core;
using AyahStudio.Editor;
using UnityEngine;

namespace AyahStudio.Tests.EditMode
{
    public class EditorSplitLayoutTests
    {
        [TestCase(float.MinValue, 0.2f)]
        [TestCase(0f, 0.2f)]
        [TestCase(0.2f, 0.2f)]
        [TestCase(0.5f, 0.5f)]
        [TestCase(0.8f, 0.8f)]
        [TestCase(1f, 0.8f)]
        [TestCase(float.MaxValue, 0.8f)]
        public void ClampFraction_RespectsTwentyToEightyPercent(float fraction, float expected)
        {
            Assert.AreEqual(expected, EditorSplitLayout.ClampFraction(fraction, 1000f), 0.0001f);
        }

        [TestCase(-1f, 300f, 0.4f)]
        [TestCase(2f, 300f, 0.6f)]
        [TestCase(-1f, 400f, 0.3f)]
        [TestCase(2f, 400f, 0.7f)]
        [TestCase(-1f, 600f, 0.2f)]
        [TestCase(2f, 600f, 0.8f)]
        public void ClampFraction_RespectsBothMinimumPaneHeights(float fraction, float availableHeight, float expected)
        {
            float result = EditorSplitLayout.ClampFraction(fraction, availableHeight);

            Assert.AreEqual(expected, result, 0.0001f);
            Assert.GreaterOrEqual(result * availableHeight, 120f - 0.0001f);
            Assert.GreaterOrEqual((1f - result) * availableHeight, 120f - 0.0001f);
        }

        [TestCase(-1f)]
        [TestCase(0f)]
        [TestCase(1f)]
        [TestCase(120f)]
        [TestCase(239f)]
        [TestCase(240f)]
        public void ClampFraction_UnavailableOrTinyHeightUsesEqualHalves(float availableHeight)
        {
            Assert.AreEqual(0.5f, EditorSplitLayout.ClampFraction(-1f, availableHeight));
            Assert.AreEqual(0.5f, EditorSplitLayout.ClampFraction(2f, availableHeight));
        }

        [TestCase(500f, -100f, 0.6f)]
        [TestCase(500f, 100f, 0.4f)]
        [TestCase(500f, 0f, 0.5f)]
        [TestCase(300f, -100f, 0.4f)]
        [TestCase(700f, 100f, 0.6f)]
        public void DragFraction_UpIncreasesAndDownDecreasesSection(float startSectionHeight, float deltaY, float expected)
        {
            Assert.AreEqual(expected, EditorSplitLayout.DragFraction(startSectionHeight, deltaY, 1000f), 0.0001f);
        }

        [TestCase(float.MinValue, 1000f, 0.8f)]
        [TestCase(float.MaxValue, 1000f, 0.2f)]
        [TestCase(float.MinValue, 300f, 0.6f)]
        [TestCase(float.MaxValue, 300f, 0.4f)]
        public void DragFraction_ExtremeDragsRespectCurrentBounds(float deltaY, float availableHeight, float expected)
        {
            Assert.AreEqual(expected, EditorSplitLayout.DragFraction(availableHeight * 0.5f, deltaY, availableHeight), 0.0001f);
        }

        [TestCase(-1f)]
        [TestCase(0f)]
        [TestCase(1f)]
        [TestCase(120f)]
        [TestCase(239f)]
        [TestCase(240f)]
        public void DragFraction_UnavailableOrTinyHeightUsesEqualHalves(float availableHeight)
        {
            Assert.AreEqual(0.5f, EditorSplitLayout.DragFraction(500f, -10000f, availableHeight));
            Assert.AreEqual(0.5f, EditorSplitLayout.DragFraction(500f, 10000f, availableHeight));
        }

        [TestCase(0.2f, 0.4f)]
        [TestCase(0.8f, 0.6f)]
        public void ClampFraction_GeometryResizeReevaluatesBounds(float initial, float expectedAfterShrink)
        {
            float fraction = EditorSplitLayout.ClampFraction(initial, 1000f);
            Assert.AreEqual(initial, fraction, 0.0001f);

            fraction = EditorSplitLayout.ClampFraction(fraction, 300f);
            Assert.AreEqual(expectedAfterShrink, fraction, 0.0001f);

            fraction = EditorSplitLayout.ClampFraction(fraction, 1000f);
            Assert.AreEqual(expectedAfterShrink, fraction, 0.0001f);

            fraction = EditorSplitLayout.ClampFraction(fraction, 200f);
            Assert.AreEqual(0.5f, fraction);
            Assert.AreEqual(0.5f, EditorSplitLayout.ClampFraction(fraction, 1000f));
        }

        [TestCase(AspectRatio.Landscape16x9, 320f, 1000f, 320f, 180f)]
        [TestCase(AspectRatio.Landscape16x9, 1000f, 320f, 320f * 16f / 9f, 320f)]
        [TestCase(AspectRatio.Square1x1, 320f, 1000f, 320f, 320f)]
        [TestCase(AspectRatio.Square1x1, 1000f, 320f, 320f, 320f)]
        [TestCase(AspectRatio.Portrait4x5, 320f, 1000f, 320f, 400f)]
        [TestCase(AspectRatio.Portrait4x5, 1000f, 320f, 256f, 320f)]
        [TestCase(AspectRatio.Portrait9x16, 320f, 1000f, 320f, 320f * 16f / 9f)]
        [TestCase(AspectRatio.Portrait9x16, 1000f, 320f, 180f, 320f)]
        public void FitPreview_AllRatiosUseLargestContainedSize(AspectRatio ratio, float availableWidth, float availableHeight, float expectedWidth, float expectedHeight)
        {
            Vector2 size = EditorSplitLayout.FitPreview(availableWidth, availableHeight, ratio.WidthOverHeight());

            Assert.AreEqual(expectedWidth, size.x, 0.0001f);
            Assert.AreEqual(expectedHeight, size.y, 0.0001f);
            Assert.AreEqual(ratio.WidthOverHeight(), size.x / size.y, 0.0001f);
            Assert.LessOrEqual(size.x, availableWidth);
            Assert.LessOrEqual(size.y, availableHeight);
        }

        [Test]
        public void FitPreview_MatchingRatioFillsAvailableSpace()
        {
            Vector2 size = EditorSplitLayout.FitPreview(1600f, 900f, AspectRatio.Landscape16x9.WidthOverHeight());

            Assert.AreEqual(1600f, size.x, 0.0001f);
            Assert.AreEqual(900f, size.y, 0.0001f);
        }

        [Test]
        public void TimelineHeight_DragUpEnlargesTimeline_DownShrinksIt()
        {
            Assert.Greater(EditorSplitLayout.DragTimelineHeight(200f, -40f, 700f), 200f);
            Assert.Less(EditorSplitLayout.DragTimelineHeight(200f, 40f, 700f), 200f);
        }

        [Test]
        public void TimelineHeight_KeepsMinimumTimelineAndMinimumPreview()
        {
            Assert.AreEqual(EditorSplitLayout.MinTimelineHeight, EditorSplitLayout.ClampTimelineHeight(10f, 700f), 0.01f);
            Assert.AreEqual(700f - EditorSplitLayout.MinPreviewHeight,
                EditorSplitLayout.ClampTimelineHeight(2000f, 700f), 0.01f);
        }

        [Test]
        public void TimelineHeight_TinyScreenFallsBackToMinimumTimeline()
        {
            Assert.AreEqual(EditorSplitLayout.MinTimelineHeight, EditorSplitLayout.ClampTimelineHeight(300f, 200f), 0.01f);
        }

        [TestCase(0f, 400f, 1f)]
        [TestCase(-1f, 400f, 1f)]
        [TestCase(400f, 0f, 1f)]
        [TestCase(400f, -1f, 1f)]
        [TestCase(400f, 400f, 0f)]
        [TestCase(400f, 400f, -1f)]
        [TestCase(float.NaN, 400f, 1f)]
        [TestCase(400f, float.NaN, 1f)]
        [TestCase(400f, 400f, float.NaN)]
        [TestCase(float.PositiveInfinity, 400f, 1f)]
        [TestCase(400f, float.PositiveInfinity, 1f)]
        [TestCase(400f, 400f, float.PositiveInfinity)]
        [TestCase(float.NegativeInfinity, 400f, 1f)]
        [TestCase(400f, float.NegativeInfinity, 1f)]
        [TestCase(400f, 400f, float.NegativeInfinity)]
        public void FitPreview_InvalidDimensionsReturnZero(float availableWidth, float availableHeight, float widthOverHeight)
        {
            Assert.AreEqual(Vector2.zero, EditorSplitLayout.FitPreview(availableWidth, availableHeight, widthOverHeight));
        }

        [Test]
        public void Captions_EditorFixed_TimelineAtMostHalf_PreviewCanTakeAll()
        {
            float available = 700f;
            var s = EditorSplitLayout.Captions(available, 0.42f);
            Assert.AreEqual(EditorSplitLayout.CaptionEditorHeight, s.Editor);
            Assert.AreEqual(available, s.Preview + s.Timeline + s.Editor, 0.01f);
            var max = EditorSplitLayout.Captions(available, 0.9f);
            Assert.AreEqual(max.Preview, max.Timeline, 0.01f, "timeline capped at 50%");
            Assert.AreEqual(s.Editor, max.Editor, "the editor never changes size with the split");
            var hidden = EditorSplitLayout.Captions(available, 0f);
            Assert.AreEqual(0f, hidden.Timeline);
            Assert.AreEqual(available - hidden.Editor, hidden.Preview, 0.01f, "preview 100%");
            Assert.AreEqual(EditorSplitLayout.CaptionTimelineMinVisible, EditorSplitLayout.Captions(available, 0.2f).Timeline,
                "56 px is too short for the track: lifted to the minimum");
            Assert.AreEqual(0f, EditorSplitLayout.Captions(available, 0.1f).Timeline, "28 px: hidden");
        }

        [Test]
        public void Captions_ShortScreen_EditorShrinks_PreviewKeepsItsMinimum()
        {
            var s = EditorSplitLayout.Captions(500f, EditorSplitLayout.DefaultCaptionTimelineFraction);
            Assert.AreEqual(500f - EditorSplitLayout.CaptionMinPreview - EditorSplitLayout.CaptionTimelineMinVisible, s.Editor, 0.01f);
            Assert.AreEqual(EditorSplitLayout.CaptionTimelineMinVisible, s.Timeline, 0.01f, "the timeline still opens visible");
            Assert.GreaterOrEqual(s.Preview, EditorSplitLayout.CaptionMinPreview - 0.01f);
        }

        [Test]
        public void Captions_Drag_UpGrowsTimeline_DownHidesIt()
        {
            float available = 700f, upper = available - EditorSplitLayout.CaptionEditorHeight;
            Assert.AreEqual(0.5f, EditorSplitLayout.DragCaptionTimelineFraction(100f, -500f, available));
            Assert.AreEqual(0f, EditorSplitLayout.DragCaptionTimelineFraction(100f, 500f, available));
            Assert.AreEqual(130f / upper, EditorSplitLayout.DragCaptionTimelineFraction(100f, -30f, available), 1e-4f);
        }

        [Test]
        public void CaptionStrip_Clamps_ClosesWhenDraggedShut_AndLeavesThePanelRoom()
        {
            Assert.AreEqual(60f, EditorSplitLayout.ClampCaptionStrip(60f, 500f));
            Assert.AreEqual(0f, EditorSplitLayout.ClampCaptionStrip(10f, 500f), "closed");
            Assert.AreEqual(EditorSplitLayout.StripMin, EditorSplitLayout.ClampCaptionStrip(30f, 500f));
            Assert.AreEqual(EditorSplitLayout.StripMax, EditorSplitLayout.ClampCaptionStrip(900f, 600f));
            Assert.AreEqual(80f, EditorSplitLayout.ClampCaptionStrip(900f, 400f), "the settings keep their room");
            Assert.AreEqual(EditorSplitLayout.StripMin, EditorSplitLayout.ClampCaptionStrip(60f, 200f), "short screen");
        }
    }
}
