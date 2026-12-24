using System;
using System.Collections.Generic;
using System.Globalization;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    public enum StyleFieldKind { Number, Toggle, Color, Choice }

    /// <summary>
    /// One caption style setting. The Style panel is generated from these, so a new setting needs no
    /// new UI code. Lengths are in REFERENCE units: pixels on a 640 px tall canvas, scaled to the real
    /// canvas when drawn, so preview and export match at any resolution.
    /// </summary>
    public sealed class StyleField
    {
        public string Key;
        public string Label;
        public string Group;
        public StyleFieldKind Kind;
        public string ArabicDefault;
        public string TranslationDefault;
        public float Min, Max, Step = 1f;
        public string Unit = string.Empty;
        public string[] Options = Array.Empty<string>();
        /// <summary>Which text blocks offer it (Arabic-breaking settings are translation only).</summary>
        public bool ForArabic = true, ForTranslation = true;
        /// <summary>Shown only while this toggle is on (e.g. shadow colour needs shadow on).</summary>
        public string ShownWhen;

        public string Default(CaptionTarget t) => t == CaptionTarget.Arabic ? ArabicDefault : TranslationDefault;
        public bool For(CaptionTarget t) => t == CaptionTarget.Arabic ? ForArabic : ForTranslation;
    }

    /// <summary>The caption style settings, grouped as the Style panel shows them.</summary>
    public static class CaptionStyleSchema
    {
        public const string Size = "size", Color = "color", Opacity = "opacity", Bold = "bold", Italic = "italic",
            Caps = "caps", LetterSpacing = "letterSpacing", WordGap = "wordGap",
            ShadowOn = "shadowOn", ShadowColor = "shadowColor", ShadowBlur = "shadowBlur", ShadowDistance = "shadowDistance",
            OutlineOn = "outlineOn", OutlineColor = "outlineColor", OutlineWidth = "outlineWidth",
            Show = "show", Gap = "gap", Position = "position", Font = "font",
            Align = "lineAlign", LineSpacing = "lineSpacing", WordSpacing = "wordSpacing", MaxLines = "maxLines",
            AyahSign = "ayahSign", Digits = "digits", NumberColorOn = "numberColorOn", NumberColor = "numberColor",
            TrNumber = "trNumber", BasmalaStyle = "basmalaStyle", BasmalaSize = "basmalaSize",
            BoxOn = "textBox", BoxColor = "textBoxColor", BoxOpacity = "textBoxOpacity", BoxRadius = "textBoxRadius", BoxPadding = "textBoxPadding"; // "align"/"box*" were removed 2026-12-06: old projects may still hold them

        public const string GroupText = "Text", GroupShadow = "Shadow", GroupOutline = "Outline", GroupLayout = "Layout",
            GroupLines = "Lines", GroupBox = "Box", GroupNumber = "Ayah number";

        /// <summary>Groups in panel order.</summary>
        public static readonly string[] Groups = { GroupText, GroupLines, GroupNumber, GroupLayout, GroupBox, GroupShadow, GroupOutline };

        /// <summary>How the ayah number shows after the ayah's last word (stored in projects: never rename).</summary>
        public static readonly string[] AyahSignOptions = { "Script's sign", "Brackets", "Number only", "Hidden" };
        public static readonly string[] DigitOptions = { "Arabic", "Western", "Persian" };
        /// <summary>A whole Bismillah caption: in the script's words, or as one calligraphy (QUL quran-common U+FDFD).</summary>
        public static readonly string[] BasmalaOptions = { "Script's text", "Calligraphy" };
        /// <summary>The translation's ayah number, before its text. <c>s</c> = surah.</summary>
        public static readonly string[] TrNumberOptions = { "Off", "(5)", "5.", "s:5" };

        /// <summary>A number in the chosen digits.</summary>
        public static string InDigits(int n, string digits)
        {
            string s = n.ToString(CultureInfo.InvariantCulture);
            char zero = digits == DigitOptions[1] ? '0' : digits == DigitOptions[2] ? '\u06F0' : '\u0660';
            var chars = s.ToCharArray();
            for (int i = 0; i < chars.Length; i++) chars[i] = (char)(zero + (chars[i] - '0'));
            return new string(chars);
        }

        /// <summary>The Arabic ayah number as drawn text for a sign choice (null = the script's own sign, "" = none).</summary>
        public static string AyahNumberText(string sign, string digits, int ayah)
        {
            if (sign == AyahSignOptions[3]) return string.Empty;
            // The label holds no letters, so it is laid out left to right: the opening bracket (U+FD3E) on the left.
            if (sign == AyahSignOptions[1]) return "\uFD3E" + InDigits(ayah, digits) + "\uFD3F";
            if (sign == AyahSignOptions[2]) return InDigits(ayah, digits);
            return null;
        }

        /// <summary>The translation with its ayah number in front ("Off" = unchanged).</summary>
        public static string NumberedTranslation(string text, string mode, string digits, int surah, int ayah)
        {
            if (string.IsNullOrEmpty(text) || ayah <= 0 || mode == TrNumberOptions[0] || Array.IndexOf(TrNumberOptions, mode) < 0) return text;
            string n = InDigits(ayah, digits);
            if (mode == TrNumberOptions[1]) return "(" + n + ") " + text;
            if (mode == TrNumberOptions[2]) return n + ". " + text;
            return InDigits(surah, digits) + ":" + n + " " + text;
        }

        /// <summary>Line alignment (stored in projects: never rename).</summary>
        public static readonly string[] AlignOptions = { "Centre", "Right", "Left" };
        /// <summary>Most lines a caption may take; past it the text shrinks to fit. "No limit" = never shrinks.</summary>
        public static readonly string[] MaxLineOptions = { "No limit", "1", "2", "3", "4" };

        /// <summary>The line limit of a choice (0 = none).</summary>
        public static int LineLimit(string choice) => int.TryParse(choice, out int n) ? n : 0;

        public static readonly string[] CapsOptions = { "As written", "UPPER", "lower" };
        public static readonly string[] PositionOptions = { "Below Arabic", "Above Arabic" };
        /// <summary>Translation fonts (stored in projects: never rename). Display fonts cover Latin script only.</summary>
        public static readonly string[] FontOptions = { "Default", "Classic serif", "Book serif" };

        /// <summary>The bundled font key for a translation font choice; other scripts keep their own font.</summary>
        public static string FontKey(string choice, string scriptFont)
        {
            if (!string.IsNullOrEmpty(scriptFont) && scriptFont != "latin") return scriptFont;
            return choice == FontOptions[1] ? "cinzel" : choice == FontOptions[2] ? "garamond" : scriptFont;
        }

        public static readonly IReadOnlyList<StyleField> Fields = new List<StyleField>
        {
            Num(Size, "Size", GroupText, 100, 100, 40, 300, 5, "%"),
            Col(Color, "Colour", GroupText, "#FFFFFF", "#FFFFFF"),
            Cho(Font, "Font", GroupText, FontOptions, 0, arabic: false),
            Num(Opacity, "Opacity", GroupText, 100, 100, 0, 100, 5, "%"),
            Tog(Bold, "Bold", GroupText, false, false, arabic: false),
            Tog(Italic, "Italic", GroupText, false, false, arabic: false),
            Cho(Caps, "Letter case", GroupText, CapsOptions, 0, arabic: false),
            Num(LetterSpacing, "Letter spacing", GroupText, 0, 0, -2, 10, 0.5f, "", arabic: false),
            Num(WordGap, "Word gap", GroupText, 100, 100, 0, 400, 10, "%", translation: false),

            Cho(Align, "Alignment", GroupLines, AlignOptions, 0),
            Num(LineSpacing, "Line spacing", GroupLines, 100, 100, 50, 250, 5, "%"),
            Num(WordSpacing, "Word spacing", GroupLines, 0, 0, -5, 30, 0.5f, "", arabic: false),
            Cho(MaxLines, "Max lines", GroupLines, MaxLineOptions, 0),

            Cho(AyahSign, "Ayah number", GroupNumber, AyahSignOptions, 0, translation: false),
            Cho(TrNumber, "Ayah number", GroupNumber, TrNumberOptions, 0, arabic: false),
            WithTranslationDefault(Cho(Digits, "Digits", GroupNumber, DigitOptions, 0), DigitOptions[1]),
            Cho(BasmalaStyle, "Bismillah", GroupNumber, BasmalaOptions, 0, translation: false),
            Num(BasmalaSize, "Bismillah size", GroupNumber, 100, 100, 50, 250, 5, "%", translation: false),
            Tog(NumberColorOn, "Own colour", GroupNumber, false, false),
            Col(NumberColor, "Number colour", GroupNumber, "#D4AF37", "#D4AF37", NumberColorOn),

            Tog(Show, "Show translation", GroupLayout, true, true, arabic: false),
            Cho(Position, "Position", GroupLayout, PositionOptions, 0, arabic: false),
            Num(Gap, "Space from Arabic", GroupLayout, 6, 6, 0, 60, 1, "", arabic: false),

            Tog(BoxOn, "Box behind text", GroupBox, false, false),
            Col(BoxColor, "Box colour", GroupBox, "#000000", "#000000", BoxOn),
            Num(BoxOpacity, "Box opacity", GroupBox, 60, 60, 0, 100, 5, "%", shownWhen: BoxOn),
            Num(BoxRadius, "Corner roundness", GroupBox, 8, 8, 0, 40, 1, "", shownWhen: BoxOn),
            Num(BoxPadding, "Padding", GroupBox, 8, 6, 0, 40, 1, "", shownWhen: BoxOn),

            Tog(ShadowOn, "Shadow", GroupShadow, true, true),
            Col(ShadowColor, "Shadow colour", GroupShadow, "#000000", "#000000", ShadowOn),
            Num(ShadowBlur, "Shadow blur", GroupShadow, 8, 6, 0, 30, 1, "", shownWhen: ShadowOn),
            Num(ShadowDistance, "Shadow distance", GroupShadow, 2, 1, 0, 20, 0.5f, "", shownWhen: ShadowOn),

            Tog(OutlineOn, "Outline", GroupOutline, false, false),
            Col(OutlineColor, "Outline colour", GroupOutline, "#000000", "#000000", OutlineOn),
            Num(OutlineWidth, "Outline width", GroupOutline, 1, 1, 0.5f, 6, 0.5f, "", shownWhen: OutlineOn),
        };

        private static readonly Dictionary<string, StyleField> ByKey = BuildIndex();

        private static Dictionary<string, StyleField> BuildIndex()
        {
            var map = new Dictionary<string, StyleField>();
            foreach (var f in Fields) map[f.Key] = f;
            return map;
        }

        public static StyleField Find(string key) => key != null && ByKey.TryGetValue(key, out var f) ? f : null;

        public static IEnumerable<StyleField> InGroup(string group, CaptionTarget target)
        {
            foreach (var f in Fields)
                if (f.Group == group && f.For(target)) yield return f;
        }

        /// <summary>Value clamped/validated for its field; null when it cannot be used (unknown key or bad text).</summary>
        public static string Normalize(StyleField f, string value)
        {
            if (f == null || value == null) return null;
            switch (f.Kind)
            {
                case StyleFieldKind.Number:
                    if (!float.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out float n) || float.IsNaN(n)) return null;
                    if (n < f.Min) n = f.Min;
                    if (n > f.Max) n = f.Max;
                    return Format(n);
                case StyleFieldKind.Toggle:
                    return value == "1" || value == "true" ? "1" : value == "0" || value == "false" ? "0" : null;
                case StyleFieldKind.Color:
                    return TryParseColor(value, out _) ? value.ToUpperInvariant() : null;
                default:
                    return Array.IndexOf(f.Options, value) >= 0 ? value : null;
            }
        }

        public static string Format(float n) => n.ToString("0.###", CultureInfo.InvariantCulture);

        public static bool TryParseColor(string hex, out UnityEngine.Color32 c)
        {
            c = new UnityEngine.Color32(255, 255, 255, 255);
            if (string.IsNullOrEmpty(hex) || hex[0] != '#' || hex.Length != 7) return false;
            if (!int.TryParse(hex.Substring(1), NumberStyles.HexNumber, CultureInfo.InvariantCulture, out int v)) return false;
            c = new UnityEngine.Color32((byte)(v >> 16), (byte)(v >> 8), (byte)v, 255);
            return true;
        }

        public static string ToHex(UnityEngine.Color32 c) => "#" + c.r.ToString("X2") + c.g.ToString("X2") + c.b.ToString("X2");

        internal static StyleField Num(string key, string label, string group, float ar, float tr, float min, float max,
            float step, string unit, bool arabic = true, bool translation = true, string shownWhen = null) =>
            new StyleField
            {
                Key = key, Label = label, Group = group, Kind = StyleFieldKind.Number, ArabicDefault = Format(ar),
                TranslationDefault = Format(tr), Min = min, Max = max, Step = step, Unit = unit, ForArabic = arabic,
                ForTranslation = translation, ShownWhen = shownWhen
            };

        private static StyleField Tog(string key, string label, string group, bool ar, bool tr, bool arabic = true) =>
            new StyleField
            {
                Key = key, Label = label, Group = group, Kind = StyleFieldKind.Toggle, ArabicDefault = ar ? "1" : "0",
                TranslationDefault = tr ? "1" : "0", ForArabic = arabic
            };

        internal static StyleField Col(string key, string label, string group, string ar, string tr, string shownWhen = null) =>
            new StyleField
            {
                Key = key, Label = label, Group = group, Kind = StyleFieldKind.Color, ArabicDefault = ar,
                TranslationDefault = tr, ShownWhen = shownWhen
            };

        internal static StyleField Cho(string key, string label, string group, string[] options, int def, bool arabic = true,
            bool translation = true) =>
            new StyleField
            {
                Key = key, Label = label, Group = group, Kind = StyleFieldKind.Choice, Options = options,
                ArabicDefault = options[def], TranslationDefault = options[def], ForArabic = arabic, ForTranslation = translation
            };

        private static StyleField WithTranslationDefault(StyleField f, string value)
        {
            f.TranslationDefault = value;
            return f;
        }
    }
}
