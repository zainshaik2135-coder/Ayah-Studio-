using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// The project's elements (surah name, reciter name, own text, logos) laid over the video canvas. The same view draws
    /// the preview and, in a hidden panel, the export (<see cref="ElementLayer"/>), so both always look the same.
    /// Sizes count from the canvas' short side, so they are the same at any preview or export size.
    /// </summary>
    public sealed class ElementsView : VisualElement
    {
        /// <summary>Text height of size 1, as a part of the canvas' short side.</summary>
        public const float TextUnit = 0.045f;
        /// <summary>Logo width of size 1, as a part of the canvas' short side.</summary>
        public const float LogoUnit = 0.22f;

        private static readonly Dictionary<string, Texture2D> Images = new Dictionary<string, Texture2D>();
        private string _key = string.Empty;
        private Rect _canvas;

        /// <summary>Where the media files live (logo images).</summary>
        public System.Func<MediaAsset, string> MediaPath;

        public ElementsView()
        {
            name = "Elements";
            pickingMode = PickingMode.Ignore;
            style.position = Position.Absolute;
        }

        /// <summary>A key that changes with what shows (export: wait for the hidden panel to repaint).</summary>
        public string Key => _key;

        /// <summary>The elements showing at <paramref name="time"/> on the canvas <paramref name="canvas"/> (local px).</summary>
        public void Show(ProjectDocument doc, double time, Rect canvas)
        {
            if (canvas != _canvas)
            {
                _canvas = canvas;
                style.left = canvas.x; style.top = canvas.y; style.width = canvas.width; style.height = canvas.height;
            }
            string key = ElementRules.Version + ":" + canvas.width.ToString("0") + "x" + canvas.height.ToString("0") + ":"
                + (doc == null ? "" : ElementRules.ShowingKey(doc, time)) + ":" + PageFonts.Version;
            if (key == _key) return;
            _key = key;
            Clear();
            if (doc?.elements == null || canvas.width <= 0f) return;
            float side = Mathf.Min(canvas.width, canvas.height);
            foreach (var e in doc.elements)
            {
                if (e == null || !e.ShowsAt(time)) continue;
                var view = Build(doc, e, side);
                if (view == null) continue;
                view.style.position = Position.Absolute;
                view.style.left = e.x * canvas.width;
                view.style.top = e.y * canvas.height;
                view.style.translate = new Translate(Length.Percent(-50), Length.Percent(-50));
                view.style.opacity = Mathf.Clamp01(e.opacity);
                Add(view);
            }
        }

        private VisualElement Build(ProjectDocument doc, ProjectElement e, float side)
        {
            float px = side * TextUnit * Mathf.Max(0.1f, e.size);
            Color colour = CaptionStyleSchema.TryParseColor(e.color, out var c) ? (Color)c : Color.white;
            var box = new VisualElement { pickingMode = PickingMode.Ignore };
            box.style.alignItems = Align.Center;
            switch (e.kind)
            {
                case ProjectElement.SurahName:
                {
                    int surah = ElementRules.SurahOf(doc, e);
                    if (surah < 1) return null;
                    if (e.showArabic)
                    {
                        // QUL surah name font v4: U+E000 = the word "surah", U+E001 + n - 1 = the name of surah n.
                        var name = Text(box, "\uE000\u0020" + (char)(0xE001 + surah - 1), px * 2.2f, colour, e, QuranText.FontFor(CaptionScript.Hafs, QuranText.SurahNamePage));
                        name.style.unityTextGenerator = TextGeneratorType.Standard;
                    }
                    if (e.showLatin)
                    {
                        var info = QuranText.Repository.GetSurah(surah);
                        if (info != null) Text(box, "Surah " + info.transliteration, px * 0.8f, colour, e, LatinFont(e));
                    }
                    return box;
                }
                case ProjectElement.ReciterName:
                    if (!string.IsNullOrWhiteSpace(e.arabic))
                        Text(box, e.arabic, px * 1.1f, colour, e, QuranText.FontFor(CaptionScript.Hafs, QuranText.NumberPage));
                    if (!string.IsNullOrWhiteSpace(e.text)) Text(box, e.text, px * 0.85f, colour, e, LatinFont(e));
                    return box.childCount > 0 ? box : null;
                case ProjectElement.Text:
                    if (string.IsNullOrWhiteSpace(e.text)) return null;
                    var label = Text(box, e.text, px, colour, e, LatinFont(e));
                    label.style.maxWidth = _canvas.width * 0.92f;
                    label.style.whiteSpace = WhiteSpace.Normal;
                    label.style.unityTextAlign = TextAnchor.MiddleCenter;
                    return box;
                case ProjectElement.Logo:
                {
                    var asset = doc.FindMedia(e.mediaAssetId);
                    var picture = asset == null || MediaPath == null ? null : Picture(MediaPath(asset));
                    if (picture == null) return null;
                    float w = side * LogoUnit * Mathf.Max(0.1f, e.size);
                    var image = new Image { image = picture, scaleMode = ScaleMode.ScaleToFit, pickingMode = PickingMode.Ignore };
                    image.style.width = w;
                    image.style.height = w * picture.height / Mathf.Max(1f, picture.width);
                    box.Add(image);
                    return box;
                }
            }
            return null;
        }

        private static Font LatinFont(ProjectElement e) =>
            QuranText.TranslationFont(CaptionStyleSchema.FontKey(e.font, "latin"), e.bold);

        private static Label Text(VisualElement parent, string text, float px, Color colour, ProjectElement e, Font font)
        {
            var label = new Label(text) { pickingMode = PickingMode.Ignore, enableRichText = false };
            if (font != null) label.style.unityFontDefinition = FontDefinition.FromFont(font);
            label.style.unityTextGenerator = TextGeneratorType.Advanced;
            label.style.fontSize = px;
            label.style.color = colour;
            label.style.whiteSpace = WhiteSpace.NoWrap;
            label.style.paddingLeft = 0; label.style.paddingRight = 0; label.style.paddingTop = 0; label.style.paddingBottom = 0;
            label.style.marginLeft = 0; label.style.marginRight = 0; label.style.marginTop = 0; label.style.marginBottom = px * 0.1f;
            label.style.textShadow = e.shadow
                ? new TextShadow { offset = new Vector2(0f, px * 0.06f), blurRadius = px * 0.25f, color = new Color(0f, 0f, 0f, 0.8f) }
                : new TextShadow { color = Color.clear };
            parent.Add(label);
            return label;
        }

        /// <summary>The image file, read once (kept for the session: logos are small).</summary>
        private static Texture2D Picture(string path)
        {
            if (string.IsNullOrEmpty(path)) return null;
            if (Images.TryGetValue(path, out var t) && t != null) return t;
            if (!File.Exists(path)) return null;
            t = new Texture2D(2, 2, TextureFormat.RGBA32, false) { name = "Logo", hideFlags = HideFlags.DontSave };
            try
            {
                if (!t.LoadImage(File.ReadAllBytes(path))) { Object.Destroy(t); return null; }
            }
            catch (IOException) { Object.Destroy(t); return null; }
            return Images[path] = t;
        }
    }
}
