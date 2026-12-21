using System.Collections.Generic;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>The text effects of one caption: its own values over the project's (null caption = the project's).</summary>
    public sealed class TextLook
    {
        public readonly ResolvedOverlay Glow, Sweep, Gold, Glitch;
        /// <summary>The video effects that lie on these captions too, in drawing order.</summary>
        public readonly List<ResolvedOverlay> Shared = new List<ResolvedOverlay>();
        private string _signature;

        private TextLook(System.Func<string, ResolvedOverlay> of)
        {
            Glow = of(OverlayCatalog.TextGlow);
            Sweep = of(OverlayCatalog.TextSweep);
            Gold = of(OverlayCatalog.TextGold);
            Glitch = of(OverlayCatalog.TextGlitch);
            foreach (var def in SharedDefs)
            {
                var o = of(def.Type);
                if (OnArabic(o) || OnTranslation(o)) Shared.Add(o);
            }
        }

        private static List<OverlayDef> _sharedDefs;
        private static List<OverlayDef> SharedDefs
        {
            get
            {
                if (_sharedDefs != null) return _sharedDefs;
                _sharedDefs = new List<OverlayDef>();
                foreach (var def in OverlayCatalog.All) if (def.PicksTarget) _sharedDefs.Add(def);
                _sharedDefs.Sort((a, b) => a.Slot.CompareTo(b.Slot));
                return _sharedDefs;
            }
        }

        public bool Any => Shared.Count > 0 || Glow.Enabled || Sweep.Enabled || Gold.Enabled || Glitch.Enabled;
        /// <summary>The finished text changes from frame to frame though its words stand still.</summary>
        public bool Moves => Shared.Count > 0 || Sweep.Enabled || Glitch.Enabled;
        public string Signature => _signature ??= Glow.Signature() + Sweep.Signature() + Gold.Signature() + Glitch.Signature();

        public static bool OnArabic(ResolvedOverlay o) => o.Enabled && o.Raw(OverlayCatalog.TextGlowArabic) != "Off";
        public static bool OnTranslation(ResolvedOverlay o) => o.Enabled && o.Raw(OverlayCatalog.TextGlowTranslation) != "Off";

        private static TextLook _last;
        private static ProjectDocument _lastDoc;
        private static ManualCaption _lastCaption;
        private static int _lastVersion = -1;

        /// <summary>Asked for every frame: the last answer is kept until something changes.</summary>
        public static TextLook For(ProjectDocument doc, ManualCaption caption)
        {
            if (_last != null && ReferenceEquals(doc, _lastDoc) && ReferenceEquals(caption, _lastCaption) && _lastVersion == OverlayRules.Version)
                return _last;
            _lastDoc = doc; _lastCaption = caption; _lastVersion = OverlayRules.Version;
            return _last = new TextLook(type => OverlayRules.Resolve(doc, type, caption));
        }

        /// <summary>One effect alone, as its preview box shows it.</summary>
        public static TextLook Sample(OverlayDef def)
        {
            var nothing = new ProjectDocument();
            return new TextLook(type => type == def.Type ? OverlayRules.Sample(def) : OverlayRules.Resolve(nothing, type));
        }

        /// <summary>A text effect is on for the project or for some caption.</summary>
        public static bool OnAnywhere(ProjectDocument doc)
        {
            foreach (var def in OverlayCatalog.In(EffectSection.Text)) if (OverlayRules.OnAnywhere(doc, def.Type)) return true;
            foreach (var def in SharedDefs)
            {
                if (!OverlayRules.IsOn(doc, def.Type)) continue;
                var o = OverlayRules.Resolve(doc, def.Type);
                if (OnArabic(o) || OnTranslation(o)) return true;
            }
            return false;
        }
    }
}
