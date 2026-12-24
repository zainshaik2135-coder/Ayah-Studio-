using System.Collections.Generic;

namespace AyahStudio.Editor
{
    /// <summary>The two halves of the effects tab: drawn on the video, or on the captions.</summary>
    public enum EffectSection { Video, Text }

    /// <summary>One effect the effects tab offers: its id, name, settings (rendered by the panel) and place.</summary>
    public sealed class OverlayDef
    {
        public string Type;
        public string Label;
        public IReadOnlyList<StyleField> Fields;
        public EffectSection Section;
        /// <summary>The chip it is found under.</summary>
        public string Group;
        /// <summary>Video effects are drawn in this order, whatever order they were switched on in.</summary>
        public int Slot;
        /// <summary>The picture changes with time while it is on.</summary>
        public bool Moves;
        /// <summary>Settings its small preview box uses instead of the defaults (key, value).</summary>
        public string[] Sample;
        /// <summary>A Node-style effect: its pass in AyahNodeFx.shader (-1 = one of ours).</summary>
        public int Pass = -1;
        public bool Node => Pass >= 0;
        /// <summary>Can lie on the video, the Arabic and the translation (its own switches for each).</summary>
        public bool PicksTarget => Section == EffectSection.Video && OverlayCatalog.FindField(this, OverlayCatalog.OnVideo) != null;
    }

    /// <summary>
    /// Every effect the app knows. To add a video effect: append an <see cref="OverlayDef"/> here and register a
    /// renderer for the same type id in <c>AyahStudio.Media.OverlayProcessor</c>. Text effects are drawn by the caption
    /// layer (<c>TextLook</c>, AyahTextGlow.shader). The panel, saving and undo need no change.
    /// </summary>
    public static class OverlayCatalog
    {
        public const string TextGlow = "textGlow";
        // Text glow settings (stored in projects: never rename). Colour reuses GlowColor, intensity GlowIntensity.
        public const string OnVideo = "video"; // with TextGlowArabic / TextGlowTranslation: what an effect lies on
        public const string TextGlowArabic = "arabic", TextGlowTranslation = "translation", TextGlowScattering = "scattering",
            TextGlowLow = "low", TextGlowHigh = "high";
        // Legacy keys (read only): "target" = "Translation only" meant the Arabic did not glow; "preserve" is ignored.
        public const string LegacyTarget = "target", LegacyTargetTranslation = "Translation only";
        public static readonly string[] OffOn = { "Off", "On" };
        /// <summary>The glow sample's swatches.</summary>
        public static readonly string[] TextGlowSwatches =
            { "#FFFFFF", "#FFD973", "#FF8C33", "#FF4D4D", "#FF5999", "#B373FF", "#59BFFF", "#66FF99" };
        public const string GroupMain = "Overlay";

        // Effect ids and setting keys (stored in projects: never rename). A video effect's keys are its shader's names too.
        public const string Snow = "fxSnow", Rain = "fxRain", Dots = "fxDots", Blur = "fxBlur", BlackWhite = "fxBw",
            Vignette = "fxVignette", Film = "fxFilm", LightLeak = "fxLeak", Glitch = "fxGlitch",
            TextSweep = "textSweep", TextGold = "textGold", TextGlitch = "textGlitch", Zoom = "fxZoom", Cuts = "fxCuts", Streak = "fxStreak",
            Dim = "fxDim";
        public const string Amount = "amount", Size = "size", Speed = "speed", Shape = "shape", Wind = "wind", Strength = "strength",
            Contrast = "contrast", Brightness = "brightness", Grain = "grain", Often = "often", Split = "split",
            Width = "width", Every = "every", Light = "light", Dark = "dark",
            Cut = "cut", Length = "length", FadeIn = "fadeIn", FadeOut = "fadeOut", Fade = "fade",
            Tint = "tint", Clips = "clips", AtCaptions = "atCaptions", Threshold = "threshold", Reach = "reach",
            Softness = "softness";
        /// <summary>Dim layer: even, or darkest at one side / the middle and fading out (index = shader's _shape).</summary>
        public static readonly string[] DimShapes = { "Even", "Bottom", "Top", "Middle", "Left", "Right" };
        public const string CameraGroup = "Camera", CutsGroup = "Cuts and fades", BasicsGroup = "Basics";
        public static readonly string[] CutKinds = { "None", "Flash", "Dip to black", "Glitch" };
        public static readonly string[] ClipChoices = { "All clips", "First clip only" };
        // Groups follow Node Video's effect menu (UI only, never stored).
        public const string Weather = "Nature", FilmGroup = "Stylize", LightGroup = "Shine", ColourGroup = "Colour correction",
            GlitchGroup = "Glitch", BlurGroup = "Blur", RgbGroup = "RGB", DistortGroup = "Distort";
        public static readonly string[] SnowShapes = { "Dots", "Flakes" };

        private static StyleField Percent(string key, string label, float value, float min = 0, float max = 100) =>
            CaptionStyleSchema.Num(key, label, GroupMain, value, value, min, max, 1, "%");
        private static StyleField Colour(string hex, string label = "Colour", string key = GlowColor) =>
            CaptionStyleSchema.Col(key, label, GroupMain, hex, hex);
        private static StyleField OnArabic() => CaptionStyleSchema.Cho(TextGlowArabic, "Arabic", GroupMain, OffOn, 1);
        private static StyleField OnTranslation() => CaptionStyleSchema.Cho(TextGlowTranslation, "Translation", GroupMain, OffOn, 1);

        // Shared setting keys (stored in projects: never rename).
        public const string GlowIntensity = "intensity", GlowColor = "color";

        /// <summary>Ours first, then Node Video's (<see cref="NodeEffects"/>).</summary>
        public static readonly IReadOnlyList<OverlayDef> All = Join(new List<OverlayDef>
        {
            new OverlayDef
            {
                // A colour laid over the video (under the captions) so the text reads on any picture.
                Type = Dim, Label = "Dim layer", Group = BasicsGroup, Slot = 6500, Sample = new[] { Shape, "Bottom" },
                Fields = new List<StyleField>
                {
                    Percent(Amount, "Strength", 50),
                    Colour("#000000"),
                    CaptionStyleSchema.Cho(Shape, "Shape", GroupMain, DimShapes, 0),
                    Percent(Size, "Reach", 75, 5, 100),
                    Percent(Softness, "Softness", 100),
                }
            },
            new OverlayDef
            {
                Type = TextGlow, Label = "Text glow", Section = EffectSection.Text, Group = LightGroup,
                Fields = new List<StyleField>
                {
                    CaptionStyleSchema.Cho(TextGlowArabic, "Arabic", GroupMain, OffOn, 1),
                    CaptionStyleSchema.Cho(TextGlowTranslation, "Translation", GroupMain, OffOn, 1),
                    CaptionStyleSchema.Num(TextGlowScattering, "Scattering", GroupMain, 10, 10, 1, 10, 0.01f, ""),
                    CaptionStyleSchema.Num(TextGlowLow, "Threshold low", GroupMain, 0.1f, 0.1f, 0, 1, 0.01f, ""),
                    CaptionStyleSchema.Num(TextGlowHigh, "Threshold high", GroupMain, 1, 1, 0, 1, 0.01f, ""),
                    CaptionStyleSchema.Num(GlowIntensity, "Intensity", GroupMain, 0.6f, 0.6f, 0, 10, 0.1f, ""),
                    CaptionStyleSchema.Col(GlowColor, "Glow colour", GroupMain, "#FFFFFF", "#FFFFFF"),
                }
            },
            new OverlayDef
            {
                Type = TextSweep, Label = "Text light sweep", Section = EffectSection.Text, Group = LightGroup, Moves = true,
                Sample = new[] { Every, "2" },
                Fields = new List<StyleField>
                {
                    OnArabic(), OnTranslation(),
                    Percent(Strength, "Strength", 80),
                    Percent(Width, "Width", 35, 5),
                    CaptionStyleSchema.Num(Every, "Every", GroupMain, 4, 4, 1.5f, 12, 0.5f, " s"),
                    Colour("#FFD166"),
                }
            },
            new OverlayDef
            {
                Type = TextGold, Label = "Gold text", Section = EffectSection.Text, Group = ColourGroup,
                Fields = new List<StyleField>
                {
                    OnArabic(), OnTranslation(),
                    Percent(Strength, "Strength", 100),
                    Colour("#FFF1B8", "Light gold", Light),
                    Colour("#B9812A", "Dark gold", Dark),
                }
            },
            new OverlayDef
            {
                Type = TextGlitch, Label = "Text glitch", Section = EffectSection.Text, Group = GlitchGroup, Moves = true,
                Sample = new[] { Often, "100", Strength, "80" },
                Fields = new List<StyleField>
                {
                    OnArabic(), OnTranslation(),
                    Percent(Strength, "Strength", 45),
                    Percent(Often, "How often", 60),
                    Percent(Split, "Colour split", 50),
                }
            },

            // ---- video: Slot = camera, blur, colour, particles, light, film, glitch, cuts
            new OverlayDef
            {
                Type = Zoom, Label = "Slow zoom", Group = CameraGroup, Slot = 500, Moves = true, Sample = new[] { Speed, "40" },
                Fields = new List<StyleField>
                {
                    // Speed: % larger every 10 s; it starts again with every clip and stops growing at Amount.
                    CaptionStyleSchema.Num(Speed, "Speed", GroupMain, 2.5f, 2.5f, 0.5f, 40, 0.5f, "%"),
                    Percent(Amount, "Largest", 12, 1, 40),
                }
            },
            new OverlayDef
            {
                // Bright parts of the picture drawn out into a long sideways streak, like an anamorphic lens.
                Type = Streak, Label = "Light streak", Group = LightGroup, Slot = 4100, Sample = new[] { Amount, "100" },
                Fields = new List<StyleField>
                {
                    Percent(Amount, "Strength", 60, 0, 200), Percent(Reach, "Length", 60, 10, 100),
                    Percent(Threshold, "Brightest only", 70, 0, 95), Colour("#5CC8FF"),
                }
            },
            new OverlayDef
            {
                Type = Cuts, Label = "Cuts and fades", Group = CutsGroup, Slot = 7000, Moves = true,
                Fields = new List<StyleField>
                {
                    CaptionStyleSchema.Cho(Cut, "At cuts", GroupMain, CutKinds, 1),
                    CaptionStyleSchema.Cho(AtCaptions, "Also when a caption changes", GroupMain, OffOn, 0),
                    CaptionStyleSchema.Num(Length, "Cut length", GroupMain, 0.7f, 0.7f, 0.1f, 2, 0.05f, " s"),
                    Colour("#EAF2FF", "Flash colour"),
                    CaptionStyleSchema.Cho(FadeIn, "Fade in at start", GroupMain, OffOn, 1),
                    CaptionStyleSchema.Cho(FadeOut, "Fade out at end", GroupMain, OffOn, 1),
                    CaptionStyleSchema.Num(Fade, "Fade length", GroupMain, 0.5f, 0.5f, 0.1f, 3, 0.05f, " s"),
                }
            },
            new OverlayDef
            {
                Type = Snow, Label = "Snowfall", Group = Weather, Slot = 3000, Moves = true, Sample = new[] { Shape, "Flakes", Amount, "60" },
                Fields = new List<StyleField>
                {
                    CaptionStyleSchema.Cho(Shape, "Shape", GroupMain, SnowShapes, 0),
                    Percent(Amount, "Amount", 45), Percent(Size, "Size", 100, 30, 300), Percent(Speed, "Speed", 100, 10, 300), Colour("#FFFFFF"),
                }
            },
            new OverlayDef
            {
                Type = Rain, Label = "Rain", Group = Weather, Slot = 3100, Moves = true, Sample = new[] { Strength, "100" },
                Fields = new List<StyleField>
                {
                    Percent(Amount, "Amount", 60), Percent(Strength, "Strength", 70), Percent(Size, "Drop length", 100, 30, 300),
                    Percent(Speed, "Speed", 100, 30, 200), Percent(Wind, "Wind", 12, -60, 60), Colour("#DCE8F5"),
                }
            },
            new OverlayDef
            {
                Type = Dots, Label = "Glowing dots", Group = Weather, Slot = 3200, Moves = true, Sample = new[] { Amount, "60", Speed, "250" },
                Fields = new List<StyleField>
                {
                    Percent(Amount, "Amount", 35), Percent(Size, "Size", 100, 30, 300), Percent(Speed, "Speed", 100, 10, 400), Colour("#FFFFFF"),
                }
            },
            new OverlayDef
            {
                Type = BlackWhite, Label = "Black and white", Group = ColourGroup, Slot = 2000,
                Fields = new List<StyleField>
                {
                    Percent(Amount, "Amount", 100), Percent(Brightness, "Brightness", 0, -100), Percent(Contrast, "Contrast", 10, -50),
                    Colour("#FFFFFF", "Shadow tint", Tint),
                    CaptionStyleSchema.Cho(Clips, "Clips", GroupMain, ClipChoices, 0),
                }
            },
            new OverlayDef
            {
                Type = Vignette, Label = "Soft vignette", Group = FilmGroup, Slot = 2100, Sample = new[] { Amount, "100" },
                Fields = new List<StyleField> { Percent(Amount, "Amount", 75), Percent(Size, "Size", 50) }
            },
            new OverlayDef
            {
                Type = Blur, Label = "Soft blur", Group = BlurGroup, Slot = 1000, Sample = new[] { Amount, "70" },
                Fields = new List<StyleField> { Percent(Amount, "Amount", 40) }
            },
            new OverlayDef
            {
                Type = LightLeak, Label = "Light leak", Group = LightGroup, Slot = 4000, Moves = true, Sample = new[] { Speed, "250" },
                Fields = new List<StyleField> { Percent(Strength, "Strength", 50), Percent(Speed, "Speed", 100, 10, 400), Colour("#FF6A2B") }
            },
            new OverlayDef
            {
                Type = Film, Label = "Film scratches", Group = FilmGroup, Slot = 5000, Moves = true, Sample = new[] { Amount, "100", Strength, "100" },
                Fields = new List<StyleField> { Percent(Strength, "Strength", 70), Percent(Amount, "Amount", 50), Percent(Grain, "Grain", 30) }
            },
            new OverlayDef
            {
                Type = Glitch, Label = "Glitch", Group = GlitchGroup, Slot = 6000, Moves = true, Sample = new[] { Often, "100", Strength, "100" },
                Fields = new List<StyleField> { Percent(Strength, "Strength", 50), Percent(Often, "How often", 60), Percent(Split, "Colour split", 50) }
            },
        });

        private static List<OverlayDef> Join(List<OverlayDef> ours)
        {
            ours.AddRange(NodeEffects.All);
            return ours;
        }

        /// <summary>One half of the tab, in catalog order.</summary>
        public static IEnumerable<OverlayDef> In(EffectSection section)
        {
            foreach (var d in All) if (d.Section == section) yield return d;
        }

        public static OverlayDef Find(string type)
        {
            foreach (var d in All) if (d.Type == type) return d;
            // Not a card of the Overlay tab, but stored and scoped by the same rules.
            return type == CaptionTransitions.Type ? CaptionTransitions.Def : type == CaptionWordEffects.Type ? CaptionWordEffects.Def : null;
        }

        public static StyleField FindField(OverlayDef def, string key)
        {
            if (def != null) foreach (var f in def.Fields) if (f.Key == key) return f;
            return null;
        }
    }
}
