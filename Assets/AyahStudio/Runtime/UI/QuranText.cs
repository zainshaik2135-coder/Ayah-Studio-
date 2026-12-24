using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// Shared Quran data and typography for captions. Every script draws word by word: Hafs and
    /// IndoPak with their Unicode fonts through the advanced (HarfBuzz) text generator, QPC V1/V2 with
    /// the page font of the mushaf page each word sits on. Fonts load on first use and stay cached.
    /// </summary>
    public static class QuranText
    {
        private static QuranRepository _repo;
        private static readonly Dictionary<CaptionScript, ScriptText> Scripts = new Dictionary<CaptionScript, ScriptText>();
        private static readonly Dictionary<string, Font> Fonts = new Dictionary<string, Font>();

        /// <summary>Scripts offered in the picker. Uthmani Hafs is no longer offered (user decision).</summary>
        public static readonly CaptionScript[] PickableScripts = { CaptionScript.QpcV2, CaptionScript.QpcV1, CaptionScript.IndoPak };

        /// <summary>Stored value to script; anything else (incl. legacy Hafs) draws as QPC V2.</summary>
        public static CaptionScript Choice(int stored) =>
            stored >= 1 && stored <= 3 ? (CaptionScript)stored : CaptionScript.QpcV2;

        public static QuranRepository Repository =>
            _repo ??= new QuranRepository(Resources.Load<TextAsset>(QuranRepository.ResourcePath));

        private static Translations _translations;

        /// <summary>Bundled translations (catalogue loads on first use; each translation on first show).</summary>
        public static Translations Translations =>
            _translations ??= new Translations(Resources.Load<TextAsset>(Translations.Folder + "index"),
                (s, a) => Repository.MushafIndex(s, a));

        /// <summary>A caption's translation line for the project's chosen translation (empty = none).</summary>
        public static string TranslationFor(ManualCaption c, int translationId)
        {
            if (c == null || translationId <= 0) return string.Empty;
            int words = Repository.GetAyah(c.surah, c.ayah)?.wordCount ?? 0;
            return Translations.ForCaption(c, translationId, words) ?? string.Empty;
        }

        /// <summary>One meaning per recited word when the line is made of them, else null (see Translations.Glosses).</summary>
        public static string[] GlossesFor(ManualCaption c, int translationId) =>
            c == null || translationId <= 0 ? null : Translations.Glosses(c, translationId, Repository.GetAyah(c.surah, c.ayah)?.wordCount ?? 0);

        /// <summary>What each recited word means, in the language of a line that is a sentence (see Translations.Meanings).</summary>
        public static string[] MeaningsFor(ManualCaption c, int translationId) =>
            c == null || translationId <= 0 ? null : Translations.Meanings(c, translationId);

        /// <summary>Font for a translation's script (Noto, bundled per script). Bold falls back to Regular.</summary>
        public static Font TranslationFont(string key, bool bold)
        {
            if (string.IsNullOrEmpty(key)) key = "latin";
            string resource = "fonts/translation/" + key + (bold ? "-Bold" : "-Regular");
            if (Fonts.TryGetValue(resource, out var font)) return font;
            font = Resources.Load<Font>(resource);
            if (font == null && bold) font = TranslationFont(key, false);
            if (font == null) Debug.LogError("[Quran] Translation font missing from build: " + resource);
            Fonts[resource] = font;
            return font;
        }

        public static ScriptText Script(CaptionScript script)
        {
            if (!Scripts.TryGetValue(script, out var text))
            {
                text = new ScriptText(Repository, script);
                Scripts[script] = text;
            }
            return text;
        }

        /// <summary>Font resource for a run: page -1 forces Hafs (the isti'adha in every script).</summary>
        public static string FontResource(CaptionScript script, int page)
        {
            if (page < 0) return "fonts/UthmanicHafs_V22";
            switch (script)
            {
                case CaptionScript.IndoPak: return "fonts/IndoPakNastaleeq";
                case CaptionScript.QpcV1: return page > 0 ? "fonts/qpc-v1/p" + page : "fonts/UthmanicHafs_V22";
                case CaptionScript.QpcV2: return page > 0 ? "fonts/qpc-v2/p" + page : "fonts/UthmanicHafs_V22";
                default: return "fonts/UthmanicHafs_V22";
            }
        }

        /// <summary>Run page for ayah numbers drawn as text (brackets, digits): Hafs has no ornate brackets.</summary>
        public const int NumberPage = -2;
        /// <summary>Run page for QUL's common Quran glyphs (the Bismillah calligraphy U+FDFD, the surah header).</summary>
        public const int CommonPage = -3;
        /// <summary>Run page for QUL's surah name font (U+E001 + surah - 1; U+E000 = the word surah).</summary>
        public const int SurahNamePage = -4;

        public static Font FontFor(CaptionScript script, int page)
        {
            if (page == NumberPage) return TranslationFont("arabic", false);
            if (page == CommonPage || page == SurahNamePage)
            {
                string res = page == CommonPage ? "fonts/quran-common" : "fonts/surah-name-v4";
                if (Fonts.TryGetValue(res, out var f)) return f;
                f = Resources.Load<Font>(res);
                if (f == null) Debug.LogError("[Quran] Font missing from build: " + res);
                return Fonts[res] = f;
            }
            string resource = FontResource(script, page);
            if (Fonts.TryGetValue(resource, out var font)) return font;
            if (PageFonts.IsPaged(script, page))
            {
                if (!PageFonts.Ready(script, page)) return FontFor(CaptionScript.Hafs, 0); // never cached: the page may arrive
                font = new Font(PageFonts.PathOf(script, page)) { name = resource, hideFlags = HideFlags.DontSave };
            }
            else font = Resources.Load<Font>(resource);
            if (font == null) Debug.LogError("[Quran] Font missing from build: " + resource);
            Fonts[resource] = font;
            return font;
        }

        /// <summary>Hafs font + shaping on a plain label (button glyphs).</summary>
        public static void Apply(Label label) => Apply(label, FontFor(CaptionScript.Hafs, 0));

        private static void Apply(Label label, Font font)
        {
            if (font != null) label.style.unityFontDefinition = FontDefinition.FromFont(font);
            label.style.unityTextGenerator = TextGeneratorType.Advanced;
            label.style.unityTextAlign = TextAnchor.MiddleCenter;
        }

        /// <summary>One word in its own font.</summary>
        public static Label Word(GlyphRun run, CaptionScript script, string classes, float fontSize = 0f)
        {
            var label = new Label(run.Text) { pickingMode = PickingMode.Ignore, enableRichText = false };
            UIKit.Classes(label, classes);
            Apply(label, FontFor(script, run.Page));
            // No theme padding/margins: the only space between words is the script's own gap.
            label.style.paddingLeft = 0; label.style.paddingRight = 0;
            label.style.marginLeft = 0; label.style.marginRight = 0;
            if (fontSize > 0f) label.style.fontSize = fontSize;
            return label;
        }

        /// <summary>
        /// Space between words in em, taken from each font's own space glyph: KFGQPC Hafs 450/2048,
        /// IndoPak Nastaleeq 604/2048. QPC page fonts carry a 0.04 em space (their mushaf lines are
        /// justified); 0.1 em keeps words apart the way a printed line reads.
        /// </summary>
        public static float GapEm(CaptionScript script)
        {
            switch (script)
            {
                case CaptionScript.IndoPak: return 0.295f;
                case CaptionScript.QpcV1:
                case CaptionScript.QpcV2: return 0.1f;
                default: return 0.22f;
            }
        }

        /// <summary>Sets the font size of every word in a container and the matching word gap.</summary>
        public static void Size(VisualElement container, CaptionScript script, float fontSize, float gapScale = 1f)
        {
            float half = fontSize * GapEm(script) * 0.5f * gapScale;
            foreach (var child in container.Children())
            {
                child.style.fontSize = fontSize;
                child.style.marginLeft = half;
                child.style.marginRight = half;
            }
        }

        /// <summary>Fills a right-to-left word container (flex row-reverse) with one label per run.</summary>
        public static void Fill(VisualElement container, List<GlyphRun> runs, CaptionScript script, float fontSize, string classes)
        {
            container.Clear();
            if (runs == null) return;
            foreach (var run in runs)
            {
                if (string.IsNullOrEmpty(run.Text)) continue;
                container.Add(Word(run, script, classes, fontSize));
            }
            if (fontSize > 0f) Size(container, script, fontSize);
        }
    }
}
