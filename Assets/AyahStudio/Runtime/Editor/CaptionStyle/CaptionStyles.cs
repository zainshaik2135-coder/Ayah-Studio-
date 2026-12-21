using System.Collections.Generic;
using System.Globalization;
using AyahStudio.Projects;
using UnityEngine;

namespace AyahStudio.Editor
{
    /// <summary>Where a Style panel edit lands.</summary>
    public enum StyleScope { AllCaptions = 0, ThisCaption = 1 }

    /// <summary>A caption's effective style for one text block: schema default, then project, then the caption's own.</summary>
    public sealed class ResolvedStyle
    {
        private readonly Dictionary<string, string> _values;
        public CaptionTarget Target { get; }

        internal ResolvedStyle(CaptionTarget target, Dictionary<string, string> values)
        {
            Target = target;
            _values = values;
        }

        public string Raw(string key) => _values.TryGetValue(key, out var v) ? v : null;

        public float Number(string key) =>
            float.TryParse(Raw(key), NumberStyles.Float, CultureInfo.InvariantCulture, out float n) ? n : 0f;

        public bool On(string key) => Raw(key) == "1";

        public Color Colour(string key, float alpha = 1f)
        {
            CaptionStyleSchema.TryParseColor(Raw(key), out var c);
            Color col = c;
            col.a = alpha;
            return col;
        }

        public string Choice(string key) => Raw(key) ?? string.Empty;

        /// <summary>Stable text of every value: equal keys mean the same look (lets the preview skip re-styling).</summary>
        public string Signature()
        {
            var sb = new System.Text.StringBuilder();
            foreach (var f in CaptionStyleSchema.Fields)
                if (_values.TryGetValue(f.Key, out var v)) sb.Append(v).Append('|');
            return sb.ToString();
        }
    }

    /// <summary>
    /// Caption style rules (pure, tested). Values resolve schema default -> project ("All captions")
    /// -> the caption's own ("This caption"). Writing for all captions also clears that setting from
    /// every caption, so "All" really means all. Invalid stored values are ignored, never guessed.
    /// </summary>
    public static class CaptionStyles
    {
        public static CaptionLook Look(ProjectDocument doc) => doc.captionLook ??= new CaptionLook();

        /// <summary>Bumped on every style / translation change (incl. undo): the preview re-styles only then.</summary>
        public static int Version { get; private set; }
        public static void Touch() => Version++;

        public static ResolvedStyle Resolve(ProjectDocument doc, ManualCaption caption, CaptionTarget target)
        {
            var values = new Dictionary<string, string>();
            var project = Look(doc).For(target);
            var own = caption?.StyleFor(target);
            foreach (var f in CaptionStyleSchema.Fields)
            {
                if (!f.For(target)) continue;
                string v = f.Default(target);
                if (project.TryGet(f.Key, out var p) && CaptionStyleSchema.Normalize(f, p) is string pv) v = pv;
                if (own != null && own.TryGet(f.Key, out var o) && CaptionStyleSchema.Normalize(f, o) is string ov) v = ov;
                values[f.Key] = v;
            }
            return new ResolvedStyle(target, values);
        }

        /// <summary>True when the caption has its own value for <paramref name="key"/> (panel shows a marker).</summary>
        public static bool HasOwn(ManualCaption caption, CaptionTarget target, string key) =>
            caption != null && caption.StyleFor(target).TryGet(key, out _);

        /// <summary>Writes one setting. Returns false (nothing changed) for an unknown key or an unusable value.</summary>
        public static bool Write(ProjectDocument doc, ManualCaption caption, CaptionTarget target, string key, string value, StyleScope scope)
        {
            var f = CaptionStyleSchema.Find(key);
            if (f == null || !f.For(target)) return false;
            string v = CaptionStyleSchema.Normalize(f, value);
            if (v == null) return false;
            if (scope == StyleScope.ThisCaption)
            {
                if (caption == null) return false;
                caption.StyleFor(target).Set(key, v);
                Touch();
                return true;
            }
            var project = Look(doc).For(target);
            if (v == f.Default(target)) project.Remove(key);
            else project.Set(key, v);
            if (doc.manualCaptions != null)
                foreach (var c in doc.manualCaptions)
                    c?.StyleFor(target).Remove(key);
            Touch();
            return true;
        }

        /// <summary>Back to defaults for one group: the project level (and every caption) or this caption only.</summary>
        public static void ResetGroup(ProjectDocument doc, ManualCaption caption, CaptionTarget target, string group, StyleScope scope)
        {
            foreach (var f in CaptionStyleSchema.InGroup(group, target))
            {
                if (scope == StyleScope.ThisCaption)
                {
                    caption?.StyleFor(target).Remove(f.Key);
                    continue;
                }
                Look(doc).For(target).Remove(f.Key);
                if (doc.manualCaptions != null)
                    foreach (var c in doc.manualCaptions) c?.StyleFor(target).Remove(f.Key);
            }
            Touch();
        }

        /// <summary>Makes this caption's own look the look of every caption (one tap after styling one caption).</summary>
        public static void ApplyCaptionToAll(ProjectDocument doc, ManualCaption caption)
        {
            if (caption == null) return;
            foreach (CaptionTarget target in new[] { CaptionTarget.Arabic, CaptionTarget.Translation })
            {
                var own = caption.StyleFor(target).Clone();
                foreach (var v in own.values) Write(doc, null, target, v.key, v.value, StyleScope.AllCaptions);
            }
        }

        /// <summary>The translation shown under every caption (0 = none).</summary>
        public static void SetTranslation(ProjectDocument doc, int translationId)
        {
            Look(doc).translationId = translationId < 0 ? 0 : translationId;
            Touch();
        }

        /// <summary>The user's own wording for one caption's translation; empty goes back to the bundled text.</summary>
        public static void SetOwnTranslation(ManualCaption caption, string text)
        {
            if (caption == null) return;
            caption.translationText = string.IsNullOrWhiteSpace(text) ? null : text.Trim();
            Touch();
        }

        /// <summary>Canvas height in pixels -> pixels per reference unit (reference canvas is 640 px tall).</summary>
        public const float ReferenceHeight = 640f;
        public static float UnitPx(float canvasHeight) => canvasHeight > 0f ? canvasHeight / ReferenceHeight : 1f;
    }
}
