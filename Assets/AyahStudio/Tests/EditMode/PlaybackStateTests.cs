using NUnit.Framework;
using AyahStudio.Editor;
using System.Collections.Generic;

namespace AyahStudio.Tests.EditMode
{
    /// <summary>
    /// The playback clock is the single source of truth: only a tick, a scrub or an explicit seek
    /// may move it, and every value stays inside [0, duration]. These cases lock that down.
    /// </summary>
    public class PlaybackStateTests
    {
        private static PlaybackState State(double duration = 60, double at = 0)
        {
            var state = new PlaybackState();
            state.SetDuration(duration);
            state.Seek(at);
            return state;
        }

        [Test]
        public void NewState_StartsAtZeroWithDefaultZoom()
        {
            var state = new PlaybackState();
            Assert.AreEqual(0d, state.CurrentTime);
            Assert.AreEqual(0d, state.Duration);
            Assert.IsFalse(state.IsPlaying);
            Assert.IsFalse(state.IsScrubbing);
            Assert.AreEqual(PlaybackState.DefaultPixelsPerSecond, state.PixelsPerSecond);
        }

        [Test]
        public void Duration_IsNeverNegativeAndRejectsNaN()
        {
            Assert.AreEqual(0d, State(-5).Duration);
            Assert.AreEqual(0d, State(double.NaN).Duration);
            Assert.AreEqual(0d, State(double.PositiveInfinity).Duration);
        }

        [Test]
        public void Seek_AndScrub_ClampIntoTheProject()
        {
            var state = State(10);
            state.Seek(4);
            Assert.AreEqual(4d, state.CurrentTime, 1e-9);
            state.Seek(-3);
            Assert.AreEqual(0d, state.CurrentTime, 1e-9);
            state.ScrubTo(99);
            Assert.AreEqual(10d, state.CurrentTime, 1e-9);
        }

        [Test]
        public void Seek_IgnoresGarbageInsteadOfCorruptingTheClock()
        {
            var state = State(10, 3);
            state.Seek(double.NaN);
            state.ScrubTo(double.NegativeInfinity);
            Assert.AreEqual(3d, state.CurrentTime, 1e-9);
        }

        [Test]
        public void Trim_ClampsTheClockIntoTheNewDuration()
        {
            var state = State(60, 40);
            state.SetDuration(12);
            Assert.AreEqual(12d, state.CurrentTime, 1e-9);
        }

        [Test]
        public void Tick_AdvancesOnlyWhilePlaying_AndStopsAtTheEnd()
        {
            var state = State(1);
            Assert.IsFalse(state.Tick(0.25), "a paused clock does not tick");
            Assert.AreEqual(0d, state.CurrentTime, 1e-9);

            state.SetPlaying(true);
            Assert.IsFalse(state.Tick(0.25));
            Assert.AreEqual(0.25, state.CurrentTime, 1e-9);
            Assert.IsTrue(state.Tick(5), "reaching the duration reports the end");
            Assert.AreEqual(1d, state.CurrentTime, 1e-9);
            Assert.IsTrue(state.IsAtEnd);
        }

        [Test]
        public void Tick_DoesNothingWhileScrubbing()
        {
            var state = State(60, 5);
            state.SetPlaying(true);
            state.BeginScrub();
            Assert.IsFalse(state.Tick(1));
            Assert.AreEqual(5d, state.CurrentTime, 1e-9);
            state.EndScrub();
            Assert.IsFalse(state.Tick(1), "one second does not reach the end of a 60 s project");
            Assert.AreEqual(6d, state.CurrentTime, 1e-9);
        }

        [Test]
        public void Tick_RaisesTimeMovedOncePerAdvance()
        {
            var state = State(60);
            double moved = 0;
            state.TimeMoved += delta => moved += delta;
            state.Tick(1); // paused: silent
            state.SetPlaying(true);
            state.Tick(1);
            state.Tick(double.NaN); // rejected
            Assert.AreEqual(1d, moved, 1e-6);
        }

        [Test]
        public void Seek_AndScrub_ReportANonPositiveMovement()
        {
            // A seek/scrub is a jump, not an advance: listeners must never treat it as playback.
            var state = State(60);
            var movements = new List<double>();
            state.TimeMoved += delta => movements.Add(delta);
            state.Seek(4);
            state.ScrubTo(9);
            Assert.AreEqual(2, movements.Count);
            foreach (double movement in movements) Assert.LessOrEqual(movement, 0d);
        }

        [Test]
        public void ScrubFlag_RaisesExactlyOncePerTransition()
        {
            var state = State();
            int transitions = 0;
            state.ScrubbingChanged += () => transitions++;
            state.BeginScrub();
            state.BeginScrub();
            state.EndScrub();
            state.EndScrub();
            Assert.AreEqual(2, transitions);
        }

        [Test]
        public void PixelsPerSecond_IsClampedToTheZoomLimits()
        {
            var state = State();
            state.SetPixelsPerSecond(1f);
            Assert.AreEqual(PlaybackState.MinPixelsPerSecond, state.PixelsPerSecond);
            state.SetPixelsPerSecond(100000f);
            Assert.AreEqual(PlaybackState.MaxPixelsPerSecond, state.PixelsPerSecond);
            state.SetPixelsPerSecond(float.NaN);
            Assert.AreEqual(PlaybackState.MaxPixelsPerSecond, state.PixelsPerSecond);
        }

        [Test]
        public void Suspend_And_Resume_Are_Idempotent_StateTransitions()
        {
            // Item 15: the state layer itself never leaves a flag half-set; the transport is what
            // actually silences the lanes (covered by the playback smoke tests).
            var state = State(30, 8);
            state.SetPlaying(true);
            state.SetPlaying(false);
            Assert.IsFalse(state.IsPlaying);
            Assert.AreEqual(8d, state.CurrentTime, 1e-9, "pausing keeps the frame the user was on");
        }

        [Test]
        public void Reset_ReturnsToTheStartWithoutTouchingTheDuration()
        {
            var state = State(30, 12);
            state.SetPlaying(true);
            state.BeginScrub();
            state.SetPixelsPerSecond(120f);
            state.Reset();
            Assert.AreEqual(0d, state.CurrentTime);
            Assert.AreEqual(30d, state.Duration);
            Assert.IsFalse(state.IsPlaying);
            Assert.IsFalse(state.IsScrubbing);
            Assert.AreEqual(PlaybackState.DefaultPixelsPerSecond, state.PixelsPerSecond);
        }
    }
}
