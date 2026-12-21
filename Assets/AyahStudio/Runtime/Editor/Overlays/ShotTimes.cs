using System;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>Where a timeline time stands among the video's cuts and caption changes (pure, tested). Infinity = none.</summary>
    public readonly struct ShotPlace
    {
        /// <summary>Seconds since the clip under the playhead started (since 0 when there is none).</summary>
        public readonly double SinceShot;
        /// <summary>Seconds since the last cut between two clips, and until the next one.</summary>
        public readonly double SinceCut, UntilCut;
        /// <summary>Seconds until the project ends.</summary>
        public readonly double UntilEnd;
        /// <summary>Which main-track clip is showing (0 = the first; also before any clip).</summary>
        public readonly int ShotIndex;
        /// <summary>Seconds since / until a caption begins (the first caption of the clip is no change).</summary>
        public readonly double SinceCaption, UntilCaption;

        public ShotPlace(double sinceShot, double sinceCut, double untilCut, double untilEnd, int shotIndex = 0,
            double sinceCaption = double.PositiveInfinity, double untilCaption = double.PositiveInfinity)
        {
            SinceShot = sinceShot; SinceCut = sinceCut; UntilCut = untilCut; UntilEnd = untilEnd; ShotIndex = shotIndex;
            SinceCaption = sinceCaption; UntilCaption = untilCaption;
        }
    }

    public static class ShotTimes
    {
        /// <summary>The end of the last video or audio clip.</summary>
        public static double End(ProjectDocument doc)
        {
            double end = 0;
            if (doc?.videoClips != null) foreach (var c in doc.videoClips) if (c != null) end = Math.Max(end, c.TimelineEnd);
            if (doc?.audioClips != null) foreach (var c in doc.audioClips) if (c != null) end = Math.Max(end, c.TimelineEnd);
            return end;
        }

        public static ShotPlace At(ProjectDocument doc, double t)
        {
            double shotStart = 0, lastCut = double.NegativeInfinity, nextCut = double.PositiveInfinity;
            int index = 0;
            if (doc?.videoClips != null)
                foreach (var c in doc.videoClips)
                {
                    if (c == null || c.Duration <= 0) continue;
                    if (t >= c.timelineStart && t < c.TimelineEnd) shotStart = c.timelineStart;
                    // A cut is where one clip meets another: never the very start of the timeline.
                    if (c.timelineStart > 1e-6)
                    {
                        if (c.timelineStart <= t) { lastCut = Math.Max(lastCut, c.timelineStart); index++; }
                        else nextCut = Math.Min(nextCut, c.timelineStart);
                    }
                }
            double end = End(doc);
            CaptionChanges(doc, t, out double lastCap, out double nextCap);
            return new ShotPlace(Math.Max(0, t - shotStart), t - lastCut, nextCut - t, end > 0 ? end - t : double.PositiveInfinity,
                index, t - lastCap, nextCap - t);
        }

        /// <summary>The nearest caption starts (timeline time) before and after <paramref name="t"/>.</summary>
        private static void CaptionChanges(ProjectDocument doc, double t, out double last, out double next)
        {
            last = double.NegativeInfinity;
            next = double.PositiveInfinity;
            var clip = FindClip(doc, doc?.activeCaptionMediaId);
            if (clip == null || doc.manualCaptions == null) return;
            var map = new CaptionClipMap(clip);
            double first = double.PositiveInfinity;
            foreach (var c in doc.manualCaptions)
                if (c != null && c.kind != ManualCaptionKind.Silence) first = Math.Min(first, c.start);
            foreach (var c in doc.manualCaptions)
            {
                if (c == null || c.kind == ManualCaptionKind.Silence || c.start <= first + 1e-6) continue;
                double at = map.ToTimeline(c.start);
                if (at <= t) last = Math.Max(last, at); else next = Math.Min(next, at);
            }
        }

        private static TimelineClip FindClip(ProjectDocument doc, string id)
        {
            if (doc == null || string.IsNullOrEmpty(id)) return null;
            foreach (var c in doc.videoClips) if (c?.id == id) return c;
            foreach (var c in doc.audioClips) if (c?.id == id) return c;
            return null;
        }
    }
}
