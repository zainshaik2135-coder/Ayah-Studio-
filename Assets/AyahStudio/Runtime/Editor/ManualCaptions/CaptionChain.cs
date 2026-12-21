using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    public enum InsertRefusal { None, InsideCaption, TooShort }

    public readonly struct ChainResult
    {
        public readonly bool Ok;
        public readonly double Start;
        public readonly InsertRefusal Refusal;
        public readonly string Message;

        public ChainResult(bool ok, double start, InsertRefusal refusal, string message)
        {
            Ok = ok; Start = start; Refusal = refusal; Message = message;
        }
    }

    /// <summary>Chained, gap-free timing for manual captions. Pure.</summary>
    public static class CaptionChain
    {
        public const double MinDuration = 0.15;
        private const double Eps = 0.001;
        public const string InsideMessage = "Playhead is inside a caption. Move it past the recited words.";
        public const string TooShortMessage = "Play on, then pause where this caption should end.";

        /// <summary>Captions of one media, in any order.</summary>
        public static List<ManualCaption> ForMedia(IList<ManualCaption> all, string mediaId)
        {
            var list = new List<ManualCaption>();
            if (all == null) return list;
            foreach (var c in all) if (c != null && c.mediaId == mediaId) list.Add(c);
            return list;
        }

        public static bool IsInside(IList<ManualCaption> caps, double t)
        {
            foreach (var c in caps) if (c.start < t - Eps && t < c.end - Eps) return true;
            return false;
        }

        /// <summary>End of the latest caption that ends at or before t, or 0.</summary>
        public static double ChainStart(IList<ManualCaption> caps, double t)
        {
            double s = 0;
            foreach (var c in caps) if (c.end <= t + Eps && c.end > s) s = c.end;
            return s;
        }

        public static ChainResult Evaluate(IList<ManualCaption> caps, double t, double floor = 0.0)
        {
            if (IsInside(caps, t))
                return new ChainResult(false, 0, InsertRefusal.InsideCaption, InsideMessage);
            double s = System.Math.Max(floor, ChainStart(caps, t));
            if (t - s < MinDuration)
                return new ChainResult(false, s, InsertRefusal.TooShort, TooShortMessage);
            return new ChainResult(true, s, InsertRefusal.None, string.Empty);
        }

        /// <summary>The caption active at t (start inclusive, end exclusive), or null.</summary>
        public static ManualCaption ActiveAt(IList<ManualCaption> caps, double t)
        {
            foreach (var c in caps) if (t >= c.start && t < c.end) return c;
            return null;
        }
    }
}
