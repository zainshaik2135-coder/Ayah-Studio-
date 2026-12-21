using System;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// Pure conversions and YUV math shared by the native lane and tests. All media
    /// times cross the JNI boundary in microseconds.
    /// </summary>
    public static class MediaTime
    {
        public static long ToMicroseconds(double seconds)
        {
            if (!(seconds > 0)) return 0;
            return (long)Math.Round(seconds * 1_000_000.0, MidpointRounding.AwayFromZero);
        }

        public static double ToSeconds(long microseconds)
        {
            return microseconds > 0 ? microseconds / 1_000_000.0 : 0;
        }

        public static int YPlaneBytes(int width, int height)
        {
            return Math.Max(0, width) * Math.Max(0, height);
        }

        /// <summary>4:2:0 chroma stored as interleaved (U,V) pairs: two bytes per 2x2 block.</summary>
        public static int UvPlaneBytes(int width, int height)
        {
            return Math.Max(0, width / 2) * Math.Max(0, height / 2) * 2;
        }

        /// <summary>
        /// Android reports COLOR_STANDARD_* as 0 unspecified, 1 BT.709, 2/3 BT.601.
        /// Absent metadata: HD-sized frames are almost surely 709, otherwise 601.
        /// </summary>
        public static bool UseBt709(int colorStandard, int width, int height)
        {
            switch (colorStandard)
            {
                case 1: return true;
                case 2:
                case 3: return false;
                default: return height >= 576;
            }
        }

        /// <summary>Android COLOR_RANGE: 0 unspecified, 1 full, 2 limited; default limited.</summary>
        public static bool IsFullRange(int colorRange)
        {
            return colorRange == 1;
        }

        /// <summary>Shader constants: luma offset/scale and chroma scale for the range.</summary>
        public static void YuvConstants(int colorRange, out float yOffset, out float yScale, out float cScale)
        {
            if (IsFullRange(colorRange))
            {
                yOffset = 0f;
                yScale = 1f;
                cScale = 1f;
            }
            else
            {
                yOffset = 16f;
                yScale = 255f / 219f;
                cScale = 255f / 224f;
            }
        }
    }
}
