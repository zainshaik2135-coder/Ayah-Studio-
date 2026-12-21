using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Media
{
    /// <summary>
    /// Pure import planning: type classification, safe file naming and lane placement.
    /// Touches no IO and no engine beyond path string handling, so every rule is testable.
    /// Duration is never inferred here - the prober reads it from the decoded file.
    /// </summary>
    public static class MediaImportPlanner
    {
        /// <summary>Provisional until Phase 3 trimming: images have no native duration.</summary>
        public const double ImageDefaultSeconds = 3.0;

        private static readonly string[] VideoList = { "mp4", "mov", "m4v", "mkv", "webm", "wmv", "avi" };
        // Android decodes these through our FFmpeg (playback copy for the non-Unity ones); Windows only plays mp3/ogg/wav.
        private static readonly string[] AudioList = { "mp3", "wav", "ogg", "oga", "aac", "m4a", "flac", "aif", "aiff", "opus", "wma", "ac3", "eac3", "amr", "awb", "3ga", "caf", "mka", "ape", "wv", "mp2", "mpga", "weba", "alac", "dts", "tta" };
        private static readonly string[] ImageList = { "jpg", "jpeg", "png", "bmp" };

        public static readonly IReadOnlyCollection<string> KnownVideoExtensions = VideoList;
        public static readonly IReadOnlyCollection<string> KnownAudioExtensions = AudioList;
        public static readonly IReadOnlyCollection<string> KnownImageExtensions = ImageList;

        private static readonly HashSet<string> VideoExtensions = new HashSet<string>(VideoList);
        private static readonly HashSet<string> AudioExtensions = new HashSet<string>(AudioList);
        private static readonly HashSet<string> ImageExtensions = new HashSet<string>(ImageList);

        public static MediaKind? KindForExtension(string fileName)
        {
            string ext = ExtensionOf(fileName);
            if (VideoExtensions.Contains(ext)) return MediaKind.Video;
            if (AudioExtensions.Contains(ext)) return MediaKind.Audio;
            if (ImageExtensions.Contains(ext)) return MediaKind.Image;
            return null;
        }

        public static bool LaneAccepts(ClipLane lane, MediaKind kind)
        {
            switch (lane)
            {
                case ClipLane.Video: return kind == MediaKind.Video || kind == MediaKind.Image;
                case ClipLane.Audio: return kind == MediaKind.Audio;
                default: return false;
            }
        }

        /// <summary>Codec hint for the audio-only loader (VideoPlayer cannot decode
        /// audio-only files at all). Formats Unity has no runtime decoder for (aac, m4a,
        /// flac, opus...) get WAV, so the load fails cleanly and the import is rejected
        /// instead of pretending to work.</summary>
        public static AudioType AudioTypeFor(string fileName)
        {
            switch (ExtensionOf(fileName))
            {
                case "mp3": return AudioType.MPEG;
                case "ogg":
                case "oga": return AudioType.OGGVORBIS;
                case "aif":
                case "aiff": return AudioType.AIFF;
                default: return AudioType.WAV;
            }
        }

        /// <summary>
        /// True when Unity's own audio loader reads this file type. Anything else (m4a, aac, flac, opus, amr,
        /// wma...) gets a 48 kHz WAV playback copy at import, decoded by the phone.
        /// </summary>
        public static bool UnityReadsAudio(string fileName)
        {
            switch (ExtensionOf(fileName))
            {
                case "mp3": case "ogg": case "oga": case "wav": case "aif": case "aiff": return true;
                default: return false;
            }
        }

        /// <summary>The playback copy's file name for a stored media file (same folder).</summary>
        public static string PlaybackCopyName(string storedName) =>
            System.IO.Path.GetFileNameWithoutExtension(storedName) + ".play.wav";

        /// <summary>Last path segment with invalid filename characters removed. May return "".</summary>
        public static string SanitizeFileName(string fileName)
        {
            if (string.IsNullOrEmpty(fileName)) return "";
            string name = fileName;
            int slash = name.LastIndexOfAny(new[] { '/', '\\' });
            if (slash >= 0) name = name.Substring(slash + 1);

            var invalid = Path.GetInvalidFileNameChars();
            var builder = new System.Text.StringBuilder(name.Length);
            foreach (char c in name)
                if (Array.IndexOf(invalid, c) < 0) builder.Append(c);

            return builder.ToString().Trim().TrimEnd('.');
        }

        public static string ExtensionOf(string fileName)
        {
            string name = SanitizeFileName(fileName);
            int dot = name.LastIndexOf('.');
            if (dot < 0 || dot == name.Length - 1) return "";
            return name.Substring(dot + 1).ToLowerInvariant();
        }

        /// <summary>Stored name is keyed to the asset id, so collisions cannot overwrite files.</summary>
        public static string BuildStoredFileName(string assetId, string extension)
        {
            if (string.IsNullOrEmpty(assetId))
                throw new ArgumentException("Asset id required", nameof(assetId));
            return string.IsNullOrEmpty(extension) ? assetId : assetId + "." + extension;
        }

        /// <summary>Combines only when the result stays inside directory; rejects traversal.</summary>
        public static string SafeCombine(string directory, string fileName)
        {
            if (string.IsNullOrEmpty(fileName) || fileName == "." || fileName == ".." ||
                fileName.IndexOfAny(new[] { '/', '\\' }) >= 0)
                throw new ArgumentException("Invalid file name", nameof(fileName));

            string safe = SanitizeFileName(fileName);
            if (string.IsNullOrEmpty(safe) || safe == "." || safe == "..")
                throw new ArgumentException("Invalid file name", nameof(fileName));

            string full = Path.GetFullPath(Path.Combine(directory, safe));
            string root = Path.GetFullPath(directory);
            if (!root.EndsWith(Path.DirectorySeparatorChar.ToString()))
                root += Path.DirectorySeparatorChar;
            if (!full.StartsWith(root, PlatformPathComparison))
                throw new ArgumentException($"Path escapes the media directory: {fileName}", nameof(fileName));
            return full;
        }

        private static StringComparison PlatformPathComparison =>
            Path.DirectorySeparatorChar == '\\'
                ? StringComparison.OrdinalIgnoreCase
                : StringComparison.Ordinal;

        /// <summary>
        /// Registers a media asset and appends a full-range clip to the lane.
        /// Video joins the end of the sequential lane; audio starts after existing audio.
        /// </summary>
        public static TimelineClip AppendClip(ProjectDocument doc, MediaAsset asset, ClipLane lane)
        {
            if (doc == null) throw new ArgumentNullException(nameof(doc));
            if (asset == null) throw new ArgumentNullException(nameof(asset));
            if (!LaneAccepts(lane, asset.kind))
                throw new ArgumentException($"A {asset.kind} asset cannot be placed on the {lane} lane");

            double duration = Math.Max(0, asset.durationSeconds);
            if (asset.kind == MediaKind.Image && duration <= 0) duration = ImageDefaultSeconds;

            doc.media.Add(asset);

            var clip = new TimelineClip
            {
                id = Guid.NewGuid().ToString("N"),
                mediaAssetId = asset.id,
                sourceIn = 0,
                sourceOut = duration
            };

            if (lane == ClipLane.Video)
            {
                doc.videoClips.Add(clip);
                TimelineLayout.LayoutVideo(doc.videoClips);
            }
            else
            {
                // Audio appends after the existing audio, on the first sub-layer that is free there.
                clip.timelineStart = TimelineLayout.LaneEnd(doc.audioClips);
                clip.layerIndex = SubLayers.FirstFreeLayer(doc, clip.timelineStart, clip.TimelineEnd);
                doc.audioClips.Add(clip);
            }
            return clip;
        }
    }
}
