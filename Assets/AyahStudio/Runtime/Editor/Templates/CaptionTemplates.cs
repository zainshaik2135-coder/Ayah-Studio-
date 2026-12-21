using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// One template: the whole look of one reference video, made to fit any captions the user makes (caption style,
    /// text effects, word by word, transitions, video effects). <see cref="Planned"/> names what the reference video does
    /// that the app cannot draw yet: it is listed, never faked.
    /// </summary>
    public sealed class TemplateDef
    {
        public string Id, Name;
        /// <summary>The reference video it recreates (file number in the user's set).</summary>
        public string Source;
        /// <summary>Caption style values (schema key, value) for the Arabic and the translation.</summary>
        public string[] Arabic = { }, Translation = { };
        /// <summary>Shows a translation line (an English one is chosen when the project has none).</summary>
        public bool WantsTranslation = true;
        public readonly List<TemplateEffect> Effects = new List<TemplateEffect>();
        public string[] Planned = { };
        /// <summary>Where the text sits (canvas fractions) and its size; null = the project's own placement.</summary>
        public float[] Place;

        public TemplateDef Fx(string type, params string[] values)
        {
            Effects.Add(new TemplateEffect { Type = type, Values = values });
            return this;
        }
    }

    /// <summary>An effect the template turns on (or, for transitions and word by word, sets), with its values (key, value).</summary>
    public sealed class TemplateEffect
    {
        public string Type;
        public string[] Values;
    }

    /// <summary>The templates (pure, tested). Ids are stored in projects: never rename.</summary>
    public static class CaptionTemplates
    {
        private const string On = "On", Off = "Off";
        private const string W = CaptionWordEffects.Type, T = CaptionTransitions.Type;

        public static readonly IReadOnlyList<TemplateDef> All = new List<TemplateDef>
        {
            // 01: dark hooded reciter, black and white. Words fade in dim, then light up white; every other word lights up
            // neon green or yellow-green; small-caps serif English lit with its word; soft white glow; text punches in a
            // little and fades out to an empty frame; light flash at shot changes; fade from and to black.
            new TemplateDef
            {
                Id = "t01", Name = "Neon words", Source = "01",
                Arabic = new[]
                {
                    CaptionStyleSchema.Size, "115", CaptionStyleSchema.Color, "#7C7C7C",
                    CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowColor, "#000000", CaptionStyleSchema.ShadowBlur, "10",
                    CaptionStyleSchema.ShadowDistance, "0",
                },
                Translation = new[]
                {
                    CaptionStyleSchema.Font, CaptionStyleSchema.FontOptions[1], CaptionStyleSchema.Size, "105",
                    CaptionStyleSchema.Color, "#7C7C7C", CaptionStyleSchema.LetterSpacing, "1.5", CaptionStyleSchema.Gap, "4",
                    CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowBlur, "6", CaptionStyleSchema.ShadowDistance, "0",
                },
                Planned = new[]
                {
                    "Split screen: a white light beam down the middle, the verse on one side and its key word on the other",
                    "Yellow highlight box behind a key word",
                    "Surah name title in neon yellow (Arabic and English)",
                    "Key words chosen by meaning (now: every other word)",
                },
            }
            .Fx(OverlayCatalog.BlackWhite, OverlayCatalog.Amount, "100", OverlayCatalog.Contrast, "30", OverlayCatalog.Brightness, "-25")
            .Fx(OverlayCatalog.Vignette, OverlayCatalog.Amount, "85", OverlayCatalog.Size, "60")
            .Fx(OverlayCatalog.Zoom, OverlayCatalog.Speed, "2.5", OverlayCatalog.Amount, "10")
            .Fx(OverlayCatalog.Cuts, OverlayCatalog.Cut, "Flash", OverlayCatalog.Length, "0.8", OverlayCatalog.GlowColor, "#DCE9FF",
                OverlayCatalog.FadeIn, On, OverlayCatalog.FadeOut, On, OverlayCatalog.Fade, "0.5")
            .Fx(OverlayCatalog.TextGlow, OverlayCatalog.TextGlowArabic, On, OverlayCatalog.TextGlowTranslation, On,
                OverlayCatalog.TextGlowScattering, "8", OverlayCatalog.TextGlowLow, "0.55", OverlayCatalog.TextGlowHigh, "1",
                OverlayCatalog.GlowIntensity, "1.6", OverlayCatalog.GlowColor, "#FFFFFF")
            .Fx(W, CaptionWordEffects.Appear, "Fade", CaptionWordEffects.AppearTime, "0.35", CaptionWordEffects.AppearWhen, CaptionWordEffects.Recited,
                CaptionWordEffects.Highlight, CaptionWordEffects.HlColour, CaptionWordEffects.Colour, "#FFFFFF",
                CaptionWordEffects.Reach, CaptionWordEffects.AllRecited, CaptionWordEffects.Ramp, "0.7",
                CaptionWordEffects.Accents, CaptionWordEffects.EveryOther, CaptionWordEffects.Accent1, "#39FF14", CaptionWordEffects.Accent2, "#D4F03C",
                CaptionWordEffects.Arabic, On, CaptionWordEffects.Translation, On, CaptionWordEffects.Number, On)
            .Fx(T, CaptionTransitions.In, "Soft zoom", CaptionTransitions.InTime, "0.35", CaptionTransitions.Out, "Fade",
                CaptionTransitions.OutTime, "0.35", CaptionTransitions.Arabic, On, CaptionTransitions.Translation, On),

            // 03: grey, cool-shadowed footage with a slow creep in; big white Arabic with a strong glow over a book-serif
            // English line; every change of caption tears in as a short glitch (bands thrown sideways, colours split, scan
            // lines); letters slip sideways now and then; fine dust drifts; text lands a little big and settles.
            new TemplateDef
            {
                Id = "t03", Name = "Glitch glow", Source = "03",
                Arabic = new[]
                {
                    CaptionStyleSchema.Size, "125", CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowBlur, "10",
                    CaptionStyleSchema.ShadowDistance, "2",
                },
                Translation = new[]
                {
                    CaptionStyleSchema.Font, CaptionStyleSchema.FontOptions[2], CaptionStyleSchema.Size, "125",
                    CaptionStyleSchema.Color, "#EDEDED", CaptionStyleSchema.Gap, "8",
                    CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowBlur, "6", CaptionStyleSchema.ShadowDistance, "1",
                },
                Place = new[] { 0.5f, 0.47f, 1f },
                Planned = new[]
                {
                    "Key phrases all in glowing gold, chosen by meaning",
                    "A white flash at a change of scene (now every change is a glitch)",
                    "A one-word caption in a large calligraphy font",
                    "Small camera shake on the glitch",
                },
            }
            .Fx(OverlayCatalog.BlackWhite, OverlayCatalog.Amount, "88", OverlayCatalog.Contrast, "15", OverlayCatalog.Brightness, "-22",
                OverlayCatalog.Tint, "#8CC9C0")
            .Fx(OverlayCatalog.Vignette, OverlayCatalog.Amount, "80", OverlayCatalog.Size, "55")
            .Fx(OverlayCatalog.Zoom, OverlayCatalog.Speed, "1.5", OverlayCatalog.Amount, "6")
            .Fx(OverlayCatalog.Dots, OverlayCatalog.Amount, "30", OverlayCatalog.Size, "45", OverlayCatalog.Speed, "60")
            .Fx(OverlayCatalog.Cuts, OverlayCatalog.Cut, "Glitch", OverlayCatalog.AtCaptions, On, OverlayCatalog.Length, "0.25",
                OverlayCatalog.FadeIn, Off, OverlayCatalog.FadeOut, On, OverlayCatalog.Fade, "0.5")
            .Fx(OverlayCatalog.TextGlow, OverlayCatalog.TextGlowArabic, On, OverlayCatalog.TextGlowTranslation, On,
                OverlayCatalog.TextGlowScattering, "9", OverlayCatalog.TextGlowLow, "0.3", OverlayCatalog.TextGlowHigh, "1",
                OverlayCatalog.GlowIntensity, "2.2", OverlayCatalog.GlowColor, "#FFFFFF")
            .Fx(OverlayCatalog.TextGlitch, OverlayCatalog.TextGlowArabic, On, OverlayCatalog.TextGlowTranslation, Off,
                OverlayCatalog.Strength, "35", OverlayCatalog.Often, "25", OverlayCatalog.Split, "40")
            .Fx(T, CaptionTransitions.In, "Settle", CaptionTransitions.InTime, "0.18", CaptionTransitions.Out, "Fade",
                CaptionTransitions.OutTime, "0.1", CaptionTransitions.Arabic, On, CaptionTransitions.Translation, On),

            // 04: plain black screen, white Naskh-like Arabic on the left, no glow, a soft shadow; lines rise in and rise out.
            new TemplateDef
            {
                Id = "t04", Name = "Black page", Source = "04", WantsTranslation = false,
                Arabic = new[]
                {
                    CaptionStyleSchema.Size, "95", CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowBlur, "4",
                    CaptionStyleSchema.ShadowDistance, "1",
                },
                Translation = new[] { CaptionStyleSchema.Show, "0" },
                Place = new[] { 0.27f, 0.5f, 0.9f },
                Planned = new[]
                {
                    "All the lines in one column that scrolls up slowly with the recitation (now one caption at a time)",
                    "A now-playing card on the right: reciter picture, surah name, play controls (our own design)",
                },
            }
            .Fx(OverlayCatalog.BlackWhite, OverlayCatalog.Amount, "100", OverlayCatalog.Brightness, "-100")
            .Fx(T, CaptionTransitions.In, "Slide up", CaptionTransitions.InTime, "0.6", CaptionTransitions.Out, "Slide up",
                CaptionTransitions.OutTime, "0.6", CaptionTransitions.Arabic, On, CaptionTransitions.Translation, On),

            // 05: the first clip crushed black and white, later clips in full colour; a blue sideways light streak from
            // bright spots; Arabic low on the screen with a soft dark halo, book-serif English under it; slow push on every
            // clip; fades from and to black; captions fade in softly and change quickly.
            new TemplateDef
            {
                Id = "t05", Name = "Cosmos", Source = "05",
                Arabic = new[]
                {
                    CaptionStyleSchema.Size, "85", CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowBlur, "18",
                    CaptionStyleSchema.ShadowDistance, "0",
                },
                Translation = new[]
                {
                    CaptionStyleSchema.Font, CaptionStyleSchema.FontOptions[2], CaptionStyleSchema.Size, "115",
                    CaptionStyleSchema.Color, "#E4E4EA", CaptionStyleSchema.Gap, "3",
                    CaptionStyleSchema.ShadowOn, "1", CaptionStyleSchema.ShadowBlur, "12", CaptionStyleSchema.ShadowDistance, "0",
                },
                Place = new[] { 0.5f, 0.76f, 1f },
                Planned = new[]
                {
                    "English in capitals on the first clip, small letters after it",
                    "A thin round target overlay (HUD circle) in the middle of some shots",
                },
            }
            .Fx(OverlayCatalog.BlackWhite, OverlayCatalog.Amount, "100", OverlayCatalog.Contrast, "35", OverlayCatalog.Brightness, "-15",
                OverlayCatalog.Clips, OverlayCatalog.ClipChoices[1])
            .Fx(OverlayCatalog.Vignette, OverlayCatalog.Amount, "70", OverlayCatalog.Size, "50")
            .Fx(OverlayCatalog.Zoom, OverlayCatalog.Speed, "3", OverlayCatalog.Amount, "10")
            .Fx(OverlayCatalog.Streak, OverlayCatalog.Amount, "60", OverlayCatalog.Reach, "60", OverlayCatalog.Threshold, "75",
                OverlayCatalog.GlowColor, "#5CC8FF")
            .Fx(OverlayCatalog.Cuts, OverlayCatalog.Cut, "None", OverlayCatalog.FadeIn, On, OverlayCatalog.FadeOut, On, OverlayCatalog.Fade, "0.4")
            .Fx(T, CaptionTransitions.In, "Fade", CaptionTransitions.InTime, "0.3", CaptionTransitions.Out, "Fade",
                CaptionTransitions.OutTime, "0.15", CaptionTransitions.Arabic, On, CaptionTransitions.Translation, On),
        };

        public static TemplateDef Find(string id)
        {
            foreach (var t in All) if (t.Id == id) return t;
            return null;
        }

        /// <summary>
        /// Puts the template's whole look on the project: caption style, effects, word by word and transitions replace what
        /// was there, for every caption (their own values are dropped). The caller makes it one undo step.
        /// <paramref name="englishTranslationId"/> is chosen when the template shows a translation and the project has none.
        /// </summary>
        public static void Apply(ProjectDocument doc, TemplateDef t, int englishTranslationId)
        {
            var look = doc.captionLook ?? new CaptionLook();
            look.arabic = Values(t.Arabic, CaptionTarget.Arabic);
            look.translation = Values(t.Translation, CaptionTarget.Translation);
            if (t.WantsTranslation && look.translationId <= 0) look.translationId = englishTranslationId;
            doc.captionLook = look;
            if (doc.manualCaptions != null)
                foreach (var c in doc.manualCaptions)
                {
                    if (c == null) continue;
                    c.arabicStyle = new StyleOverrides();
                    c.translationStyle = new StyleOverrides();
                    c.overlayStyle = new StyleOverrides();
                }
            doc.overlays = new List<OverlayEffect>();
            foreach (var e in t.Effects)
            {
                // Transitions and word by word are settings, not switched-on cards.
                if (OverlayCatalog.Find(e.Type) == null) continue;
                bool card = e.Type != CaptionTransitions.Type && e.Type != CaptionWordEffects.Type;
                if (card) OverlayRules.SetEnabled(doc, e.Type, true);
                for (int i = 0; i + 1 < e.Values.Length; i += 2) OverlayRules.Write(doc, e.Type, e.Values[i], e.Values[i + 1]);
            }
            if (t.Place != null && t.Place.Length >= 3)
            {
                var p = doc.captionPlacement ?? new CaptionPlacement();
                p.centerX = t.Place[0]; p.centerY = t.Place[1]; p.scale = t.Place[2];
                p.trDetached = false;
                CaptionPlacements.ApplyToAll(doc, p); // one place for every caption
            }
            doc.templateId = t.Id;
            CaptionStyles.Touch();
            OverlayRules.Touch();
        }

        private static StyleOverrides Values(string[] pairs, CaptionTarget target)
        {
            var values = new StyleOverrides();
            for (int i = 0; i + 1 < pairs.Length; i += 2)
            {
                var f = CaptionStyleSchema.Find(pairs[i]);
                if (f == null || !f.For(target)) continue;
                string v = CaptionStyleSchema.Normalize(f, pairs[i + 1]);
                if (v != null && v != f.Default(target)) values.Set(f.Key, v);
            }
            return values;
        }
    }
}
