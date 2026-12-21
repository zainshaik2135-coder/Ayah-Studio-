namespace AyahStudio.Editor
{
    /// <summary>
    /// What a timeline block has room for (plan Phase 3, Timeline Responsiveness): as a block narrows,
    /// the icon goes first, then the text, so a label is never shown cut off. Pure, so it is testable.
    /// </summary>
    public static class ClipChrome
    {
        public readonly struct Fit
        {
            public readonly bool Icon;
            public readonly bool Text;

            public Fit(bool icon, bool text)
            {
                Icon = icon;
                Text = text;
            }
        }

        /// <param name="innerWidth">Block width minus its horizontal padding.</param>
        /// <param name="textWidth">Measured width of the label (0 = no label).</param>
        /// <param name="iconWidth">Icon width including its gap to the text.</param>
        public static Fit Decide(float innerWidth, float textWidth, float iconWidth)
        {
            if (textWidth <= 0f) return new Fit(innerWidth >= iconWidth, false);
            bool text = innerWidth >= textWidth;
            bool icon = text && innerWidth >= textWidth + iconWidth;
            return new Fit(icon, text);
        }
    }
}
