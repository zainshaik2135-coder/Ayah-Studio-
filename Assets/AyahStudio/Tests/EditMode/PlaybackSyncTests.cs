using NUnit.Framework;
using AyahStudio.Media.Playback;

namespace AyahStudio.Tests.EditMode
{
    /// <summary>
    /// Locks down the picture/sound alignment rules that both lane backends rely on. These are
    /// the guards that stop the \"scroll the timeline, then press play, and the sound is 2-3 s
    /// away from the picture\" defect from coming back.
    /// </summary>
    public class PlaybackSyncTests
    {
        // A 2-3 s offset is the reported bug; it must always be seen as desynchronised.
        [TestCase(2.0)]
        [TestCase(3.0)]
        [TestCase(-2.5)]
        public void AudioIsDesynced_MultiSecondOffset_IsDetected(double offset)
        {
            Assert.IsTrue(PlaybackSync.AudioIsDesynced(40.0 + offset, 40.0));
        }

        [Test]
        public void AudioIsDesynced_InsideSyncWindow_IsAccepted()
        {
            Assert.IsFalse(PlaybackSync.AudioIsDesynced(40.05, 40.0));
            Assert.IsFalse(PlaybackSync.AudioIsDesynced(39.95, 40.0));
            Assert.IsFalse(PlaybackSync.AudioIsDesynced(40.0, 40.0));
        }

        [Test]
        public void AudioIsDesynced_JustOutsideWindow_IsDetected()
        {
            Assert.IsTrue(PlaybackSync.AudioIsDesynced(40.2, 40.0));
            Assert.IsTrue(PlaybackSync.AudioIsDesynced(39.8, 40.0));
        }

        // The old 0.25 s window accepted this offset, which players can see and hear.
        [Test]
        public void AudioIsDesynced_OffsetTheOldQuarterSecondWindowAllowed_IsNowRepaired()
        {
            Assert.IsTrue(PlaybackSync.AudioIsDesynced(40.18, 40.0));
        }

        [Test]
        public void AudioIsDesynced_UnknownPosition_IsNeverASyncFailure()
        {
            // -1 = lane reports nothing; 0.0001 = "player has not started" placeholder.
            Assert.IsFalse(PlaybackSync.AudioIsDesynced(-1, 12.0));
            Assert.IsFalse(PlaybackSync.AudioIsDesynced(0.0, 12.0));
            Assert.IsFalse(PlaybackSync.AudioIsDesynced(0.0001, 12.0));
        }

        [Test]
        public void AudioNeedsSnap_UnknownPosition_RequestsASnap()
        {
            Assert.IsTrue(PlaybackSync.AudioNeedsSnap(-1, 12.0));
            Assert.IsTrue(PlaybackSync.AudioNeedsSnap(0.0, 12.0));
        }

        [Test]
        public void AudioNeedsSnap_ZeroIsAValidPosition_WhenExpectedIsZero()
        {
            Assert.IsFalse(PlaybackSync.AudioNeedsSnap(0.0, 0.0));
        }

        [Test]
        public void AudioNeedsSnap_InSync_DoesNotSnap()
        {
            Assert.IsFalse(PlaybackSync.AudioNeedsSnap(12.0, 12.03));
            Assert.IsTrue(PlaybackSync.AudioNeedsSnap(14.0, 12.0));
        }

        [Test]
        public void VideoHasLanded_ToleratesOneFrameButNotASecond()
        {
            Assert.IsTrue(PlaybackSync.VideoHasLanded(30.05, 30.0));
            Assert.IsFalse(PlaybackSync.VideoHasLanded(30.4, 30.0));
            Assert.IsFalse(PlaybackSync.VideoHasLanded(32.0, 30.0));
        }

        [Test]
        public void ShouldCommandSeek_SettledPosition_IsNotReCommanded()
        {
            Assert.IsFalse(PlaybackSync.ShouldCommandSeek(30.0, 30.05, 30.0, 10.0, 0.25, 1.5));
        }

        [Test]
        public void ShouldCommandSeek_DriftedPosition_IsCommanded()
        {
            Assert.IsTrue(PlaybackSync.ShouldCommandSeek(30.0, 32.0, 30.0, 10.0, 0.25, 1.5));
        }

        // The ping-pong guard: a player that never reports a position must not be re-seeked to the
        // same target every frame, which is what held the transport clock forever.
        [Test]
        public void ShouldCommandSeek_SameTargetStillSettling_IsNotReCommanded()
        {
            Assert.IsFalse(PlaybackSync.ShouldCommandSeek(0.0, 2.5, 2.5, 0.2, 0.25, 1.5));
        }

        [Test]
        public void ShouldCommandSeek_SameTargetAfterGuardWindow_IsCommandedAgain()
        {
            Assert.IsTrue(PlaybackSync.ShouldCommandSeek(0.0, 2.5, 2.5, 2.0, 0.25, 1.5));
        }

        [Test]
        public void ShouldCommandSeek_NewTargetWhileSettling_IsCommanded()
        {
            Assert.IsTrue(PlaybackSync.ShouldCommandSeek(0.0, 9.0, 2.5, 0.1, 0.25, 1.5));
        }
    }
}
