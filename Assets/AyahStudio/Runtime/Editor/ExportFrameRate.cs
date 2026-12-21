using System;
using System.Collections.Generic;
using System.Globalization;

namespace AyahStudio.Editor
{
    /// <summary>
    /// The export's frame rate follows the project's video: every frame of the file appears once, evenly. Another
    /// rate repeats or drops frames, which is seen as stutter.
    /// </summary>
    public static class ExportFrameRate
    {
        private static readonly double[] Standard = { 24000.0 / 1001, 24, 25, 30000.0 / 1001, 30, 48, 50, 60000.0 / 1001, 60 };
        private static readonly double[] Offered = { 24, 30, 60 };

        /// <summary>The export rate for a file measured at <paramref name="measured"/> fps (0 = unknown).</summary>
        public static double For(double measured)
        {
            if (double.IsNaN(measured) || measured < 1 || measured > 1000) return 0;
            // Whole multiples keep every frame evenly spaced: 120 -> 60, 15 -> 30 (captions still move smoothly).
            while (measured > 60.5) measured /= 2;
            while (measured < 23.5) measured *= 2;
            double best = Standard[0];
            foreach (double s in Standard) if (Math.Abs(s - measured) < Math.Abs(best - measured)) best = s;
            return Math.Abs(best - measured) <= best * 0.01 ? best : Math.Min(60, measured);
        }

        /// <summary>The rates on the export sheet, the video's own among them.</summary>
        public static List<double> Choices(double video)
        {
            var list = new List<double>(Offered);
            if (video > 0 && !list.Contains(video)) { list.Add(video); list.Sort(); }
            return list;
        }

        public static string Name(double rate) => rate.ToString("0.##", CultureInfo.InvariantCulture);
    }
}
