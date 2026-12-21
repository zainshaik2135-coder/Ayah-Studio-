using System;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Pure timeline-viewport math for the CapCut-style timeline: the PLAYHEAD IS FIXED at the
    /// centre of the viewport and the TIMELINE scrolls beneath it. UI-free so every rule is
    /// unit-tested; <see cref="EditorView"/> only reads and applies the returned numbers.
    ///
    /// The scrollable content is padded by half a viewport on BOTH sides
    /// (<see cref="PaddingFor"/>), so 0:00 and the end of the project can each be scrolled under the
    /// centre playhead. That makes the whole mapping one line:
    ///
    ///     time = scrollOffset / pixelsPerSecond        offset = time * pixelsPerSecond
    ///
    /// The padding cancels out of it, so the mapping never depends on the viewport width and a
    /// resize or rotation cannot move the time. Items inside a lane (clip noses, caption chips,
    /// ruler ticks) sit at <see cref="PaddingFor"/> + <see cref="ContentX"/>: absolutely positioned
    /// items ignore their parent's padding, so the padding is part of the position, and it is what
    /// keeps them on the same grid as the scroll offset.
    /// </summary>
    public static class TimelineViewport
    {
        /// <summary>
        /// The first reachable scroll offset. Always 0: UIElements clamps a scroll position to
        /// [0, max], and offset 0 is exactly time 0 (the padding supplies the room before it).
        /// </summary>
        public const float MinimumOffset = 0f;

        /// <summary>Half a viewport: the space before 0:00 and after the last frame.</summary>
        public static float PaddingFor(float viewportWidth) =>
            Usable(viewportWidth) && viewportWidth > 0f ? viewportWidth * 0.5f : 0f;

        /// <summary>
        /// Scrollable content width: the project itself plus half a viewport on each side. The last
        /// reachable offset is therefore exactly duration x pixels-per-second (content minus one
        /// viewport), i.e. the end of the project under the playhead.
        /// </summary>
        public static float ContentWidth(double durationSeconds, float pixelsPerSecond, float viewportWidth)
        {
            if (!Usable(durationSeconds) || durationSeconds < 0) durationSeconds = 0;
            if (!Usable(pixelsPerSecond) || pixelsPerSecond <= 0f) return 0f;
            double width = durationSeconds * pixelsPerSecond + 2d * PaddingFor(viewportWidth);
            if (width > int.MaxValue) width = int.MaxValue;
            return (float)width;
        }

        /// <summary>
        /// Distance of a moment from the start of the timeline, in pixels (the part of an item's x
        /// that depends on time): add <see cref="PaddingFor"/> to get its x in the scroll content. A
        /// clip at timelineStart 0 then begins under the playhead when the offset is 0. Garbage and
        /// negative times fall back to 0.
        /// </summary>
        public static float ContentX(double seconds, float pixelsPerSecond)
        {
            if (!Usable(seconds) || !Usable(pixelsPerSecond) || pixelsPerSecond <= 0f) return 0f;
            double x = Math.Max(0d, seconds) * pixelsPerSecond;
            return (float)Math.Min(x, int.MaxValue);
        }

        /// <summary>
        /// The scroll offset that puts <paramref name="seconds"/> under the centre playhead, clamped
        /// into [0, duration] so no caller can scroll past the project.
        /// </summary>
        public static float OffsetForTime(double seconds, float pixelsPerSecond, double durationSeconds)
        {
            if (!Usable(seconds) || !Usable(pixelsPerSecond) || pixelsPerSecond <= 0f) return MinimumOffset;
            double duration = Usable(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0d;
            double clamped = Math.Clamp(seconds, 0d, duration);
            return (float)Math.Min(clamped * pixelsPerSecond, int.MaxValue);
        }

        /// <summary>
        /// The moment under the centre playhead at a scroll offset, clamped into [0, duration]. The
        /// exact inverse of <see cref="OffsetForTime"/> inside the project.
        /// </summary>
        public static double TimeForOffset(float offset, float pixelsPerSecond, double durationSeconds)
        {
            if (!Usable(offset) || !Usable(pixelsPerSecond) || pixelsPerSecond <= 0f) return 0d;
            double duration = Usable(durationSeconds) && durationSeconds > 0 ? durationSeconds : 0d;
            return Math.Clamp(offset / (double)pixelsPerSecond, 0d, duration);
        }

        /// <summary>
        /// The last reachable scroll offset: content minus one viewport - never negative, because
        /// UIElements clamps the scroll position to [0, max].
        /// </summary>
        public static float MaxOffset(float contentWidth, float viewportWidth)
        {
            if (!Usable(contentWidth) || !Usable(viewportWidth)) return MinimumOffset;
            float max = contentWidth - viewportWidth;
            return max < MinimumOffset ? MinimumOffset : max;
        }

        /// <summary>Clamps a scroll offset into the reachable range of the current content.</summary>
        public static float ClampOffset(float offset, float contentWidth, float viewportWidth)
        {
            if (!Usable(offset)) return MinimumOffset;
            float max = MaxOffset(contentWidth, viewportWidth);
            return offset < MinimumOffset ? MinimumOffset : offset > max ? max : offset;
        }

        /// <summary>
        /// Distance between two touches, used as the pinch ratio. Returns 0 for a degenerate pair
        /// (both fingers on the same pixel), which callers treat as "no zoom".
        /// </summary>
        public static float TouchDistance(float dx, float dy)
        {
            if (!Usable(dx) || !Usable(dy)) return 0f;
            return (float)Math.Sqrt(dx * dx + dy * dy);
        }

        /// <summary>
        /// New zoom from a pinch: the old scale times the ratio, clamped to the state's limits, so
        /// a runaway pinch can never leave the ruler unreadable or the content wider than float.
        /// </summary>
        public static float ZoomedPixelsPerSecond(float pixelsPerSecond, float ratio)
        {
            if (!Usable(pixelsPerSecond) || pixelsPerSecond <= 0f) return PlaybackState.DefaultPixelsPerSecond;
            if (!Usable(ratio) || ratio <= 0f) return Math.Clamp(pixelsPerSecond,
                PlaybackState.MinPixelsPerSecond, PlaybackState.MaxPixelsPerSecond);
            return Math.Clamp(pixelsPerSecond * ratio,
                PlaybackState.MinPixelsPerSecond, PlaybackState.MaxPixelsPerSecond);
        }

        private static bool Usable(float value) => !float.IsNaN(value) && !float.IsInfinity(value);
        private static bool Usable(double value) => !double.IsNaN(value) && !double.IsInfinity(value);
    }
}
