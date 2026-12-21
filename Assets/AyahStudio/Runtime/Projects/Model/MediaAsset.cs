using System;

namespace AyahStudio.Projects
{
    public enum MediaKind
    {
        Video = 0,
        Audio = 1,
        Image = 2
    }

    /// <summary>
    /// A media file owned by the project. Duration is probed from the file, never guessed.
    /// fileName is relative to the project's media directory.
    /// </summary>
    [Serializable]
    public class MediaAsset
    {
        public string id;
        public string fileName;
        /// <summary>
        /// A playback copy made at import when the phone or Unity cannot read the original directly (e.g. an
        /// m4a/flac/opus turned into 48 kHz WAV). Empty = play the original. Same media directory.
        /// </summary>
        public string playbackFileName;
        public MediaKind kind;
        public double durationSeconds;
        public long fileSizeBytes;

        /// <summary>
        /// Pixel dimensions as reported by the decoder. 0 when the probe could not
        /// determine them (older projects, audio files). The project's canvas ratio is
        /// derived from these, so they are stored rather than re-probed on every open.
        /// </summary>
        public int pixelWidth;
        public int pixelHeight;

        public bool IsImage => kind == MediaKind.Image;

        /// <summary>The file playback, thumbnails, waveforms and export read: the copy when there is one.</summary>
        public string PlaybackFile => string.IsNullOrEmpty(playbackFileName) ? fileName : playbackFileName;

        /// <summary>True when real pixel dimensions are known for this asset.</summary>
        public bool HasPixelSize => pixelWidth > 1 && pixelHeight > 1;

        /// <summary>Width divided by height, or 0 when the size is unknown.</summary>
        public float PixelAspect => HasPixelSize ? (float)pixelWidth / pixelHeight : 0f;
    }
}
