using System;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>Outcome of a timeline edit. A refusal always carries a sentence for the user.</summary>
    public readonly struct EditResult
    {
        public readonly bool Ok;
        public readonly string Reason;
        /// <summary>Clip the UI should select afterwards (null = clear selection).</summary>
        public readonly string SelectClipId;

        private EditResult(bool ok, string reason, string select)
        {
            Ok = ok;
            Reason = reason;
            SelectClipId = select;
        }

        public static EditResult Done(string select) => new EditResult(true, null, select);
        public static EditResult Refused(string reason) => new EditResult(false, reason, null);
    }

    /// <summary>
    /// Pure timeline edits (split, duplicate, delete). They mutate the document only on success;
    /// a refusal leaves it untouched, so the caller records its undo snapshot only after Ok.
    /// </summary>
    public static class ClipEditing
    {
        /// <summary>Shortest clip a split may leave behind (plan: 100 ms minimum).</summary>
        public const double MinClipSeconds = 0.1;

        public static TimelineClip Find(ProjectDocument doc, string clipId, out ClipLane lane)
        {
            lane = ClipLane.Video;
            if (doc == null || string.IsNullOrEmpty(clipId)) return null;
            foreach (var c in doc.videoClips)
                if (c != null && c.id == clipId) { lane = ClipLane.Video; return c; }
            foreach (var c in doc.audioClips)
                if (c != null && c.id == clipId) { lane = ClipLane.Audio; return c; }
            return null;
        }

        private static string MissingReason(string verb) =>
            "This clip's media file is missing, so it can't be " + verb + ".";

        private static bool Missing(TimelineClip clip, Func<string, bool> mediaAvailable) =>
            mediaAvailable != null && !mediaAvailable(clip.mediaAssetId);

        public static EditResult Split(ProjectDocument doc, string clipId, double time,
            Func<string, bool> mediaAvailable = null)
        {
            if (SubLayers.FindCaption(doc, clipId) != null) return EditResult.Refused(CaptionToolsUnfinished);
            var clip = Find(doc, clipId, out var lane);
            if (clip == null) return EditResult.Refused("Select a clip on the timeline first.");
            if (Missing(clip, mediaAvailable)) return EditResult.Refused(MissingReason("split"));

            TimelineLayout.LayoutVideo(doc.videoClips);
            if (time < clip.timelineStart || time > clip.TimelineEnd)
                return EditResult.Refused("Move the playhead onto the selected clip to split it.");
            double min = clip.timelineStart + MinClipSeconds;
            double max = clip.TimelineEnd - MinClipSeconds;
            if (max < min || time < min || time > max)
                return EditResult.Refused("Split needs at least 0.1 s on each side. Move the playhead further from the clip's edge.");

            double splitSource = clip.sourceIn + (time - clip.timelineStart);
            var second = new TimelineClip
            {
                id = Guid.NewGuid().ToString("N"),
                mediaAssetId = clip.mediaAssetId,
                sourceIn = splitSource,
                sourceOut = clip.sourceOut,
                timelineStart = time,
                layerIndex = clip.layerIndex,
                volume = clip.volume,
                muted = clip.muted
            };
            clip.sourceOut = splitSource;
            SplitManualCaptions(doc, clip.id, second.id, splitSource);

            var list = lane == ClipLane.Video ? doc.videoClips : doc.audioClips;
            list.Insert(list.IndexOf(clip) + 1, second);
            if (lane == ClipLane.Video) TimelineLayout.LayoutVideo(doc.videoClips);
            return EditResult.Done(second.id);
        }

        public static EditResult Duplicate(ProjectDocument doc, string clipId,
            Func<string, bool> mediaAvailable = null)
        {
            if (SubLayers.FindCaption(doc, clipId) != null) return EditResult.Refused(CaptionToolsUnfinished);
            var clip = Find(doc, clipId, out var lane);
            if (clip == null) return EditResult.Refused("Select a clip on the timeline first.");
            if (Missing(clip, mediaAvailable)) return EditResult.Refused(MissingReason("duplicated"));

            TimelineLayout.LayoutVideo(doc.videoClips);
            var copy = new TimelineClip
            {
                id = Guid.NewGuid().ToString("N"),
                mediaAssetId = clip.mediaAssetId,
                sourceIn = clip.sourceIn,
                sourceOut = clip.sourceOut,
                timelineStart = clip.TimelineEnd,
                layerIndex = clip.layerIndex,
                volume = clip.volume,
                muted = clip.muted,
                transition = clip.transition,
                transitionLength = clip.transitionLength
            };
            CopyManualCaptions(doc, clip.id, copy.id);
            var list = lane == ClipLane.Video ? doc.videoClips : doc.audioClips;
            list.Insert(list.IndexOf(clip) + 1, copy);
            if (lane == ClipLane.Video) TimelineLayout.LayoutVideo(doc.videoClips);
            // Same layer when the space after the original is free, else a new layer right below it.
            else if (SubLayers.Overlaps(doc, copy.layerIndex, copy.timelineStart, copy.TimelineEnd, copy.id))
                SubLayers.Place(doc, copy.id, copy.layerIndex + 1);
            return EditResult.Done(copy.id);
        }

        // ---- manual captions follow their clip (they are keyed by clip id, timed in media time) ----

        private static ManualCaption CloneCaption(ManualCaption c, string mediaId)
        {
            var copy = UnityEngine.JsonUtility.FromJson<ManualCaption>(UnityEngine.JsonUtility.ToJson(c));
            copy.id = Guid.NewGuid().ToString("N");
            copy.mediaId = mediaId;
            return copy;
        }

        private static void CopyManualCaptions(ProjectDocument doc, string fromId, string toId)
        {
            if (doc.manualCaptions == null) return;
            var source = doc.manualCaptions.FindAll(c => c != null && c.mediaId == fromId);
            foreach (var c in source) doc.manualCaptions.Add(CloneCaption(c, toId));
        }

        /// <summary>After the cut, captions move to the second half; one spanning the cut is in both.</summary>
        private static void SplitManualCaptions(ProjectDocument doc, string firstId, string secondId, double splitSource)
        {
            if (doc.manualCaptions == null) return;
            var source = doc.manualCaptions.FindAll(c => c != null && c.mediaId == firstId);
            foreach (var c in source)
            {
                if (c.end <= splitSource) continue;
                if (c.start >= splitSource) c.mediaId = secondId;
                else doc.manualCaptions.Add(CloneCaption(c, secondId));
            }
        }

        /// <summary>
        /// Slides an audio clip along the timeline on its own layer, freely (no snapping, start >= 0).
        /// Landing on another clip opens a new layer for it (<see cref="SubLayers.Move"/>).
        /// </summary>
        public static EditResult MoveAudio(ProjectDocument doc, string clipId, double desiredStart)
        {
            var clip = Find(doc, clipId, out var lane);
            if (clip == null) return EditResult.Refused("Select a clip on the timeline first.");
            if (lane != ClipLane.Audio) return EditResult.Refused("Only audio clips can be slid. Reorder video clips instead.");
            return SubLayers.Move(doc, clipId, desiredStart, clip.layerIndex);
        }

        /// <summary>
        /// Index the dragged video clip would take if dropped with its centre at
        /// <paramref name="centreTime"/>: the number of OTHER clips whose midpoint lies before it.
        /// </summary>
        public static int VideoDropIndex(ProjectDocument doc, TimelineClip clip, double centreTime)
        {
            TimelineLayout.LayoutVideo(doc.videoClips);
            int index = 0;
            foreach (var other in doc.videoClips)
            {
                if (other == null || other == clip) continue;
                if (other.timelineStart + other.Duration * 0.5 < centreTime) index++;
            }
            return index;
        }

        /// <summary>Moves a video clip to <paramref name="targetIndex"/>; later clips re-pack behind it.</summary>
        public static EditResult ReorderVideo(ProjectDocument doc, string clipId, int targetIndex)
        {
            var clip = Find(doc, clipId, out var lane);
            if (clip == null) return EditResult.Refused("Select a clip on the timeline first.");
            if (lane != ClipLane.Video) return EditResult.Refused("Only video clips can be reordered. Slide audio clips instead.");
            int current = doc.videoClips.IndexOf(clip);
            targetIndex = Math.Max(0, Math.Min(doc.videoClips.Count - 1, targetIndex));
            if (targetIndex == current) return EditResult.Refused("The clip is already in that position.");
            doc.videoClips.RemoveAt(current);
            doc.videoClips.Insert(targetIndex, clip);
            TimelineLayout.LayoutVideo(doc.videoClips);
            return EditResult.Done(clip.id);
        }

        public static EditResult Delete(ProjectDocument doc, string clipId)
        {
            var caption = SubLayers.FindCaption(doc, clipId);
            if (caption != null)
            {
                doc.captions.Remove(caption);
                doc.NormalizeLayers();
                return EditResult.Done(null);
            }
            var clip = Find(doc, clipId, out var lane);
            if (clip == null) return EditResult.Refused("Select a clip on the timeline first.");
            (lane == ClipLane.Video ? doc.videoClips : doc.audioClips).Remove(clip);
            if (lane == ClipLane.Video) TimelineLayout.LayoutVideo(doc.videoClips);
            else doc.NormalizeLayers();
            return EditResult.Done(null);
        }

        private const string CaptionToolsUnfinished =
            "Split and duplicate aren't available for captions yet. Real caption editing arrives with the Quran caption tools.";
    }
}
