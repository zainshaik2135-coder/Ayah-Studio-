using System;

namespace AyahStudio.Core
{
    /// <summary>
    /// The four supported canvas ratios. Stored as a ratio type, never arbitrary pixels.
    /// The value is now DERIVED from the first imported clip's real pixel size instead of
    /// being chosen by the user, so these four remain only as canvas buckets.
    /// </summary>
    public enum AspectRatio
    {
        Landscape16x9 = 0,
        Square1x1 = 1,
        Portrait4x5 = 2,
        Portrait9x16 = 3
    }

    public static class AspectRatioExtensions
    {
        public static float WidthOverHeight(this AspectRatio ratio)
        {
            switch (ratio)
            {
                case AspectRatio.Landscape16x9: return 16f / 9f;
                case AspectRatio.Square1x1: return 1f;
                case AspectRatio.Portrait4x5: return 4f / 5f;
                case AspectRatio.Portrait9x16: return 9f / 16f;
                default: throw new ArgumentOutOfRangeException(nameof(ratio));
            }
        }

        public static string DisplayName(this AspectRatio ratio)
        {
            switch (ratio)
            {
                case AspectRatio.Landscape16x9: return "16:9";
                case AspectRatio.Square1x1: return "1:1";
                case AspectRatio.Portrait4x5: return "4:5";
                case AspectRatio.Portrait9x16: return "9:16";
                default: return ratio.ToString();
            }
        }

        /// <summary>
        /// Picks the canvas bucket for a real pixel size. The nearest supported ratio wins,
        /// compared in log space so a 4:5 and a 9:16 are treated symmetrically (a linear
        /// comparison is biased towards the wide end and misclassifies tall clips).
        /// Returns null when the size is unusable, so callers can keep the current canvas
        /// rather than snapping to an arbitrary one.
        /// </summary>
        public static AspectRatio? Detect(int pixelWidth, int pixelHeight)
        {
            if (pixelWidth <= 1 || pixelHeight <= 1) return null;

            double actual = Math.Log((double)pixelWidth / pixelHeight);
            AspectRatio? best = null;
            double bestDistance = double.MaxValue;

            foreach (AspectRatio candidate in s_all)
            {
                double distance = Math.Abs(actual - Math.Log(candidate.WidthOverHeight()));
                if (distance < bestDistance)
                {
                    bestDistance = distance;
                    best = candidate;
                }
            }
            return best;
        }

        private static readonly AspectRatio[] s_all =
        {
            AspectRatio.Landscape16x9,
            AspectRatio.Square1x1,
            AspectRatio.Portrait4x5,
            AspectRatio.Portrait9x16
        };

        /// <summary>
        /// True when real pixel dimensions differ meaningfully from the canvas ratio, i.e.
        /// the clip cannot fill the canvas without cropping. Used to warn the user when a
        /// later clip does not match the first one.
        /// </summary>
        public static bool Mismatches(this AspectRatio ratio, int pixelWidth, int pixelHeight)
        {
            AspectRatio? detected = Detect(pixelWidth, pixelHeight);
            if (detected == null) return false;
            return detected.Value != ratio;
        }

        /// <summary>
        /// Derives export pixel dimensions from the ratio and a long-edge resolution.
        /// Both dimensions are forced even for encoder compatibility.
        /// </summary>
        public static void ExportDimensions(this AspectRatio ratio, int longEdge, out int width, out int height)
        {
            float r = ratio.WidthOverHeight();
            if (r >= 1f)
            {
                width = longEdge;
                height = MathfRoundEven(longEdge / r);
            }
            else
            {
                height = longEdge;
                width = MathfRoundEven(longEdge * r);
            }
        }

        /// <summary>
        /// Export size for a "720p"/"1080p" choice: the SHORT edge is the named resolution (16:9 1080p =
        /// 1920x1080, 9:16 = 1080x1920, 4:5 = 1080x1350). Width is a multiple of 8 (the NV12 pack writes 4
        /// pixels per texel and the UV rows need whole texels), height even.
        /// </summary>
        public static void VideoDimensions(this AspectRatio ratio, int shortEdge, out int width, out int height)
        {
            float r = ratio.WidthOverHeight();
            if (r >= 1f)
            {
                height = shortEdge;
                width = (int)Math.Round(shortEdge * r, MidpointRounding.AwayFromZero);
            }
            else
            {
                width = shortEdge;
                height = (int)Math.Round(shortEdge / r, MidpointRounding.AwayFromZero);
            }
            width = Math.Max(8, (width + 4) / 8 * 8);
            height = Math.Max(2, height & ~1);
        }

        private static int MathfRoundEven(float value)
        {
            int rounded = (int)Math.Round(value, MidpointRounding.AwayFromZero);
            if (rounded % 2 != 0) rounded += 1;
            return Math.Max(2, rounded);
        }
    }
}
