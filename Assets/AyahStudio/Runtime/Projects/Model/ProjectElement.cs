using System;

namespace AyahStudio.Projects
{
    /// <summary>
    /// Something laid over the video besides the captions: the surah's name, the reciter's name, the user's own text or a
    /// logo. Drawn above the video and its effects, under the captions, in the preview and the export alike.
    /// </summary>
    [Serializable]
    public class ProjectElement
    {
        /// <summary>Kinds (stored in projects: never rename).</summary>
        public const string SurahName = "surah", ReciterName = "reciter", Text = "text", Logo = "logo";

        public string id;
        public string kind = Text;
        /// <summary>Text: the words. Reciter: the name in Latin letters. Surah: unused.</summary>
        public string text = string.Empty;
        /// <summary>Reciter: the name in Arabic (optional, typed by the user).</summary>
        public string arabic = string.Empty;
        /// <summary>Surah name: which surah (1-114); 0 = the surah of the first caption.</summary>
        public int surah;
        /// <summary>Surah name: the calligraphy, and the name in Latin letters under it.</summary>
        public bool showArabic = true, showLatin = true;
        /// <summary>Logo: the image's media asset.</summary>
        public string mediaAssetId;
        /// <summary>Timeline seconds. end &lt; 0 = until the video ends.</summary>
        public double start;
        public double end = -1;
        /// <summary>Centre on the canvas, 0..1 from the top-left.</summary>
        public float x = 0.5f, y = 0.12f;
        /// <summary>1 = the standard size for its kind.</summary>
        public float size = 1f;
        public float opacity = 1f;
        public string color = "#FFFFFF";
        /// <summary>Latin text font: "Default", "Classic serif", "Book serif" (as the translation's).</summary>
        public string font = "Default";
        public bool bold;
        public bool shadow = true;

        public bool ShowsAt(double t) => t >= start && (end < 0 || t < end);
    }
}
