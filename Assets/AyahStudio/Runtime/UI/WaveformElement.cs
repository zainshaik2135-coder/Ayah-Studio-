using System;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Media;

namespace AyahStudio.UI
{
    /// <summary>
    /// Draws real audio peaks for the trimmed part of a clip. The element spans the clip's width, so the
    /// source window maps to it directly and zoom needs no state: it only repaints on a size change.
    /// Until peaks arrive (or when decoding fails) it draws nothing.
    /// </summary>
    public sealed class WaveformElement : VisualElement
    {
        private const int MaxBars = 2500;
        private TimelineThumbnails.Peaks _peaks;
        private double _sourceIn;
        private double _duration;

        public WaveformElement()
        {
            pickingMode = PickingMode.Ignore;
            style.position = Position.Absolute;
            style.left = 0; style.right = 0; style.top = 0; style.bottom = 0;
            generateVisualContent += OnGenerate;
            RegisterCallback<GeometryChangedEvent>(_ => MarkDirtyRepaint());
        }

        public void Set(TimelineThumbnails.Peaks peaks, double sourceIn, double duration)
        {
            _peaks = peaks;
            _sourceIn = sourceIn;
            _duration = duration;
            MarkDirtyRepaint();
        }

        /// <summary>Live trim: same peaks, new source window.</summary>
        public void SetWindow(double sourceIn, double duration)
        {
            _sourceIn = sourceIn;
            _duration = duration;
            MarkDirtyRepaint();
        }

        private void OnGenerate(MeshGenerationContext mgc)
        {
            if (_peaks == null || _peaks.Values == null || _peaks.Values.Length == 0 || _duration <= 0.0) return;
            float w = contentRect.width, h = contentRect.height;
            if (w < 2f || h < 4f) return;

            float step = Mathf.Max(2f, w / MaxBars);
            float mid = h * 0.5f, maxHalf = h * 0.5f - 2f;
            var p = mgc.painter2D;
            p.lineWidth = Mathf.Max(1f, step * 0.6f);
            p.strokeColor = new Color(0.72f, 0.82f, 0.92f, 0.95f);
            p.lineCap = LineCap.Butt;
            p.BeginPath();
            int n = _peaks.Values.Length;
            double bucketsPerSecond = n / Math.Max(0.001, _peaks.Seconds);
            for (float x = step * 0.5f; x < w; x += step)
            {
                double t0 = _sourceIn + (x - step * 0.5f) / w * _duration;
                double t1 = _sourceIn + (x + step * 0.5f) / w * _duration;
                int a = Mathf.Clamp((int)(t0 * bucketsPerSecond), 0, n - 1);
                int b = Mathf.Clamp((int)(t1 * bucketsPerSecond), a, n - 1);
                float peak = 0f;
                for (int i = a; i <= b; i++) peak = Mathf.Max(peak, _peaks.Values[i]);
                float half = Mathf.Max(1f, Mathf.Sqrt(peak) * maxHalf); // sqrt lifts quiet passages
                p.MoveTo(new Vector2(x, mid - half));
                p.LineTo(new Vector2(x, mid + half));
            }
            p.Stroke();
        }
    }
}
