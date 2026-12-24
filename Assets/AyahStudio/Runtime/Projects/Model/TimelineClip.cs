using System;

namespace AyahStudio.Projects
{
    public enum ClipLane
    {
        Video = 0,
        Audio = 1,
        /// <summary>Selection only: a caption on a sub-layer. Never a clip list, never seen by the player.</summary>
        Caption = 2
    }

    /// <summary>
    /// A trimmed reference to a media asset placed on a lane.
    /// sourceIn/sourceOut are trim points within the source media (seconds).
    /// timelineStart is authoritative for audio; for video it is recomputed by the
    /// timeline layout so the video lane stays strictly sequential.
    /// </summary>
    [Serializable]
    public class TimelineClip
    {
        public string id;
        public string mediaAssetId;
        public double sourceIn;
        public double sourceOut;
        public double timelineStart;
        /// <summary>Sub-layer row under the media track (0 = first row). Audio only; ignored for video.</summary>
        public int layerIndex;
        /// <summary>Sound level 0..1 (1 = as recorded). Video clips: their own sound. Images: unused.</summary>
        public float volume = 1f;
        public bool muted;
        /// <summary>
        /// Video clips: how the cut INTO this clip from the one before looks ("" = a plain cut; see ClipTransitions.Kinds,
        /// stored: never rename) and how long it takes, centred on the cut.
        /// </summary>
        public string transition = string.Empty;
        public float transitionLength = 0.6f;

        /// <summary>What the player and export multiply this clip's sound by.</summary>
        public float Gain => muted ? 0f : Math.Max(0f, Math.Min(1f, volume));

        public double Duration => Math.Max(0.0, sourceOut - sourceIn);
        public double TimelineEnd => timelineStart + Duration;
    }
}
