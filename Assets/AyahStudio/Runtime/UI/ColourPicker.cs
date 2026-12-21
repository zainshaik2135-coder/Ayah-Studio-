using System;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;

namespace AyahStudio.UI
{
    /// <summary>
    /// Any colour: a saturation/brightness square, a hue bar and a hex field. Drags report live through
    /// <see cref="Changed"/> ("#RRGGBB"); the host stores it (its own undo bursts keep a drag one step).
    /// </summary>
    public sealed class ColourPicker : VisualElement
    {
        public event Action<string> Changed;

        private const int SvSize = 64;
        private static Texture2D _hueTexture;
        private readonly Texture2D _svTexture;
        private readonly VisualElement _sv, _svKnob, _hue, _hueKnob, _swatch;
        private readonly TextField _hex;
        private float _h, _s, _v;
        private float _builtHue = -1f;
        private int _dragging = -1; // pointer id
        private VisualElement _dragTarget;
        // Drags report at most every 66 ms (15 per second): the host re-lays the captions for each report, so
        // a report per pointer move made the picker lag. The last value always goes out on lift.
        private const long NotifyIntervalMs = 66;
        private bool _notifyPending;
        private IVisualElementScheduledItem _notify;

        public ColourPicker(string hex)
        {
            name = "ColourPicker";
            AddToClassList("cp-root");
            _svTexture = new Texture2D(SvSize, SvSize, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            RegisterCallback<DetachFromPanelEvent>(_ =>
            {
                Flush();
                if (_svTexture != null) UnityEngine.Object.Destroy(_svTexture);
            });
            _notify = schedule.Execute(Flush).Every(NotifyIntervalMs);

            _sv = UIKit.Element("CpSquare", "cp-square", this);
            _sv.style.backgroundImage = new StyleBackground(_svTexture);
            _svKnob = UIKit.Element("Knob", "cp-knob", _sv);
            _svKnob.pickingMode = PickingMode.Ignore;

            _hue = UIKit.Element("CpHue", "cp-hue", this);
            _hue.style.backgroundImage = new StyleBackground(HueTexture());
            _hueKnob = UIKit.Element("Knob", "cp-hue-knob", _hue);
            _hueKnob.pickingMode = PickingMode.Ignore;

            var row = UIKit.Element("CpRow", "cp-row", this);
            _swatch = UIKit.Element("CpSwatch", "cp-swatch", row);
            _hex = new TextField { name = "CpHex", isDelayed = true, maxLength = 7 };
            _hex.AddToClassList("cp-hex");
            _hex.RegisterValueChangedCallback(e =>
            {
                string v = (e.newValue ?? string.Empty).Trim();
                if (!v.StartsWith("#")) v = "#" + v;
                if (CaptionStyleSchema.TryParseColor(v, out var c)) { Set(c); Changed?.Invoke(Hex()); }
                else _hex.SetValueWithoutNotify(Hex());
            });
            row.Add(_hex);

            foreach (var target in new[] { _sv, _hue })
            {
                var t = target;
                t.RegisterCallback<PointerDownEvent>(e => Down(t, e));
                t.RegisterCallback<PointerMoveEvent>(e => Move(t, e));
                t.RegisterCallback<PointerUpEvent>(e => Up(t, e));
                t.RegisterCallback<PointerCancelEvent>(e => Up(t, null));
            }
            _sv.RegisterCallback<GeometryChangedEvent>(_ => PlaceKnobs());
            _hue.RegisterCallback<GeometryChangedEvent>(_ => PlaceKnobs());
            CaptionStyleSchema.TryParseColor(hex, out var start);
            Set(start);
        }

        /// <summary>Shows a colour without reporting it (undo, another source changed it).</summary>
        public void SetHex(string hex)
        {
            if (_dragging != -1 || !CaptionStyleSchema.TryParseColor(hex, out var c)) return;
            if (string.Equals(hex, Hex(), StringComparison.OrdinalIgnoreCase)) return;
            Set(c);
        }

        public string Hex() => CaptionStyleSchema.ToHex(Color.HSVToRGB(_h, _s, _v));

        private void Set(Color c)
        {
            Color.RGBToHSV(c, out float h, out float s, out float v);
            // A grey has no hue: keep the hue the user had, so the square does not jump to red.
            if (s > 0.001f && v > 0.001f) _h = h;
            _s = s; _v = v;
            Refresh();
        }

        private void Refresh()
        {
            if (!Mathf.Approximately(_builtHue, _h)) BuildSquare();
            var c = Color.HSVToRGB(_h, _s, _v);
            _swatch.style.backgroundColor = c;
            _hex.SetValueWithoutNotify(Hex());
            PlaceKnobs();
        }

        private void PlaceKnobs()
        {
            var r = _sv.contentRect;
            if (!float.IsNaN(r.width) && r.width > 0f)
            {
                _svKnob.style.left = _s * r.width;
                _svKnob.style.top = (1f - _v) * r.height;
            }
            var hr = _hue.contentRect;
            if (!float.IsNaN(hr.width) && hr.width > 0f) _hueKnob.style.left = _h * hr.width;
        }

        private void BuildSquare()
        {
            _builtHue = _h;
            var pixels = new Color32[SvSize * SvSize];
            for (int y = 0; y < SvSize; y++)
            for (int x = 0; x < SvSize; x++)
                pixels[y * SvSize + x] = Color.HSVToRGB(_h, x / (SvSize - 1f), y / (SvSize - 1f)); // row 0 = bottom = dark
            _svTexture.SetPixels32(pixels);
            _svTexture.Apply(false);
            _sv.MarkDirtyRepaint();
        }

        private static Texture2D HueTexture()
        {
            if (_hueTexture != null) return _hueTexture;
            const int w = 128;
            _hueTexture = new Texture2D(w, 1, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            for (int x = 0; x < w; x++) _hueTexture.SetPixel(x, 0, Color.HSVToRGB(x / (w - 1f), 1f, 1f));
            _hueTexture.Apply(false);
            return _hueTexture;
        }

        // ---- gestures: the finger stays on the control (the panel's ScrollView never takes it) ----
        private void Down(VisualElement target, PointerDownEvent e)
        {
            // A new touch always starts fresh: a lost lift used to leave the picker ignoring every later touch.
            if (_dragTarget != null && _dragTarget.HasPointerCapture(_dragging)) _dragTarget.ReleasePointer(_dragging);
            _dragging = e.pointerId;
            _dragTarget = target;
            target.CapturePointer(e.pointerId);
            Apply(target, e.localPosition);
            e.StopPropagation();
        }

        private void Move(VisualElement target, PointerMoveEvent e)
        {
            if (e.pointerId != _dragging || target != _dragTarget) return;
            Apply(target, e.localPosition);
            e.StopPropagation();
        }

        private void Up(VisualElement target, PointerUpEvent e)
        {
            if (e != null && e.pointerId != _dragging) return;
            if (_dragTarget != null && _dragTarget.HasPointerCapture(_dragging)) _dragTarget.ReleasePointer(_dragging);
            _dragging = -1;
            _dragTarget = null;
            Flush(); // the final value always goes out
            e?.StopPropagation();
        }

        private void Apply(VisualElement target, Vector2 local)
        {
            var r = target.contentRect;
            if (r.width <= 0f) return;
            float x = Mathf.Clamp01(local.x / r.width), y = Mathf.Clamp01(local.y / r.height);
            if (target == _sv)
            {
                // The corner is hard to hit: next to pure white (or a grey) the finger means exactly that.
                _s = x < 0.05f ? 0f : x;
                _v = y < 0.05f ? 1f : 1f - y;
            }
            else _h = Mathf.Min(x, 0.9999f);
            Refresh(); // the swatch, hex and knobs follow the finger at once
            _notifyPending = true;
        }

        private void Flush()
        {
            if (!_notifyPending) return;
            _notifyPending = false;
            Changed?.Invoke(Hex());
        }
    }
}
