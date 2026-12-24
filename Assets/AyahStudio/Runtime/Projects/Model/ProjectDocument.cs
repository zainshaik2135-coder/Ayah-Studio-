using System;
using System.Collections.Generic;
using AyahStudio.Core;

namespace AyahStudio.Projects
{
    [Serializable]
    public class ProjectMetadata
    {
        public string id;
        public string name;
        public AspectRatio aspectRatio;
        public long createdAtUnixMs;
        public long updatedAtUnixMs;
    }

    /// <summary>
    /// The persistent project document. Independent of the UI and transient editor state.
    /// Versioned for forward migration.
    /// </summary>
    [Serializable]
    public class ProjectDocument
    {
        public const int CurrentSchemaVersion = 4;

        public int schemaVersion = CurrentSchemaVersion;
        public ProjectMetadata metadata = new ProjectMetadata();
        public List<MediaAsset> media = new List<MediaAsset>();
        public List<TimelineClip> videoClips = new List<TimelineClip>();
        public List<TimelineClip> audioClips = new List<TimelineClip>();
        public List<CaptionSegment> captions = new List<CaptionSegment>();
        public CaptionStyle defaultCaptionStyle = new CaptionStyle();
        /// <summary>Manual Quran captions (all media). Each belongs to the media in its mediaId.</summary>
        public List<ManualCaption> manualCaptions = new List<ManualCaption>();
        /// <summary>Tap captioning in progress, one per media.</summary>
        public List<TapTake> tapTakes = new List<TapTake>();
        /// <summary>The one media being captioned. Empty = none chosen.</summary>
        public string activeCaptionMediaId;
        public CaptionPlacement captionPlacement = new CaptionPlacement();
        public CaptionBackdrop captionBackdrop = new CaptionBackdrop();
        /// <summary>Caption style (Arabic + translation) for all captions, and the chosen translation.</summary>
        public CaptionLook captionLook = new CaptionLook();
        /// <summary>Picture overlays (GPU effects drawn on the video), in draw order. Project-wide.</summary>
        public List<OverlayEffect> overlays = new List<OverlayEffect>();
        /// <summary>Surah name, reciter name, own text and logos over the video, in draw order.</summary>
        public List<ProjectElement> elements = new List<ProjectElement>();
        /// <summary>The template last put on the captions (Editor CaptionTemplates id); empty = none.</summary>
        public string templateId = string.Empty;
        /// <summary>
        /// Quran script all captions draw in (1 IndoPak, 2 QPC V1, 3 QPC V2; 0 = legacy Hafs, migrated to
        /// QPC V2 in v4). Display only: captions store canonical words.
        /// </summary>
        public int captionScript = DefaultCaptionScript;
        public const int DefaultCaptionScript = 3;

        public MediaAsset FindMedia(string mediaId)
        {
            if (string.IsNullOrEmpty(mediaId)) return null;
            for (int i = 0; i < media.Count; i++)
                if (media[i] != null && media[i].id == mediaId) return media[i];
            return null;
        }

        /// <summary>
        /// Makes sub-layer indexes contiguous (0..n-1) across audio clips and captions: empty layers
        /// close up, relative order is kept, negatives move to the top. Lives here (not in Editor) so
        /// the repository migration can call it.
        /// </summary>
        public void NormalizeLayers()
        {
            var used = new SortedSet<int>();
            if (audioClips != null)
                foreach (var c in audioClips) if (c != null) used.Add(c.layerIndex);
            if (captions != null)
                foreach (var c in captions) if (c != null) used.Add(c.layerIndex);
            var map = new Dictionary<int, int>();
            int next = 0;
            foreach (int layer in used) map[layer] = next++;
            if (audioClips != null)
                foreach (var c in audioClips) if (c != null) c.layerIndex = map[c.layerIndex];
            if (captions != null)
                foreach (var c in captions) if (c != null) c.layerIndex = map[c.layerIndex];
        }
    }
}
