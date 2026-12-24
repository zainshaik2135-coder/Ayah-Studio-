using System;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Transitions between main-track clips (pure, tested). One clip shows at a time, so a transition happens over the
    /// picture of one side: flash, dip to black or glitch, centred on the cut. The first clip has no cut before it.
    /// </summary>
    public static class ClipTransitions
    {
        /// <summary>Stored kinds (never rename); index + 1 = the cut shader's kind (OverlayCatalog.CutKinds).</summary>
        public static readonly string[] Kinds = { "flash", "dip", "glitch" };
        public static readonly string[] Labels = { "Flash", "Dip to black", "Glitch" };
        public const float MinLength = 0.2f, MaxLength = 2f;

        /// <summary>The cut shader's kind for a stored kind (0 = none).</summary>
        public static int ShaderKind(string kind) => Array.IndexOf(Kinds, kind) + 1;

        public static string Label(string kind)
        {
            int i = Array.IndexOf(Kinds, kind);
            return i < 0 ? "None" : Labels[i];
        }

        public static bool Any(ProjectDocument doc)
        {
            if (doc?.videoClips == null) return false;
            for (int i = 1; i < doc.videoClips.Count; i++)
                if (doc.videoClips[i] != null && ShaderKind(doc.videoClips[i].transition) > 0) return true;
            return false;
        }

        /// <summary>A transition running at <paramref name="t"/>: its kind, length and the time since / until its cut.</summary>
        public static bool At(ProjectDocument doc, double t, out int kind, out float length, out double since, out double until)
        {
            kind = 0; length = 0; since = until = double.PositiveInfinity;
            if (doc?.videoClips == null) return false;
            double best = double.PositiveInfinity;
            for (int i = 1; i < doc.videoClips.Count; i++)
            {
                var c = doc.videoClips[i];
                int k = c == null ? 0 : ShaderKind(c.transition);
                if (k == 0 || c.timelineStart <= 1e-6) continue;
                float len = Math.Max(MinLength, Math.Min(MaxLength, c.transitionLength));
                double d = t - c.timelineStart;
                if (Math.Abs(d) > len * 0.5 || Math.Abs(d) >= best) continue;
                best = Math.Abs(d);
                kind = k; length = len;
                since = d >= 0 ? d : double.PositiveInfinity;
                until = d < 0 ? -d : double.PositiveInfinity;
            }
            return kind > 0;
        }
    }
}
