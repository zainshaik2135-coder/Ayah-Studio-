using System;

namespace AyahStudio.Core
{
    public static class TimeFormat
    {
        /// <summary>Formats seconds as m:ss or h:mm:ss for timeline clocks.</summary>
        public static string Clock(double seconds)
        {
            if (seconds < 0) seconds = 0;
            int total = (int)Math.Floor(seconds);
            int h = total / 3600;
            int m = (total % 3600) / 60;
            int s = total % 60;
            return h > 0 ? $"{h}:{m:00}:{s:00}" : $"{m}:{s:00}";
        }

        /// <summary>Formats seconds with millisecond precision for editing readouts.</summary>
        public static string Precise(double seconds)
        {
            if (seconds < 0) seconds = 0;
            int totalMs = (int)Math.Round(seconds * 1000.0);
            int ms = totalMs % 1000;
            int total = totalMs / 1000;
            int h = total / 3600;
            int m = (total % 3600) / 60;
            int s = total % 60;
            string body = h > 0 ? $"{h}:{m:00}:{s:00}" : $"{m}:{s:00}";
            return $"{body}.{ms:000}";
        }
    }
}
