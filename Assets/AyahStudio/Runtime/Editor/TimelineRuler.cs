using System;
using System.Collections.Generic;

namespace AyahStudio.Editor
{
    /// <summary>Pure timeline-ruler math: pick a tick step that keeps labels legible
    /// at a fixed pixels-per-second scale. UI-free so it stays unit-testable.</summary>
    public static class TimelineRuler
    {
        public const float MinTickSpacingPixels = 64f;
        /// <summary>
        /// Hard ceiling on how many ticks one call may produce. Every ruler window is ~132 s wide
        /// at 16 px/s (110-265 labels), so this only ever clamps a degenerate range - and it makes
        /// the loops below incapable of running away when the duration is 0, NaN or huge.
        /// </summary>
        public const int MaxTicks = 512;
        private static readonly double[] Steps =
            { 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600 };

        public static double TickStep(double durationSeconds, float pixelsPerSecond)
        {
            // NaN fails every comparison, so a NaN duration/scale would fall through the loop
            // below and silently become the largest step. Treat it as "no duration" instead.
            if (!IsUsable(durationSeconds) || !IsUsable(pixelsPerSecond)) return 1;
            if (durationSeconds <= 0 || pixelsPerSecond <= 0f) return 1;
            // Spacing is decided by the SCALE only. Duration used to shorten the step as well,
            // which is how a very short project ended up with labels 8 px apart (and, with no
            // duration at all, a ruler full of garbage).
            foreach (double step in Steps)
                if (step * pixelsPerSecond >= MinTickSpacingPixels)
                    return step;
            return Steps[Steps.Length - 1];
        }

        /// <summary>Tick times from 0 up to (and including, when aligned) the duration.</summary>
        public static List<double> Ticks(double durationSeconds, float pixelsPerSecond)
        {
            var ticks = new List<double>();
            if (!IsUsable(durationSeconds) || durationSeconds <= 0)
            {
                ticks.Add(0);
                return ticks;
            }
            // A zero/NaN step would make the loop below never terminate (or overflow to Infinity),
            // which is what floods the ruler with labels. TickStep already guards it; this keeps a
            // future caller from ever getting an empty or runaway ruler.
            double step = TickStep(durationSeconds, pixelsPerSecond);
            if (step <= 0) return ticks;
            for (double t = 0; t <= durationSeconds + 1e-9 && ticks.Count < MaxTicks; t += step)
                ticks.Add(Math.Min(t, durationSeconds));
            return ticks;
        }

        /// <summary>
        /// Tick times for a WINDOW of the timeline, e.g. the ruler that scrolls under the fixed
        /// head. <paramref name="fromSeconds"/> may be negative (the canvas continues before
        /// 0:00); the labels are grid-aligned, so a window always shows the same instants however
        /// it is panned. Returns nothing - and no garbage labels - for a degenerate window.
        /// </summary>
        public static List<double> TicksInRange(double fromSeconds, double toSeconds,
            double durationSeconds, float pixelsPerSecond)
        {
            var ticks = new List<double>();
            if (!IsUsable(durationSeconds) || durationSeconds <= 0) return ticks;
            if (!IsUsable(fromSeconds) || !IsUsable(toSeconds)) return ticks;
            if (!IsUsable(pixelsPerSecond) || pixelsPerSecond <= 0f) return ticks;
            if (toSeconds < fromSeconds) return ticks;

            double step = TickStep(durationSeconds, pixelsPerSecond);
            if (step <= 0) return ticks;
            // Align to the step grid (floor division, so negatives work too) instead of walking
            // from the window's left edge: panning then never re-phases the labels.
            double first = Math.Floor(fromSeconds / step) * step;
            for (double t = first; t <= toSeconds + 1e-9 && ticks.Count < MaxTicks; t += step)
                ticks.Add(t);
            return ticks;
        }

        private static bool IsUsable(double value) => !double.IsNaN(value) && !double.IsInfinity(value);
    }
}
