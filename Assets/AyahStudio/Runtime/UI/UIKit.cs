using System;
using UnityEngine;
using UnityEngine.UIElements;

namespace AyahStudio.UI
{
    public static class UIKit
    {
        public static VisualElement Element(string name, string classes, VisualElement parent = null)
        {
            var element = new VisualElement { name = name };
            Classes(element, classes);
            parent?.Add(element);
            return element;
        }

        public static void Classes(VisualElement element, string classes)
        {
            foreach (string value in classes.Split(' '))
                if (value.Length > 0) element.AddToClassList(value);
        }

        public static Label Text(string text, string classes, VisualElement parent = null)
        {
            var label = new Label(text) { enableRichText = false, pickingMode = PickingMode.Ignore };
            Classes(label, classes);
            parent?.Add(label);
            return label;
        }

        public static Button Button(string label, Action action, string classes = "", string icon = null)
        {
            var button = new Button(action) { tooltip = label };
            Classes(button, "button " + classes);
            if (icon != null) button.Add(Icon(icon));
            Text(label, "button-label", button);
            return button;
        }

        public static Button IconButton(string label, string icon, Action action)
        {
            var button = new Button(action) { tooltip = label };
            Classes(button, "button icon-button");
            button.Add(Icon(icon));
            return button;
        }

        public static VisualElement Icon(string name) => new LineIcon(name);

        public static ScrollView Scroll(string name, string classes, ScrollViewMode mode = ScrollViewMode.Vertical)
        {
            var scroll = new ScrollView(mode) { name = name };
            scroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
            scroll.verticalScrollerVisibility = mode == ScrollViewMode.Horizontal
                ? ScrollerVisibility.Hidden : ScrollerVisibility.Auto;
            Classes(scroll, classes);
            return scroll;
        }

        public static void Notice(VisualElement screen, string title, string message)
        {
            // One modal per screen: stacking would let the later one capture and later
            // restore the disabled states the first applied, permanently disabling the UI.
            if (_openModals.TryGetValue(screen, out var stacking))
            {
                // A locked modal (export running) is never closed by a notice: it shows after.
                if (stacking.Locked) { stacking.AfterClose += () => Notice(screen, title, message); return; }
                stacking.Close();
            }

            var modal = new Modal(screen, title);
            Text(message, "body muted modal-description", modal.Content);
            modal.Actions.Add(Button("Got it", modal.Close, "primary"));
            modal.FocusFirst();
        }

        /// <summary>A sheet or notice is open: a notice nobody asked for waits, it would close it.</summary>
        public static bool ModalOpen(VisualElement screen) => _openModals.ContainsKey(screen);

        private static readonly System.Collections.Generic.Dictionary<VisualElement, Modal> _openModals =
            new System.Collections.Generic.Dictionary<VisualElement, Modal>();

        public sealed class Modal
        {
            public VisualElement Content { get; }
            public VisualElement Actions { get; }
            private readonly VisualElement _overlay;
            private readonly VisualElement _screen;
            private readonly VisualElement _previousFocus;
            private readonly VisualElement[] _background;
            private readonly bool[] _enabled;
            private bool _closed;

            /// <summary>No close button, Escape/back ignored: only the modal's own actions end it.</summary>
            public bool Locked { get; }
            public event System.Action AfterClose;

            public Modal(VisualElement screen, string title, bool locked = false)
            {
                Locked = locked;
                _screen = screen;
                _openModals[screen] = this;
                _previousFocus = screen.panel?.focusController.focusedElement as VisualElement;
                _background = new VisualElement[screen.childCount];
                _enabled = new bool[_background.Length];
                for (int i = 0; i < _background.Length; i++)
                {
                    _background[i] = screen[i];
                    _enabled[i] = screen[i].enabledSelf;
                    screen[i].SetEnabled(false);
                }
                _overlay = Element("ModalOverlay", "modal-overlay", screen);
                _overlay.focusable = true;
                var panel = Element("Modal", "modal", _overlay);
                var header = Element("ModalHeader", "modal-header", panel);
                Text(title, "modal-title", header);
                if (!locked) header.Add(IconButton("Close dialog", "close", Close));
                var scroll = Scroll("ModalScroll", "modal-scroll");
                panel.Add(scroll);
                Content = Element("ModalContent", "modal-content", scroll);
                Actions = Element("ModalActions", "modal-actions", panel);
                _overlay.RegisterCallback<KeyDownEvent>(evt =>
                {
                    if (evt.keyCode != KeyCode.Escape) return;
                    if (!Locked) Close();
                    evt.StopPropagation();
                });
            }

            public void FocusFirst()
            {
                _overlay.schedule.Execute(() =>
                {
                    if (_closed) return;
                    var input = Content.Q<TextField>();
                    if (input != null) input.Focus();
                    else Actions.Q<Button>()?.Focus();
                });
            }

            public void Close()
            {
                if (_closed) return;
                _closed = true;
                if (_openModals.TryGetValue(_screen, out var current) && ReferenceEquals(current, this))
                    _openModals.Remove(_screen);
                _overlay.RemoveFromHierarchy();
                for (int i = 0; i < _background.Length; i++)
                    _background[i].SetEnabled(_enabled[i]);
                if (_screen.panel != null && _previousFocus?.panel == _screen.panel)
                    _previousFocus.Focus();
                var after = AfterClose;
                AfterClose = null;
                after?.Invoke();
            }
        }

        private sealed class LineIcon : VisualElement
        {
            private readonly string _kind;

            public LineIcon(string kind)
            {
                _kind = kind;
                AddToClassList("line-icon");
                pickingMode = PickingMode.Ignore;
                generateVisualContent += Draw;
            }

            private void Draw(MeshGenerationContext context)
            {
                var painter = context.painter2D;
                painter.strokeColor = resolvedStyle.color;
                painter.fillColor = resolvedStyle.color;
                painter.lineCap = LineCap.Round;
                painter.lineJoin = LineJoin.Round;
                float scale = Mathf.Min(contentRect.width, contentRect.height) / 24f;
                // The line follows the icon's size, so small icons are not heavier than large ones.
                painter.lineWidth = Mathf.Clamp(1.8f * scale, 1.1f, 2f);
                Vector2 origin = contentRect.center - Vector2.one * (12f * scale);
                Vector2 At(float x, float y) => origin + new Vector2(x, y) * scale;
                void Path(params float[] points)
                {
                    painter.BeginPath();
                    painter.MoveTo(At(points[0], points[1]));
                    for (int i = 2; i < points.Length; i += 2) painter.LineTo(At(points[i], points[i + 1]));
                    painter.Stroke();
                }
                // Open line with rounded corners.
                void Bend(float radius, params float[] points)
                {
                    painter.BeginPath();
                    painter.MoveTo(At(points[0], points[1]));
                    for (int i = 2; i < points.Length - 2; i += 2)
                        painter.ArcTo(At(points[i], points[i + 1]), At(points[i + 2], points[i + 3]), radius * scale);
                    painter.LineTo(At(points[points.Length - 2], points[points.Length - 1]));
                    painter.Stroke();
                }
                // Closed outline with rounded corners (starts in the middle of its last side).
                void Outline(float radius, float[] points)
                {
                    int n = points.Length;
                    painter.BeginPath();
                    painter.MoveTo(At((points[n - 2] + points[0]) / 2f, (points[n - 1] + points[1]) / 2f));
                    for (int i = 0; i < n; i += 2)
                        painter.ArcTo(At(points[i], points[i + 1]), At(points[(i + 2) % n], points[(i + 3) % n]), radius * scale);
                    painter.ClosePath();
                }
                void Shape(float radius, params float[] points) { Outline(radius, points); painter.Stroke(); }
                // The stroke over the fill gives the solid shape its smooth edge.
                void Solid(float radius, params float[] points)
                {
                    float line = painter.lineWidth;
                    painter.lineWidth = 1f;
                    Outline(radius, points);
                    painter.Fill();
                    Outline(radius, points);
                    painter.Stroke();
                    painter.lineWidth = line;
                }
                void Box(float x, float y, float w, float h) => Shape(2.4f, x, y, x + w, y, x + w, y + h, x, y + h);
                void Ring(float x, float y, float r)
                {
                    painter.BeginPath();
                    painter.Arc(At(x, y), r * scale, 0f, 360f);
                    painter.ClosePath();
                    painter.Stroke();
                }
                void Dot(float x, float y) => Path(x, y - 0.1f, x, y + 0.1f);
                switch (_kind)
                {
                    case "plus": Path(12, 5, 12, 19); Path(5, 12, 19, 12); break;
                    case "back": Path(14.5f, 5.5f, 8, 12, 14.5f, 18.5f); break;
                    case "next": Path(9.5f, 5.5f, 16, 12, 9.5f, 18.5f); break;
                    case "minus": Path(5, 12, 19, 12); break;
                    case "swap": Path(4, 8, 19, 8); Path(15, 4, 19, 8, 15, 12); Path(20, 16, 5, 16); Path(9, 12, 5, 16, 9, 20); break;
                    case "volume": Shape(1, 3, 9, 7, 9, 12.5f, 4.5f, 12.5f, 19.5f, 7, 15, 3, 15); Path(16, 9, 17.5f, 12, 16, 15); Path(19, 6, 21.5f, 12, 19, 18); break;
                    case "mute": Shape(1, 3, 9, 7, 9, 12.5f, 4.5f, 12.5f, 19.5f, 7, 15, 3, 15); Path(16.5f, 9.5f, 21.5f, 14.5f); Path(21.5f, 9.5f, 16.5f, 14.5f); break;
                    case "close": Path(6, 6, 18, 18); Path(18, 6, 6, 18); break;
                    case "undo": Path(9, 4.5f, 4, 9.5f, 9, 14.5f); Bend(5, 4, 9.5f, 20, 9.5f, 20, 19.5f, 12, 19.5f); break;
                    case "redo": Path(15, 4.5f, 20, 9.5f, 15, 14.5f); Bend(5, 20, 9.5f, 4, 9.5f, 4, 19.5f, 12, 19.5f); break;
                    case "export": Path(12, 15, 12, 3.5f); Path(7.5f, 8, 12, 3.5f, 16.5f, 8); Bend(2.6f, 4, 15, 4, 20.5f, 20, 20.5f, 20, 15); break;
                    case "trash": Path(4, 6.5f, 20, 6.5f); Bend(1.6f, 9, 6.5f, 9, 3.5f, 15, 3.5f, 15, 6.5f); Bend(2.2f, 6, 6.5f, 7, 20.5f, 17, 20.5f, 18, 6.5f); Path(10, 11, 10, 16); Path(14, 11, 14, 16); break;
                    case "split": Path(12, 3, 12, 21); Path(4.5f, 8, 8.5f, 12, 4.5f, 16); Path(19.5f, 8, 15.5f, 12, 19.5f, 16); break;
                    case "duplicate": Box(8.5f, 8.5f, 12, 12); Bend(2.4f, 5.5f, 15.5f, 3.5f, 15.5f, 3.5f, 3.5f, 15.5f, 3.5f, 15.5f, 5.5f); break;
                    case "captions": // "CC" in a frame
                        Box(2.5f, 5, 19, 14);
                        foreach (float cx in new[] { 9f, 15.6f }) { painter.BeginPath(); painter.Arc(At(cx, 12), 2.9f * scale, 45f, 315f); painter.Stroke(); }
                        break;
                    case "style": Path(2.5f, 19, 7.5f, 5, 12.5f, 19); Path(4.4f, 14, 10.6f, 14); Ring(17.2f, 15.6f, 3.2f); Path(20.4f, 11.5f, 20.4f, 19); break; // "Aa"
                    case "background": Box(3, 4, 18, 16); Bend(1.4f, 3.5f, 17, 9, 11, 14, 16, 17, 13, 20.5f, 16.5f); Dot(16, 8.5f); break;
                    case "pick": Path(4, 20, 6, 18, 14, 10); Path(12, 8, 16, 12); Path(14, 10, 18, 6, 20, 6, 20, 4, 18, 4, 18, 6); break; // eyedropper
                    case "effects": // magic wand with sparkles
                        Path(3.5f, 20.5f, 13, 11);
                        Solid(0.6f, 16.5f, 2.5f, 17.7f, 6.3f, 21.5f, 7.5f, 17.7f, 8.7f, 16.5f, 12.5f, 15.3f, 8.7f, 11.5f, 7.5f, 15.3f, 6.3f);
                        Solid(0.3f, 7, 3, 7.7f, 5.3f, 10, 6, 7.7f, 6.7f, 7, 9, 6.3f, 6.7f, 4, 6, 6.3f, 5.3f);
                        Solid(0.3f, 19, 14.5f, 19.6f, 16.4f, 21.5f, 17, 19.6f, 17.6f, 19, 19.5f, 18.4f, 17.6f, 16.5f, 17, 18.4f, 16.4f);
                        break;
                    case "spark": Solid(1.2f, 10, 4, 12.4f, 11.6f, 20, 14, 12.4f, 16.4f, 10, 24, 7.6f, 16.4f, 0, 14, 7.6f, 11.6f); Solid(0.5f, 19, 0, 20.2f, 3.8f, 24, 5, 20.2f, 6.2f, 19, 10, 17.8f, 6.2f, 14, 5, 17.8f, 3.8f); break;
                    case "transition": // a frame wiped into the next one
                        Box(2.5f, 4.5f, 19, 15);
                        Solid(0.6f, 14.2f, 4.5f, 19.1f, 4.5f, 21.5f, 6.9f, 21.5f, 17.1f, 19.1f, 19.5f, 9.8f, 19.5f);
                        break;
                    case "words": // three words, the recited one lit
                        Shape(1.8f, 1.8f, 8, 7.6f, 8, 7.6f, 15, 1.8f, 15);
                        Solid(1.8f, 9.1f, 8, 14.9f, 8, 14.9f, 15, 9.1f, 15);
                        Shape(1.8f, 16.4f, 8, 22.2f, 8, 22.2f, 15, 16.4f, 15);
                        Path(9.6f, 19, 14.4f, 19);
                        break;
                    case "templates": Box(3, 3, 7, 7); Box(14, 3, 7, 7); Box(3, 14, 7, 7); Box(14, 14, 7, 7); break;
                    case "adjust": Path(4, 6, 20, 6); Path(4, 12, 20, 12); Path(4, 18, 20, 18); Path(8, 4, 8, 8); Path(16, 10, 16, 14); Path(10, 16, 10, 20); break;
                    case "play": Solid(2.2f, 7, 3.5f, 21, 12, 7, 20.5f); break;
                    case "pause": Solid(1.4f, 6, 4.5f, 10, 4.5f, 10, 19.5f, 6, 19.5f); Solid(1.4f, 14, 4.5f, 18, 4.5f, 18, 19.5f, 14, 19.5f); break;
                    case "stop": Solid(2.2f, 6, 6, 18, 6, 18, 18, 6, 18); break;
                    case "arrow": Path(4, 12, 20, 12); Path(14, 6, 20, 12, 14, 18); break;
                    case "arrowleft": Path(20, 12, 4, 12); Path(11, 5, 4, 12, 11, 19); break;
                    case "rewind": Path(4, 4.5f, 4, 9.5f, 9, 9.5f); Bend(6.5f, 4.5f, 9.5f, 6.5f, 4.5f, 20, 4.5f, 20, 20, 6, 20, 4.5f, 16); break;
                    case "shield": Shape(2f, 12, 2.8f, 20, 6, 20, 14.5f, 12, 21.2f, 4, 14.5f, 4, 6); break;
                    case "book": Path(12, 7, 12, 20.5f); Bend(2.5f, 12, 7, 9, 4.5f, 3, 4.5f, 3, 18, 9, 18, 12, 20.5f); Bend(2.5f, 12, 7, 15, 4.5f, 21, 4.5f, 21, 18, 15, 18, 12, 20.5f); break;
                    case "check": Path(4.5f, 12.5f, 9.5f, 17.5f, 19.5f, 7); break;
                    case "more": painter.lineWidth *= 1.6f; Dot(5, 12); Dot(12, 12); Dot(19, 12); break;
                    case "video": Box(2.5f, 6, 13, 12); Bend(1.4f, 15.5f, 10.5f, 21.5f, 7, 21.5f, 17, 15.5f, 13.5f); break;
                    case "image": Box(3, 4, 18, 16); Bend(1.4f, 3.5f, 17, 9, 11, 14, 16, 17, 13, 20.5f, 16.5f); break;
                    case "audio": Path(9, 17.5f, 9, 5.5f, 20, 3.5f, 20, 15.5f); Ring(6.5f, 17.5f, 2.5f); Ring(17.5f, 15.5f, 2.5f); break;
                    case "warning": Shape(2.4f, 12, 3, 22.5f, 20.5f, 1.5f, 20.5f); Path(12, 9.5f, 12, 13.5f); Dot(12, 17); break;
                    case "lock": Box(5, 11, 14, 10); Bend(3.9f, 8, 11, 8, 3, 16, 3, 16, 11); break;
                    default: Box(3, 4, 18, 16); Path(3.5f, 8.5f, 20.5f, 8.5f); Solid(0.8f, 10, 11, 15.5f, 14.2f, 10, 17.4f); break;
                }
            }
        }
    }
}
