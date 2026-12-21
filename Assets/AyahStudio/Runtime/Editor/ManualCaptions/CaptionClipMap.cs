using System;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Maps project timeline time to the captioned clip's media (source) time. Captions are stored in
    /// media time, so trimming or moving the clip never shifts them against the recitation. Pure.
    /// </summary>
    public readonly struct CaptionClipMap
    {
        private readonly double _timelineStart;
        public double SourceIn { get; }
        public double Length { get; }

        public CaptionClipMap(TimelineClip clip)
        {
            _timelineStart = clip.timelineStart;
            SourceIn = clip.sourceIn;
            Length = clip.Duration;
        }

        public double SourceOut => SourceIn + Length;

        public double ToMedia(double timeline) => timeline - _timelineStart + SourceIn;
        public double ToTimeline(double media) => media - SourceIn + _timelineStart;

        /// <summary>Playhead time inside the clip, clamped to its trimmed source range.</summary>
        public double ClampMedia(double media) => Math.Max(SourceIn, Math.Min(SourceOut, media));
    }
}
