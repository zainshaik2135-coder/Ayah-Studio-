using System;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// Pure picture/sound alignment rules shared by the video lane backends and locked down by
    /// the EditMode tests. Both lanes are always anchored to the transport clock, so every rule
    /// here is a comparison of a measured media position against the expected source time.
    /// </summary>
    public static class PlaybackSync
    {
        /// <summary>
        /// Worst offset tolerated while playing before the audio is re-anchored (about two video
        /// frames at 60 Hz, below the ~0.1 s lip-sync perceptibility threshold). The previous
        /// 0.25 s window let a visibly out-of-sync soundtrack through.
        /// </summary>
        public const double AudioSyncWindowSeconds = 0.12;

        /// <summary>
        /// How close the picture must have landed to a seek target before the transport releases
        /// its clock hold. Much tighter than the drift window: releasing early is exactly how a
        /// multi-second picture/sound offset could survive a scrub.
        /// </summary>
        public const double VideoLandToleranceSeconds = 0.10;

        /// <summary>
        /// Positions below this are the platform's "player has not started yet" placeholder, not
        /// a real position. 0 itself is legitimate (start of a clip), so the test is not &gt;= 0.
        /// </summary>
        public const double AudioUnknownBelowSeconds = 0.0005;

        /// <summary>
        /// True when the audio must be re-anchored because it is outside the audible sync window.
        /// One comparison covers every case: an in-sync position (including a legitimate 0 at the
        /// start of a clip) never snaps, and a position the platform reports as "not started"
        /// (&lt; 0, or a stale 0) is out of the window and does.
        /// </summary>
        public static bool AudioNeedsSnap(double audioSeconds, double expectedSeconds)
        {
            return Math.Abs(audioSeconds - expectedSeconds) > AudioSyncWindowSeconds;
        }

        /// <summary>
        /// True only with a REAL measurement: an unknown position must never be reported as
        /// desynchronised, or a lane that has not started yet would be re-seeked forever.
        /// </summary>
        public static bool AudioIsDesynced(double audioSeconds, double expectedSeconds)
        {
            if (audioSeconds < AudioUnknownBelowSeconds) return false;
            return Math.Abs(audioSeconds - expectedSeconds) > AudioSyncWindowSeconds;
        }

        /// <summary>True when the picture has reached the seek target closely enough to trust.</summary>
        public static bool VideoHasLanded(double measuredSeconds, double targetSeconds)
        {
            return Math.Abs(measuredSeconds - targetSeconds) <= VideoLandToleranceSeconds;
        }

        /// <summary>
        /// Guards against a seek/re-seek ping-pong: a target we have only just commanded must not
        /// be commanded again while it is still settling. Some players never report a position,
        /// and without this the transport would hold the clock forever.
        /// </summary>
        public static bool ShouldCommandSeek(double measuredSeconds, double expectedSeconds,
            double lastTargetSeconds, double secondsSinceLastSeek, double driftToleranceSeconds,
            double reseekGuardSeconds)
        {
            if (Math.Abs(measuredSeconds - expectedSeconds) <= driftToleranceSeconds) return false;
            bool sameAsLastCommand = Math.Abs(expectedSeconds - lastTargetSeconds) <= VideoLandToleranceSeconds;
            return !(sameAsLastCommand && secondsSinceLastSeek < reseekGuardSeconds);
        }
    }
}
