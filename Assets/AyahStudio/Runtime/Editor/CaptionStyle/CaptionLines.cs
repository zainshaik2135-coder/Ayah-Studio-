using System.Collections.Generic;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Max lines: how much a caption's font must shrink so its words wrap into at most N lines. Pure: the caption
    /// overlay measures each word (width incl. its spacing) at full size and asks for the factor.
    /// </summary>
    public static class CaptionLines
    {
        /// <summary>Smallest factor ever used: text below a fifth of its size is no longer readable.</summary>
        public const float SmallestFit = 0.2f;

        /// <summary>Lines the words take when wrapped greedily into <paramref name="room"/> at <paramref name="scale"/>.</summary>
        public static int Count(IReadOnlyList<float> widths, float room, float scale)
        {
            int lines = 1;
            float x = 0f;
            for (int i = 0; i < widths.Count; i++)
            {
                float w = widths[i] * scale;
                if (w > room + 0.5f) return int.MaxValue; // one word wider than the box never fits
                if (x > 0f && x + w > room + 0.5f) { lines++; x = w; }
                else x += w;
            }
            return lines;
        }

        /// <summary>The largest factor (at most 1) at which the words take no more than <paramref name="limit"/> lines.</summary>
        public static float LargestFit(IReadOnlyList<float> widths, float room, int limit)
        {
            if (limit <= 0 || widths.Count == 0 || room <= 0f || Count(widths, room, 1f) <= limit) return 1f;
            float lo = SmallestFit, hi = 1f;
            for (int i = 0; i < 16; i++)
            {
                float mid = (lo + hi) * 0.5f;
                if (Count(widths, room, mid) <= limit) lo = mid; else hi = mid;
            }
            return lo;
        }
    }
}
