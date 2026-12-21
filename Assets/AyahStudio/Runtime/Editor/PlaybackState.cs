using System;

namespace AyahStudio.Editor
{
    /// <summary>
    /// The single source of truth for timeline time. Every system (picture, sound, playhead,
    /// time readout, ruler) READS its time from here; nothing derives time from a scroll offset.
    ///
    /// Only these may move the clock:
    ///  * <see cref="Tick"/>        - playback ticking (the master clock),
    ///  * <see cref="ScrubTo"/>     - a playhead drag / ruler tap,
    ///  * <see cref="Seek"/>        - an explicit seek (resume, clamp after a trim, ...).
    /// All three clamp to [0, duration] and ignore NaN/infinite input, so a torn layout can never
    /// leak a garbage time into playback. Pure and UI-free: every rule below is unit-tested.
    /// </summary>
    public sealed class PlaybackState
    {
        /// <summary>Closest horizontal zoom the timeline offers, in pixels per second.</summary>
        public const float MinPixelsPerSecond = 8f;

        /// <summary>Widest horizontal zoom the timeline offers, in pixels per second.</summary>
        public const float MaxPixelsPerSecond = 240f;

        /// <summary>The 16 px/s the editor has always opened at.</summary>
        public const float DefaultPixelsPerSecond = 16f;

        /// <summary>Two times closer than this are the same instant; a re-seek would be wasted.</summary>
        public const double Epsilon = 0.0001;

        public PlaybackState()
        {
            PixelsPerSecond = DefaultPixelsPerSecond;
        }

        private double _currentTime;
        private double _duration;
        private float _pixelsPerSecond;
        private bool _isScrubbing;
        // The clock value the listeners have already been told about (see TimeMoved).
        private double _lastReported;

        /// <summary>Current timeline position in seconds, always inside [0, Duration].</summary>
        public double CurrentTime => _currentTime;

        /// <summary>Total project length in seconds. Never negative; NaN/infinite is treated as 0.</summary>
        public double Duration => _duration;

        /// <summary>True while the master clock is advancing (the transport is playing).</summary>
        public bool IsPlaying { get; private set; }

        /// <summary>True from playhead/ruler grab until release: audio is muted and the clock holds.</summary>
        public bool IsScrubbing
        {
            get => _isScrubbing;
            private set
            {
                if (_isScrubbing == value) return;
                _isScrubbing = value;
                ScrubbingChanged?.Invoke();
            }
        }

        /// <summary>Zoom level. Always inside [MinPixelsPerSecond, MaxPixelsPerSecond].</summary>
        public float PixelsPerSecond
        {
            get => _pixelsPerSecond;
            private set => _pixelsPerSecond = Math.Clamp(value, MinPixelsPerSecond, MaxPixelsPerSecond);
        }

        /// <summary>
        /// Raised whenever the time is MOVED (seek, scrub, or a playback tick), with the movement in
        /// seconds: negative for a seek/scrub, the tick's delta while playing. Reporting the move
        /// instead of the new value lets the transport follow the master clock without the clock
        /// ever reading the transport - and without a pending seek being replaced by the same
        /// number a tick later.
        /// </summary>
        public event Action<double> TimeMoved;

        /// <summary>Raised when <see cref="IsScrubbing"/> flips, so the lanes can mute/park audio.</summary>
        public event Action ScrubbingChanged;

        /// <summary>True when the clock is parked at the very end (play must restart from 0).</summary>
        public bool IsAtEnd => _duration > 0 && _currentTime >= _duration - Epsilon;

        /// <summary>
        /// Sets the project length (from the document or the transport). The clock is clamped into
        /// the new range, so a trim can never leave the playhead past the end.
        /// </summary>
        public void SetDuration(double seconds)
        {
            _duration = IsUsable(seconds) && seconds > 0 ? seconds : 0;
            SetTime(_currentTime);
        }

        /// <summary>
        /// An explicit seek: the time jumps. Continuous dragging goes through
        /// <see cref="ScrubTo"/> instead; both clamp identically.
        /// </summary>
        public void Seek(double seconds) => SetTime(seconds);

        /// <summary>A playhead drag / ruler tap.</summary>
        public void ScrubTo(double seconds) => SetTime(seconds);

        /// <summary>
        /// Playback tick: advances the master clock by <paramref name="deltaSeconds"/>.
        /// Does nothing while scrubbing (a finger owns the position) or when the clock is not
        /// moving. Returns true when the clock has reached the duration, so the caller can flip
        /// the transport to paused exactly once.
        /// </summary>
        public bool Tick(double deltaSeconds)
        {
            if (_isScrubbing || !IsPlaying) return false;
            if (IsUsable(deltaSeconds) && deltaSeconds > 0)
            {
                double next = Math.Min(_currentTime + deltaSeconds, _duration);
                if (next - _currentTime > Epsilon)
                {
                    _currentTime = next;
                    TimeMoved?.Invoke(next - _lastReported);
                    _lastReported = next;
                }
            }
            return _duration > 0 && _currentTime >= _duration - Epsilon;
        }

        /// <summary>Play/pause flag from the transport. Pausing never moves the clock.</summary>
        public void SetPlaying(bool playing) => IsPlaying = playing;

        public void BeginScrub() => IsScrubbing = true;

        public void EndScrub() => IsScrubbing = false;

        public void SetPixelsPerSecond(float pixelsPerSecond)
        {
            if (!IsUsable(pixelsPerSecond) || pixelsPerSecond <= 0f) return;
            PixelsPerSecond = pixelsPerSecond;
        }

        /// <summary>Back to the start for a freshly opened project.</summary>
        public void Reset()
        {
            IsScrubbing = false;
            IsPlaying = false;
            PixelsPerSecond = DefaultPixelsPerSecond;
            SetTime(0);
        }

        private void SetTime(double seconds)
        {
            if (!IsUsable(seconds)) return;
            double clamped = Math.Clamp(seconds, 0, _duration);
            if (Math.Abs(clamped - _currentTime) <= Epsilon) return;
            _currentTime = clamped;
            _lastReported = clamped;
            TimeMoved?.Invoke(-1d);
        }

        private static bool IsUsable(double value) => !double.IsNaN(value) && !double.IsInfinity(value);
    }
}
