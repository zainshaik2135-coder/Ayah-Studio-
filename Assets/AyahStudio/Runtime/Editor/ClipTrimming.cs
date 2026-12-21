using System;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    public enum TrimEdge
    {
        Start = 0,
        End = 1
    }

    /// <summary>
    /// One live trim: the item's values when the grip was grabbed plus the allowed range of grip
    /// travel. <see cref="ClipTrimming.Apply"/> always recomputes from these originals, so dragging
    /// back and forth never accumulates rounding and a cancel is just Apply(0).
    /// </summary>
    public sealed class TrimSession
    {
        public string Id;
        public TrimEdge Edge;
        public bool IsCaption;
        public bool IsVideoLane;
        public bool IsImage;
        public double SourceIn, SourceOut, Start, End;
        /// <summary>Allowed grip travel in seconds (negative = left).</summary>
        public double MinDelta, MaxDelta;
        /// <summary>The travel last applied (clamped).</summary>
        public double Applied;
    }

    /// <summary>
    /// Pure trimming rules (plan Phase 3). Minimum length 100 ms; a media clip never reaches outside its
    /// source file. The MAIN media track ripples: it is sequential, so a trimmed clip's neighbours close
    /// up behind it (they "snap" to it). Sub-layer items (audio, captions) never ripple or snap: they
    /// stay where they are and a trim simply stops at the neighbouring item on the same layer.
    /// </summary>
    public static class ClipTrimming
    {
        /// <summary>An image has no source length; this is the longest an image clip may be stretched to.</summary>
        public const double MaxImageSeconds = 3600.0;
        /// <summary>A caption has no source either.</summary>
        public const double MaxCaptionSeconds = 3600.0;

        private const double Epsilon = 1e-6;

        public static TrimSession Begin(ProjectDocument doc, string id, TrimEdge edge,
            Func<string, bool> mediaAvailable, out string refusal)
        {
            refusal = null;
            if (doc == null || string.IsNullOrEmpty(id)) { refusal = "Select a clip on the timeline first."; return null; }
            var s = new TrimSession { Id = id, Edge = edge };
            double min = ClipEditing.MinClipSeconds;

            var caption = SubLayers.FindCaption(doc, id);
            if (caption != null)
            {
                s.IsCaption = true;
                s.Start = caption.timelineStart;
                s.End = caption.timelineEnd;
                NeighbourBounds(doc, id, caption.layerIndex, s.Start, s.End, out double prevEnd, out double nextStart);
                if (edge == TrimEdge.Start) { s.MinDelta = prevEnd - s.Start; s.MaxDelta = s.End - min - s.Start; }
                else { s.MinDelta = s.Start + min - s.End; s.MaxDelta = Math.Min(nextStart, s.Start + MaxCaptionSeconds) - s.End; }
                return Finish(s, out refusal);
            }

            var clip = ClipEditing.Find(doc, id, out var lane);
            if (clip == null) { refusal = "Select a clip on the timeline first."; return null; }
            if (mediaAvailable != null && !mediaAvailable(clip.mediaAssetId))
            {
                refusal = "This clip's media file is missing, so it can't be trimmed.";
                return null;
            }
            var asset = doc.FindMedia(clip.mediaAssetId);
            if (lane == ClipLane.Video) TimelineLayout.LayoutVideo(doc.videoClips);
            s.IsVideoLane = lane == ClipLane.Video;
            s.IsImage = asset != null && asset.kind == MediaKind.Image;
            s.SourceIn = clip.sourceIn;
            s.SourceOut = clip.sourceOut;
            s.Start = clip.timelineStart;
            s.End = clip.TimelineEnd;
            double duration = s.SourceOut - s.SourceIn;

            if (s.IsImage)
            {
                // Any edge changes only the length: an image looks the same at every source time.
                if (edge == TrimEdge.Start) { s.MinDelta = duration - MaxImageSeconds; s.MaxDelta = duration - min; }
                else { s.MinDelta = min - duration; s.MaxDelta = MaxImageSeconds - duration; }
                return Finish(s, out refusal);
            }

            // Unknown source length (never probed): the clip may shrink but not grow past its out point.
            double sourceLength = asset != null && asset.durationSeconds > 0
                ? Math.Max(asset.durationSeconds, s.SourceOut) : s.SourceOut;
            if (edge == TrimEdge.Start)
            {
                s.MinDelta = -s.SourceIn;
                s.MaxDelta = duration - min;
            }
            else
            {
                s.MinDelta = min - duration;
                s.MaxDelta = sourceLength - s.SourceOut;
            }
            if (!s.IsVideoLane)
            {
                NeighbourBounds(doc, id, clip.layerIndex, s.Start, s.End, out double prevEnd, out double nextStart);
                if (edge == TrimEdge.Start) s.MinDelta = Math.Max(s.MinDelta, prevEnd - s.Start);
                else s.MaxDelta = Math.Min(s.MaxDelta, nextStart - s.End);
            }
            return Finish(s, out refusal);
        }

        private static TrimSession Finish(TrimSession s, out string refusal)
        {
            refusal = null;
            // Float noise can leave MinDelta a hair above 0; a trim must always be able to stay put.
            s.MinDelta = Math.Min(0.0, s.MinDelta);
            s.MaxDelta = Math.Max(0.0, s.MaxDelta);
            return s;
        }

        /// <summary>
        /// Applies a grip travel of <paramref name="delta"/> seconds (clamped to the session's range) to
        /// the document, from the original values. Returns the travel actually applied.
        /// </summary>
        public static double Apply(ProjectDocument doc, TrimSession s, double delta)
        {
            if (doc == null || s == null) return 0.0;
            delta = Math.Max(s.MinDelta, Math.Min(s.MaxDelta, delta));
            s.Applied = delta;

            if (s.IsCaption)
            {
                var caption = SubLayers.FindCaption(doc, s.Id);
                if (caption == null) return 0.0;
                caption.timelineStart = s.Edge == TrimEdge.Start ? s.Start + delta : s.Start;
                caption.timelineEnd = s.Edge == TrimEdge.End ? s.End + delta : s.End;
                return delta;
            }

            var clip = ClipEditing.Find(doc, s.Id, out _);
            if (clip == null) return 0.0;
            if (s.IsImage)
            {
                double length = (s.SourceOut - s.SourceIn) + (s.Edge == TrimEdge.Start ? -delta : delta);
                clip.sourceIn = s.SourceIn;
                clip.sourceOut = s.SourceIn + length;
            }
            else
            {
                clip.sourceIn = s.Edge == TrimEdge.Start ? s.SourceIn + delta : s.SourceIn;
                clip.sourceOut = s.Edge == TrimEdge.End ? s.SourceOut + delta : s.SourceOut;
            }

            if (s.IsVideoLane)
                TimelineLayout.LayoutVideo(doc.videoClips); // ripple: later clips close up behind it
            else
                clip.timelineStart = s.Edge == TrimEdge.Start ? s.Start + delta : s.Start; // end stays put
            return delta;
        }

        /// <summary>
        /// Commits a finished trim. Refuses (and restores the originals) when the grip ended where it
        /// started, so a no-op never becomes an undo entry.
        /// </summary>
        public static EditResult Commit(ProjectDocument doc, TrimSession s, double delta)
        {
            if (s == null) return EditResult.Refused("Select a clip on the timeline first.");
            double applied = Apply(doc, s, delta);
            if (Math.Abs(applied) < 0.001)
            {
                Apply(doc, s, 0.0);
                return EditResult.Refused("The clip's length didn't change.");
            }
            return EditResult.Done(s.Id);
        }

        /// <summary>End of the nearest item before and start of the nearest item after, on one sub-layer.</summary>
        private static void NeighbourBounds(ProjectDocument doc, string id, int layer, double start, double end,
            out double prevEnd, out double nextStart)
        {
            prevEnd = 0.0;
            nextStart = double.MaxValue;
            foreach (var item in SubLayers.Items(doc))
            {
                if (item.Layer != layer || item.Id == id) continue;
                if (item.End <= start + Epsilon) prevEnd = Math.Max(prevEnd, item.End);
                else if (item.Start >= end - Epsilon) nextStart = Math.Min(nextStart, item.Start);
            }
        }
    }
}
