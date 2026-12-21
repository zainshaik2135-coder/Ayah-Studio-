using System.Collections.Generic;
using System.Globalization;
using AyahStudio.Projects;
using UnityEngine;

namespace AyahStudio.Editor
{
    /// <summary>An overlay's settings after defaults, project values and validation.</summary>
    public sealed class ResolvedOverlay
    {
        private readonly Dictionary<string, string> _values;
        public string Type { get; }
        public bool Enabled { get; }

        internal ResolvedOverlay(string type, bool enabled, Dictionary<string, string> values)
        {
            Type = type; Enabled = enabled; _values = values;
        }

        public string Raw(string key) => _values.TryGetValue(key, out var v) ? v : null;

        public float Number(string key) =>
            float.TryParse(Raw(key), NumberStyles.Float, CultureInfo.InvariantCulture, out float n) ? n : 0f;

        public Color Colour(string key)
        {
            CaptionStyleSchema.TryParseColor(Raw(key), out var c);
            return c;
        }

        /// <summary>Equal signatures = same look (lets callers skip redoing work).</summary>
        public string Signature()
        {
            var sb = new System.Text.StringBuilder(Type).Append(Enabled ? '+' : '-');
            var def = OverlayCatalog.Find(Type);
            if (def != null) foreach (var f in def.Fields) sb.Append(Raw(f.Key)).Append('|');
            return sb.ToString();
        }
    }

    /// <summary>Overlay rules (pure, tested): list order is draw order; invalid stored values are ignored, never guessed.</summary>
    public static class OverlayRules
    {
        /// <summary>Bumped on every overlay change (incl. undo).</summary>
        public static int Version { get; private set; }
        public static void Touch() => Version++;

        public static List<OverlayEffect> CloneAll(List<OverlayEffect> list)
        {
            var copy = new List<OverlayEffect>();
            if (list != null) foreach (var o in list) if (o != null) copy.Add(o.Clone());
            return copy;
        }

        public static OverlayEffect Find(ProjectDocument doc, string type)
        {
            if (doc?.overlays == null) return null;
            foreach (var o in doc.overlays) if (o != null && o.type == type) return o;
            return null;
        }

        public static bool IsOn(ProjectDocument doc, string type) => Find(doc, type)?.enabled == true;

        /// <summary>On, and lying on the video (an effect can be meant for the captions only).</summary>
        public static bool IsOnVideo(ProjectDocument doc, OverlayDef def) =>
            IsOn(doc, def.Type) && (!def.PicksTarget || Resolve(doc, def.Type).Raw(OverlayCatalog.OnVideo) != "Off");

        public static bool AnyOn(ProjectDocument doc)
        {
            if (doc?.overlays == null) return false;
            foreach (var o in doc.overlays) if (o != null && o.enabled && OverlayCatalog.Find(o.type) != null) return true;
            return false;
        }

        /// <summary>The key a caption's own value is stored under.</summary>
        public static string CaptionKey(string type, string key) => type + "/" + key;
        public const string OnKey = "on";

        /// <summary>Default, then the project's value, then <paramref name="caption"/>'s own (null = project level).</summary>
        public static ResolvedOverlay Resolve(ProjectDocument doc, string type, ManualCaption caption = null)
        {
            var def = OverlayCatalog.Find(type);
            var values = new Dictionary<string, string>();
            if (def == null) return new ResolvedOverlay(type, false, values);
            var o = Find(doc, type);
            var own = caption?.overlayStyle;
            foreach (var f in def.Fields)
            {
                string v = f.ArabicDefault;
                if (o?.values != null && o.values.TryGet(f.Key, out var raw) && CaptionStyleSchema.Normalize(f, raw) is string ok) v = ok;
                else if (f.Key == OverlayCatalog.TextGlowArabic && o?.values != null
                    && o.values.TryGet(OverlayCatalog.LegacyTarget, out var target) && target == OverlayCatalog.LegacyTargetTranslation)
                    v = "Off";
                if (own != null && own.TryGet(CaptionKey(type, f.Key), out var mine) && CaptionStyleSchema.Normalize(f, mine) is string ok2) v = ok2;
                values[f.Key] = v;
            }
            bool enabled = o != null && o.enabled;
            if (own != null && own.TryGet(CaptionKey(type, OnKey), out var on)) enabled = on == "1";
            return new ResolvedOverlay(type, enabled, values);
        }

        /// <summary>The effect as its small preview box shows it: switched on, with the catalog's defaults and sample values.</summary>
        public static ResolvedOverlay Sample(OverlayDef def)
        {
            var values = new Dictionary<string, string>();
            foreach (var f in def.Fields) values[f.Key] = f.ArabicDefault;
            for (int i = 0; def.Sample != null && i + 1 < def.Sample.Length; i += 2) values[def.Sample[i]] = def.Sample[i + 1];
            return new ResolvedOverlay(def.Type, true, values);
        }

        /// <summary>On for the project or for at least one caption of its own.</summary>
        public static bool OnAnywhere(ProjectDocument doc, string type)
        {
            if (IsOn(doc, type)) return true;
            if (doc?.manualCaptions == null) return false;
            string key = CaptionKey(type, OnKey);
            foreach (var c in doc.manualCaptions)
                if (c?.overlayStyle != null && c.overlayStyle.TryGet(key, out var v) && v == "1") return true;
            return false;
        }

        /// <summary>True when <paramref name="caption"/> has its own value for this setting.</summary>
        public static bool HasOwn(ManualCaption caption, string type, string key) =>
            caption?.overlayStyle != null && caption.overlayStyle.TryGet(CaptionKey(type, key), out _);

        /// <summary>
        /// Turns an overlay on or off for every caption (<paramref name="caption"/> null: also clears every
        /// caption's own on/off) or for that caption only. Turning on adds it (with defaults) at the end of the draw order.
        /// </summary>
        public static bool SetEnabled(ProjectDocument doc, string type, bool on, ManualCaption caption = null)
        {
            if (OverlayCatalog.Find(type) == null) return false;
            if (caption != null)
            {
                (caption.overlayStyle ??= new StyleOverrides()).Set(CaptionKey(type, OnKey), on ? "1" : "0");
                Touch();
                return true;
            }
            var o = Find(doc, type);
            if (o == null)
            {
                doc.overlays ??= new List<OverlayEffect>();
                doc.overlays.Add(o = new OverlayEffect { type = type, enabled = on });
            }
            else o.enabled = on;
            ClearOnCaptions(doc, CaptionKey(type, OnKey));
            Touch();
            return true;
        }

        /// <summary>
        /// Writes one setting for every caption (<paramref name="caption"/> null: the project value, and every
        /// caption's own value of that key is dropped) or for that caption only. False (nothing changed) for an
        /// unknown type/key or an unusable value.
        /// </summary>
        public static bool Write(ProjectDocument doc, string type, string key, string value, ManualCaption caption = null)
        {
            var def = OverlayCatalog.Find(type);
            var f = OverlayCatalog.FindField(def, key);
            if (f == null) return false;
            string v = CaptionStyleSchema.Normalize(f, value);
            if (v == null) return false;
            if (caption != null)
            {
                (caption.overlayStyle ??= new StyleOverrides()).Set(CaptionKey(type, key), v);
                Touch();
                return true;
            }
            var o = Find(doc, type);
            if (o == null)
            {
                o = new OverlayEffect { type = type, enabled = false };
                doc.overlays ??= new List<OverlayEffect>();
                doc.overlays.Add(o);
            }
            o.values ??= new StyleOverrides();
            if (key == OverlayCatalog.TextGlowArabic) o.values.Remove(OverlayCatalog.LegacyTarget);
            if (v == f.ArabicDefault) o.values.Remove(key); else o.values.Set(key, v);
            ClearOnCaptions(doc, CaptionKey(type, key));
            Touch();
            return true;
        }

        /// <summary>
        /// Every setting of one overlay back to its default: for every caption (<paramref name="caption"/> null:
        /// project values and every caption's own values) or that caption's own values only. On/off is kept.
        /// </summary>
        public static void Reset(ProjectDocument doc, string type, ManualCaption caption = null)
        {
            var def = OverlayCatalog.Find(type);
            if (def == null) return;
            if (caption != null)
            {
                foreach (var f in def.Fields) caption.overlayStyle?.Remove(CaptionKey(type, f.Key));
                Touch();
                return;
            }
            var o = Find(doc, type);
            if (o != null) o.values = new StyleOverrides();
            foreach (var f in def.Fields) ClearOnCaptions(doc, CaptionKey(type, f.Key));
            Touch();
        }

        private static void ClearOnCaptions(ProjectDocument doc, string captionKey)
        {
            if (doc?.manualCaptions == null) return;
            foreach (var c in doc.manualCaptions) c?.overlayStyle?.Remove(captionKey);
        }
    }
}
