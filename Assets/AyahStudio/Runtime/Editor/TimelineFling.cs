using System;
using System.Collections.Generic;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Fling ("glide after the finger lifts") for both timelines, in pixels. The finger's speed is read
    /// from the last <see cref="SampleWindow"/> seconds of positions; after the lift the speed decays
    /// exponentially (distance = v0 / <see cref="Decay"/>; a fast flick glides ~1.5 s) and stops under
    /// <see cref="StopSpeed"/>. Pure: the caller owns the clock, the position and the clamping.
    /// </summary>
    public sealed class TimelineFling
    {
        public const float SampleWindow = 0.08f;   // s of finger history used for the lift speed
        public const float MinStartSpeed = 250f;   // px/s: slower lifts do not glide
        public const float StopSpeed = 18f;        // px/s: the glide ends below this
        public const float Decay = 3.2f;           // 1/s
        public const float MaxSpeed = 9000f;       // px/s: a glitchy sample never throws the view away

        private readonly List<(float t, float x)> _samples = new List<(float, float)>();

        /// <summary>Current speed in px/s (sign = direction of the position).</summary>
        public float Velocity { get; private set; }
        public bool Active { get; private set; }

        /// <summary>A finger position (any monotonic clock in seconds). Old samples are dropped.</summary>
        public void AddSample(float time, float position)
        {
            _samples.Add((time, position));
            while (_samples.Count > 2 && time - _samples[0].t > SampleWindow * 3f) _samples.RemoveAt(0);
        }

        public void ClearSamples() => _samples.Clear();

        /// <summary>
        /// The finger lifted at <paramref name="now"/>: start gliding when it was moving fast enough over
        /// the last <see cref="SampleWindow"/>. A finger that stopped before lifting does not glide.
        /// </summary>
        public bool TryStart(float now)
        {
            Stop();
            int first = -1;
            for (int i = 0; i < _samples.Count; i++)
                if (now - _samples[i].t <= SampleWindow) { first = i; break; }
            if (first < 0 || first >= _samples.Count - 1) { _samples.Clear(); return false; }
            var a = _samples[first];
            var b = _samples[_samples.Count - 1];
            float dt = Math.Max(0.008f, b.t - a.t);
            float v = (b.x - a.x) / dt;
            _samples.Clear();
            if (Math.Abs(v) < MinStartSpeed || float.IsNaN(v)) return false;
            Velocity = Math.Max(-MaxSpeed, Math.Min(MaxSpeed, v));
            Active = true;
            return true;
        }

        /// <summary>Advances the glide by <paramref name="dt"/> seconds; returns the distance moved (px).</summary>
        public float Step(float dt)
        {
            if (!Active) return 0f;
            dt = Math.Max(0f, Math.Min(0.05f, dt)); // a hitch never jumps the view
            // Exact integral of v0*e^(-k t) over the step, so the glide is frame-rate independent.
            float decay = (float)Math.Exp(-Decay * dt);
            float moved = Velocity * (1f - decay) / Decay;
            Velocity *= decay;
            if (Math.Abs(Velocity) < StopSpeed) Stop();
            return moved;
        }

        public void Stop()
        {
            Active = false;
            Velocity = 0f;
        }
    }
}
