using System;
using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    public enum CaptionEdge { Start, End }

    /// <summary>
    /// Trim rules for one manual caption (pure). Captions of a media never overlap and never ripple:
    /// an edge stops at the neighbour on that side, at the clip's trimmed media range, and keeps the
    /// caption at least <see cref="CaptionChain.MinDuration"/> long. Every move is computed from the
    /// values captured at grab, so a long drag never accumulates error.
    /// </summary>
    public static class CaptionTrimming
    {
        private const double Eps = 0.0005;

        /// <summary>New (start, end) for <paramref name="target"/> when <paramref name="edge"/> is asked to sit at <paramref name="requested"/>.</summary>
        public static (double start, double end) Apply(IList<ManualCaption> caps, ManualCaption target, CaptionEdge edge,
            double grabStart, double grabEnd, double requested, double floor, double ceiling)
        {
            if (edge == CaptionEdge.Start)
            {
                double lo = Math.Max(floor, PreviousEnd(caps, target, grabStart));
                double hi = grabEnd - CaptionChain.MinDuration;
                if (hi < lo) return (grabStart, grabEnd);
                return (Clamp(requested, lo, hi), grabEnd);
            }
            else
            {
                double lo = grabStart + CaptionChain.MinDuration;
                double hi = Math.Min(ceiling, NextStart(caps, target, grabEnd));
                if (hi < lo) return (grabStart, grabEnd);
                return (grabStart, Clamp(requested, lo, hi));
            }
        }

        /// <summary>End of the nearest other caption that ends at or before <paramref name="start"/>; -inf if none.</summary>
        public static double PreviousEnd(IList<ManualCaption> caps, ManualCaption target, double start)
        {
            double best = double.NegativeInfinity;
            foreach (var c in caps)
                if (c != target && c.end <= start + Eps && c.end > best) best = c.end;
            return best;
        }

        /// <summary>Start of the nearest other caption that starts at or after <paramref name="end"/>; +inf if none.</summary>
        public static double NextStart(IList<ManualCaption> caps, ManualCaption target, double end)
        {
            double best = double.PositiveInfinity;
            foreach (var c in caps)
                if (c != target && c.start >= end - Eps && c.start < best) best = c.start;
            return best;
        }

        private static double Clamp(double v, double lo, double hi) => v < lo ? lo : v > hi ? hi : v;
    }

    /// <summary>Where a caption sits on the video: its own placement, or the project default.</summary>
    public static class CaptionPlacements
    {
        public static CaptionPlacement Effective(ProjectDocument doc, ManualCaption c)
        {
            if (c != null && c.hasPlacement && c.placement != null) return c.placement;
            return doc.captionPlacement ?? (doc.captionPlacement = new CaptionPlacement());
        }

        /// <summary>This caption alone takes <paramref name="p"/> (a copy).</summary>
        public static void SetOwn(ManualCaption c, CaptionPlacement p)
        {
            c.placement = p.Clone();
            c.hasPlacement = true;
        }

        /// <summary>Every caption of the project uses <paramref name="p"/>: it becomes the default, overrides are cleared.</summary>
        public static void ApplyToAll(ProjectDocument doc, CaptionPlacement p)
        {
            doc.captionPlacement = p.Clone();
            if (doc.manualCaptions == null) return;
            foreach (var c in doc.manualCaptions)
            {
                if (c == null) continue;
                c.hasPlacement = false;
                c.placement = null;
            }
        }
    }
}
