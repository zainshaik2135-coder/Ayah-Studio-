using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// Export: the project's elements in a hidden panel (the preview's own <see cref="ElementsView"/>, laid out at the
    /// preview canvas size, rendered at the output size), laid over each video frame before the captions.
    /// </summary>
    public sealed class ElementLayer
    {
        private GameObject _host;
        private PanelSettings _panel;
        private RenderTexture _texture, _out;
        private ElementsView _view;
        private Material _material;
        private Vector2 _logical;

        public bool Prepare(PanelSettings template, int w, int h, Vector2 logical, System.Func<MediaAsset, string> mediaPath)
        {
            var shader = Resources.Load<Shader>("AyahElements");
            if (shader == null || !shader.isSupported) return false;
            _material = new Material(shader);
            _logical = logical;
            _texture = new RenderTexture(w, h, 24, RenderTextureFormat.ARGB32) { name = "ElementsPanel" };
            _texture.Create();
            _out = new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32) { name = "ElementsFrame" };
            _out.Create();
            _panel = Object.Instantiate(template);
            _panel.name = "ElementsPanel";
            _panel.scaleMode = PanelScaleMode.ConstantPixelSize;
            _panel.targetTexture = _texture;
            _panel.clearColor = true;
            _panel.colorClearValue = Color.clear;
            _panel.sortingOrder = -1001;
            _panel.SetScreenToPanelSpaceFunction(_ => new Vector2(float.NaN, float.NaN)); // never takes a touch
            _panel.scale = logical.x > 0f ? w / logical.x : 1f;
            _host = new GameObject("ElementsPanel");
            _host.SetActive(false);
            var document = _host.AddComponent<UIDocument>();
            document.panelSettings = _panel;
            _host.SetActive(true);
            document.rootVisualElement.pickingMode = PickingMode.Ignore;
            var root = new VisualElement { pickingMode = PickingMode.Ignore };
            root.style.width = logical.x;
            root.style.height = logical.y;
            var style = Resources.Load<StyleSheet>("AyahStudio");
            if (style != null) root.styleSheets.Add(style);
            document.rootVisualElement.Add(root);
            _view = new ElementsView { MediaPath = mediaPath };
            root.Add(_view);
            return true;
        }

        /// <summary>What shows at <paramref name="time"/>. Returns a key that changes with it (then wait for a repaint).</summary>
        public string Set(ProjectDocument doc, double time)
        {
            _view.Show(doc, time, new Rect(0f, 0f, _logical.x, _logical.y));
            return _view.Key;
        }

        public bool Showing => _view != null && _view.childCount > 0;

        /// <summary>The picture with the elements over it (the picture itself when none show).</summary>
        public RenderTexture Over(RenderTexture picture)
        {
            if (!Showing || picture == null) return picture;
            Graphics.Blit(picture, _out, _material, 0);
            Graphics.Blit(_texture, _out, _material, 1);
            return _out;
        }

        public void Dispose()
        {
            if (_host != null) Object.Destroy(_host);
            if (_panel != null) Object.Destroy(_panel);
            if (_texture != null) { _texture.Release(); Object.Destroy(_texture); }
            if (_out != null) { _out.Release(); Object.Destroy(_out); }
            if (_material != null) Object.Destroy(_material);
            _host = null; _panel = null; _texture = null; _out = null; _material = null; _view = null;
        }
    }
}
