using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Pure timeline math. The video lane is strictly sequential; audio is independent.
    /// Used by Phase 1 for duration readouts and by Phase 3 for ripple editing.
    /// </summary>
    public static class TimelineLayout
    {
        /// <summary>Recomputes sequential video timelineStart values from clip order.</summary>
        public static void LayoutVideo(List<TimelineClip> videoClips)
        {
            if (videoClips == null) return;
            double cursor = 0;
            for (int i = 0; i < videoClips.Count; i++)
            {
                var clip = videoClips[i];
                if (clip == null) continue;
                clip.timelineStart = cursor;
                cursor += clip.Duration;
            }
        }

        public static double LaneEnd(List<TimelineClip> clips)
        {
            if (clips == null) return 0;
            double end = 0;
            for (int i = 0; i < clips.Count; i++)
            {
                var c = clips[i];
                if (c != null && c.TimelineEnd > end) end = c.TimelineEnd;
            }
            return end;
        }

        public static double ProjectDuration(ProjectDocument doc)
        {
            if (doc == null) return 0;
            LayoutVideo(doc.videoClips);
            double end = LaneEnd(doc.videoClips);
            double audioEnd = LaneEnd(doc.audioClips);
            if (audioEnd > end) end = audioEnd;
            if (doc.captions != null)
                for (int i = 0; i < doc.captions.Count; i++)
                {
                    var cap = doc.captions[i];
                    if (cap != null && cap.timelineEnd > end) end = cap.timelineEnd;
                }
            return end;
        }
    }
}
