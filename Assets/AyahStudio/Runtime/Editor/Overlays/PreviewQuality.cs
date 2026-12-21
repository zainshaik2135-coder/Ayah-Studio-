using System;

namespace AyahStudio.Editor
{
    /// <summary>
    /// How large the preview's effects are worked out, so a phone that cannot keep up plays smoothly: full size while the
    /// picture stands still, smaller while it moves and the screen frames come too slowly. The export never asks this.
    /// Pure: fed the frame times, unit-tested.
    /// </summary>
    public sealed class PreviewQuality
    {
        private static readonly float[] Scales = { 1f, 0.75f, 0.5f, 0.375f };
        private const float SlowFrame = 0.042f; // the app runs at 30 screens a second: 33 ms
        private const float VerySlowFrame = 0.08f;
        private const float Window = 0.4f;
        private const int WindowFrames = 4, Tries = 2;
        /// <summary>Nothing changed for this long = the picture stands still.</summary>
        public const double Rest = 0.25;

        private readonly int[] _failed = new int[Scales.Length];
        private int _level, _effects, _frames, _slow;
        private float _seconds;
        private double _changedAt = double.NegativeInfinity;

        /// <summary>The size while the picture moves.</summary>
        public float MovingScale => Scales[_level];
        public bool Reduced => _level > 0;

        /// <summary>Once per screen frame. Returns the size to draw at now (1 = full).</summary>
        /// <param name="delta">Seconds the last screen frame took.</param>
        /// <param name="changed">The picture differs from the last frame's.</param>
        /// <param name="effects">Changes with the effects and their settings: another load, so sizes given up are tried again.</param>
        public float Frame(float delta, double now, bool changed, int effects)
        {
            bool moved = now - _changedAt < Rest;
            if (changed)
            {
                _changedAt = now;
                if (!moved)
                {
                    Begin(effects);
                    return MovingScale; // this frame's time belongs to the standing picture
                }
            }
            else if (!moved) return 1f;
            Measure(delta);
            return MovingScale;
        }

        // The picture starts to move: one size up, unless that size already proved too much for these effects.
        private void Begin(int effects)
        {
            _seconds = 0f; _frames = _slow = 0;
            if (effects != _effects)
            {
                _effects = effects;
                Array.Clear(_failed, 0, _failed.Length);
            }
            if (_level > 0 && _failed[_level - 1] < Tries) _level--;
        }

        private void Measure(float delta)
        {
            _seconds += Math.Min(delta, 0.25f); // one long wait (a clip opening) is not a slow phone
            _frames++;
            if (delta > SlowFrame) _slow++;
            if (_seconds < Window || _frames < WindowFrames) return;
            if (_slow * 3 >= _frames * 2 && _level < Scales.Length - 1)
            {
                _failed[_level]++;
                _level++;
                if (_seconds / _frames > VerySlowFrame && _level < Scales.Length - 1) _failed[_level++]++;
            }
            _seconds = 0f; _frames = _slow = 0;
        }
    }
}
