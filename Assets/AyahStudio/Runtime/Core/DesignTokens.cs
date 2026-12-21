using UnityEngine;

namespace AyahStudio.Core
{
    /// <summary>
    /// Central monochrome + emerald design tokens. Recolour the whole app here.
    /// </summary>
    public static class DesignTokens
    {
        public static readonly Color Background = Hex("#0D0D0F");
        public static readonly Color Surface = Hex("#19191D");
        public static readonly Color SurfaceElevated = Hex("#222228");
        public static readonly Color Border = Hex("#29292F");
        public static readonly Color TextPrimary = Hex("#F4F4F5");
        public static readonly Color TextSecondary = Hex("#A1A1AA");
        public static readonly Color TextMuted = Hex("#71717A");
        public static readonly Color Accent = Hex("#689677");
        public static readonly Color AccentHighlight = Hex("#8DBB9B");

        public const float CornerRadius = 10f;
        public const float Spacing = 12f;
        public const float TouchTarget = 44f;

        private static Color Hex(string hex)
        {
            ColorUtility.TryParseHtmlString(hex, out Color c);
            return c;
        }
    }
}
