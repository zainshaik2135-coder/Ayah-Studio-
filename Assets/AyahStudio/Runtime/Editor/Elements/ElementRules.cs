using System;
using System.Text;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Rules for the project's elements (surah name, reciter name, own text, logos). Pure: the view draws what these say.
    /// </summary>
    public static class ElementRules
    {
        /// <summary>Bumped on every element change (incl. undo), so views know to draw again.</summary>
        public static int Version { get; private set; }

        public static void Changed() => Version++;

        /// <summary>A new element of a kind, placed where that kind usually goes.</summary>
        public static ProjectElement Create(string kind)
        {
            var e = new ProjectElement { id = Guid.NewGuid().ToString("N"), kind = kind };
            switch (kind)
            {
                case ProjectElement.SurahName: e.y = 0.12f; break;
                case ProjectElement.ReciterName: e.y = 0.88f; e.size = 0.9f; e.opacity = 0.85f; break;
                case ProjectElement.Logo: e.x = 0.88f; e.y = 0.08f; e.size = 0.6f; e.shadow = false; break;
                default: e.y = 0.25f; e.text = "Your text"; break;
            }
            return e;
        }

        public static string Label(ProjectElement e)
        {
            switch (e?.kind)
            {
                case ProjectElement.SurahName: return "Surah name";
                case ProjectElement.ReciterName: return "Reciter";
                case ProjectElement.Logo: return "Logo";
                default: return "Text";
            }
        }

        /// <summary>The surah an element names: its own choice, else the first captioned ayah's surah (0 = none yet).</summary>
        public static int SurahOf(ProjectDocument doc, ProjectElement e)
        {
            if (e == null) return 0;
            if (e.surah >= 1 && e.surah <= 114) return e.surah;
            if (doc?.manualCaptions == null) return 0;
            foreach (var c in doc.manualCaptions)
                if (c != null && c.kind == ManualCaptionKind.Words && c.surah >= 1) return c.surah;
            return 0;
        }

        /// <summary>Which elements show at a time (and the auto surah they name): changes exactly when the picture does.</summary>
        public static string ShowingKey(ProjectDocument doc, double time)
        {
            if (doc?.elements == null || doc.elements.Count == 0) return string.Empty;
            var sb = new StringBuilder();
            foreach (var e in doc.elements)
                if (e != null && e.ShowsAt(time))
                    sb.Append(e.id).Append(e.kind == ProjectElement.SurahName ? "@" + SurahOf(doc, e) : string.Empty).Append(',');
            return sb.ToString();
        }

        public static bool Any(ProjectDocument doc) => doc?.elements != null && doc.elements.Count > 0;

        /// <summary>The time range as words ("Whole video", "0:05 to 0:12").</summary>
        public static string Timing(ProjectElement e)
        {
            if (e.start <= 0 && e.end < 0) return "Whole video";
            string from = AyahStudio.Core.TimeFormat.Clock(e.start);
            return e.end < 0 ? "From " + from : from + " to " + AyahStudio.Core.TimeFormat.Clock(e.end);
        }
    }
}
