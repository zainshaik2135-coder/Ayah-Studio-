using UnityEngine;

namespace AyahStudio.Editor
{
    public static class EditorSplitLayout
    {
        public static float ClampFraction(float fraction, float availableHeight)
        {
            if (availableHeight <= 0f) return 0.5f;

            float minimum = Mathf.Max(0.2f, 120f / availableHeight);
            float maximum = Mathf.Min(0.8f, 1f - 120f / availableHeight);
            if (minimum > maximum) return 0.5f;

            return Mathf.Clamp(fraction, minimum, maximum);
        }

        public static float DragFraction(float startSectionHeight, float deltaY, float availableHeight)
        {
            if (availableHeight <= 0f) return 0.5f;
            return ClampFraction((startSectionHeight - deltaY) / availableHeight, availableHeight);
        }

        /// <summary>Smallest timeline that still shows the ruler row and the media track.</summary>
        public const float MinTimelineHeight = 190f;
        /// <summary>Smallest preview that stays usable when the timeline is enlarged.</summary>
        public const float MinPreviewHeight = 160f;

        /// <summary>Timeline height clamped between its own minimum and what the preview leaves room for.</summary>
        public static float ClampTimelineHeight(float height, float availableHeight)
        {
            float maximum = availableHeight - MinPreviewHeight;
            if (maximum < MinTimelineHeight) return MinTimelineHeight;
            return Mathf.Clamp(height, MinTimelineHeight, maximum);
        }

        /// <summary>Dragging the divider UP (negative delta) enlarges the timeline, as it enlarges a section.</summary>
        public static float DragTimelineHeight(float startTimelineHeight, float deltaY, float availableHeight) =>
            ClampTimelineHeight(startTimelineHeight - deltaY, availableHeight);

        // ---- Captions screen: [preview | caption timeline] resize together above a FIXED caption editor.
        /// <summary>Caption editor (transport, words, controls): fixed height, shrinks only on a short screen.</summary>
        public const float CaptionEditorHeight = 420f;
        /// <summary>Preview kept above the editor on a short screen.</summary>
        public const float CaptionMinPreview = 96f;
        /// <summary>The caption timeline takes at most this share of the preview+timeline area.</summary>
        public const float CaptionTimelineMaxShare = 0.5f;
        /// <summary>Smallest caption timeline that shows its track; a drag well below it hides it (preview 100%).</summary>
        public const float CaptionTimelineMinVisible = 96f;
        public const float DefaultCaptionTimelineFraction = 0.42f;
        /// <summary>Controls box height range; the word box takes the rest of the editor.</summary>

        // ---- Style / Overlay / Transition tabs: a small caption timeline over the settings, with its own grip.
        public const float StripMin = 44f, StripMax = 120f, DefaultStrip = 60f, StripGrip = 20f;
        /// <summary>Settings panel kept under the strip (transport, tab icons, bottom bar and some settings).</summary>
        public const float StripMinPanel = 300f;

        /// <summary>Strip height for a wanted height: closed (0) when dragged well below its smallest size.</summary>
        public static float ClampCaptionStrip(float height, float sectionHeight)
        {
            if (float.IsNaN(height) || height < StripMin * 0.5f) return 0f;
            float max = Mathf.Clamp(sectionHeight - StripGrip - StripMinPanel, StripMin, StripMax);
            return Mathf.Clamp(height, StripMin, max);
        }

        public struct CaptionSplit { public float Preview, Timeline, Editor; }

        /// <summary>
        /// Heights for the captions screen. <paramref name="timelineFraction"/> is the caption timeline's share
        /// of the area above the editor, clamped to [0, 0.5]; a timeline too short to show its track is hidden.
        /// </summary>
        public static CaptionSplit Captions(float available, float timelineFraction)
        {
            var s = new CaptionSplit();
            if (available <= 0f || float.IsNaN(available)) return s;
            // A short screen squeezes the editor first, so a preview AND a usable timeline still fit.
            s.Editor = Mathf.Min(CaptionEditorHeight, Mathf.Max(0f, available - CaptionMinPreview - CaptionTimelineMinVisible));
            float upper = available - s.Editor;
            float t = Mathf.Clamp(timelineFraction, 0f, CaptionTimelineMaxShare) * upper;
            float floor = Mathf.Min(CaptionTimelineMinVisible, upper * CaptionTimelineMaxShare);
            // Too short to show the track: below half of that it hides (preview 100%), else it is lifted to it.
            s.Timeline = t < floor * 0.5f ? 0f : Mathf.Max(t, floor);
            s.Preview = upper - s.Timeline;
            return s;
        }

        /// <summary>Divider drag on the captions screen: UP grows the caption timeline (max 50%), DOWN grows the preview.</summary>
        public static float DragCaptionTimelineFraction(float startTimelineHeight, float deltaY, float available)
        {
            var s = Captions(available, 0f);
            float upper = s.Preview + s.Timeline;
            if (upper <= 0f) return 0f;
            return Mathf.Clamp((startTimelineHeight - deltaY) / upper, 0f, CaptionTimelineMaxShare);
        }

        public static Vector2 FitPreview(float availableWidth, float availableHeight, float widthOverHeight)
        {
            if (availableWidth <= 0f || availableHeight <= 0f || widthOverHeight <= 0f
                || float.IsNaN(availableWidth) || float.IsNaN(availableHeight) || float.IsNaN(widthOverHeight)
                || float.IsInfinity(availableWidth) || float.IsInfinity(availableHeight) || float.IsInfinity(widthOverHeight))
                return Vector2.zero;

            float height = Mathf.Min(availableHeight, availableWidth / widthOverHeight);
            return new Vector2(Mathf.Min(availableWidth, height * widthOverHeight), height);
        }
    }
}
