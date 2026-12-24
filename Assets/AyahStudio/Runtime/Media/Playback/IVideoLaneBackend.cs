using System;
using UnityEngine;
using UnityEngine.Video;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// The video lane behind TimelinePlayer. Windows editor runs the Unity VideoPlayer;
    /// Android runs the native MediaCodec lane. Clock ownership stays with the transport:
    /// Drive is called every frame with the expected source time and returns false while
    /// the lane is not producing (preparing), so the clock holds exactly like before.
    /// </summary>
    public interface IVideoLaneBackend : IDisposable
    {
        /// <summary>Opens and starts preparing; the first Drive calls return false.</summary>
        void Open(string absolutePath);

        /// <summary>Releases every decoder/audio resource. Safe when closed; idempotent.</summary>
        void Close();

        /// <summary>
        /// Warms a standby for the clip that is about to be needed, WITHOUT disturbing the
        /// clip that is currently playing. Crossing a clip boundary then costs no prepare
        /// pause. Backends that cannot prefetch may leave this as a no-op - Open() is then
        /// the only way in, exactly as before.
        /// </summary>
        void Prepare(string absolutePath);

        /// <summary>
        /// True when the standby clip is open and producing frames, so promoting it will
        /// not stall the transport. False when nothing is warm or the device refused it.
        /// </summary>
        bool HasStandby { get; }

        /// <summary>
        /// Makes the warm clip the active one. Returns false when there is no usable
        /// standby, in which case the caller must fall back to Open().
        /// </summary>
        bool PromoteStandby(string absolutePath);

        /// <summary>
        /// Parks the warm standby on <paramref name="sourceSeconds"/> (the next clip's first frame)
        /// so the boundary swap needs no seek. No-op for backends without prefetch.
        /// </summary>
        void PrimeStandby(string absolutePath, double sourceSeconds) { }

        /// <summary>
        /// Gapless boundary swap: promotes a primed standby that is already on its first frame and
        /// starts it playing without a seek or a clock hold. False when it is not primed; the
        /// caller then uses <see cref="PromoteStandby"/> / Open as before.
        /// </summary>
        bool PromoteStandbyPlaying(string absolutePath, double sourceSeconds) => false;

        /// <summary>Discards any standby so no decoder is left holding a codec slot.</summary>
        void ClearStandby();

        /// <summary>
        /// Releases a seek the transport has stopped waiting for, so the next target is issued
        /// instead of being swallowed behind a seek the device never confirmed. Idempotent.
        /// </summary>
        void ClearSeekHold();

        /// <summary>
        /// One transport tick: applies pending play/pause edges, keeps the lane within the
        /// resync tolerance of expectedSourceTime, uploads the latest frame to the output.
        /// True when the lane is ready (clock may advance).
        /// </summary>
        bool Drive(bool playing, double expectedSourceTime);

        /// <summary>
        /// Commands a seek to <paramref name="sourceSeconds"/> on the next Drive, whatever the lane
        /// is currently doing. Only user-caused positions arrive here (scrub preview, release, play
        /// edge) - never per-frame drift repair - so a backend may honour it even while playing.
        /// The default does nothing: Drive's own target is already the requested position, so a
        /// backend that needs no special handling keeps converging on it within the resync
        /// tolerance.
        /// </summary>
        void Seek(double seconds) { }

        /// <summary>Playback speed for frames and the clip's own sound (1 = normal).</summary>
        void SetRate(float rate) { }

        /// <summary>The playing clip's own sound level, 0..1 (clip volume / mute).</summary>
        void SetVolume(float volume) { }

        /// <summary>Current decoded position in seconds (0 when unknown).</summary>
        double PositionSeconds { get; }

        /// <summary>Changes whenever a new picture went into the output. A backend that cannot tell counts every screen frame.</summary>
        int PicturesDrawn => UnityEngine.Time.frameCount;

        /// <summary>Receives the transport's output RT; null detaches before destruction.</summary>
        void SetOutput(RenderTexture output);
    }

    public static class VideoLaneBackendFactory
    {
        public static IVideoLaneBackend Create(VideoPlayer video, AudioSource videoAudio)
        {
            if (Application.platform == RuntimePlatform.Android)
                return new AndroidSurfaceVideoLane();
            return new UnityVideoLane(video, videoAudio);
        }
    }
}
