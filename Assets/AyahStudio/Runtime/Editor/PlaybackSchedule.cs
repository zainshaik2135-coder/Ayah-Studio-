using System;
using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    public struct VideoSlot
    {
        public bool HasMedia;
        public string ClipId;
        public string MediaAssetId;
        public MediaKind Kind;
        public double SourceTime;
    }

    public struct AudioSlot
    {
        public string ClipId;
        public string MediaAssetId;
        public double SourceTime;
    }

    /// <summary>
    /// Pure transport math: which clip owns the timeline at a given time.
    /// Clip ranges are half-open [start, end), so a boundary hands off to the
    /// later clip and a time at the exact project end resolves to nothing.
    /// </summary>
    public static class PlaybackSchedule
    {
        public static VideoSlot ResolveVideo(ProjectDocument doc, double t)
        {
            if (doc == null || doc.videoClips == null || t < 0) return default;

            TimelineLayout.LayoutVideo(doc.videoClips);
            for (int i = 0; i < doc.videoClips.Count; i++)
            {
                var clip = doc.videoClips[i];
                if (clip == null) continue;
                if (t < clip.timelineStart || t >= clip.TimelineEnd) continue;

                var media = doc.FindMedia(clip.mediaAssetId);
                return new VideoSlot
                {
                    HasMedia = true,
                    ClipId = clip.id,
                    MediaAssetId = clip.mediaAssetId,
                    Kind = media != null ? media.kind : MediaKind.Video,
                    SourceTime = SourceTimeFor(clip, t)
                };
            }
            return default;
        }

        public static List<AudioSlot> ResolveAudio(ProjectDocument doc, double t)
        {
            var slots = new List<AudioSlot>();
            if (doc == null || doc.audioClips == null || t < 0) return slots;

            for (int i = 0; i < doc.audioClips.Count; i++)
            {
                var clip = doc.audioClips[i];
                if (clip == null) continue;
                if (t < clip.timelineStart || t >= clip.TimelineEnd) continue;
                slots.Add(new AudioSlot
                {
                    ClipId = clip.id,
                    MediaAssetId = clip.mediaAssetId,
                    SourceTime = SourceTimeFor(clip, t)
                });
            }
            return slots;
        }

        private static double SourceTimeFor(TimelineClip clip, double t)
        {
            double source = clip.sourceIn + (t - clip.timelineStart);
            return Math.Min(Math.Max(source, clip.sourceIn), Math.Max(clip.sourceOut, clip.sourceIn));
        }
    }
}
