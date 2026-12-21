using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Text;
using UnityEngine;
using AyahStudio.Projects;

namespace AyahStudio.Quran
{
    /// <summary>One bundled translation (catalogue entry written by Tools/build-quran-translations.py).</summary>
    [Serializable]
    public class TranslationInfo
    {
        public int id;
        public string name;
        public string author;
        public string language;
        public bool rtl;
        /// <summary>Font key: Resources fonts/translation/{font}-Regular.ttf (and -Bold when bundled).</summary>
        public string font;
        /// <summary>Word-by-word language used for captions that show part of an ayah; empty = none.</summary>
        public string wbw;
    }

    [Serializable] internal class TranslationIndex { public string source; public string[] wbw; public TranslationInfo[] items; }
    [Serializable] internal class TranslationFile { public int id; public string[] ayahs; }
    [Serializable] internal class WbwAyah { public string[] w; }
    [Serializable] internal class WbwFile { public string lang; public WbwAyah[] ayahs; }

    /// <summary>
    /// Bundled, validated Quran translations (6,236 ayahs each, mushaf order) and word-by-word glosses.
    /// Text is read-only and never generated: a caption covering part of an ayah shows the glosses of
    /// exactly its words; where no gloss data exists for that ayah it shows the whole ayah's translation.
    /// </summary>
    public sealed class Translations
    {
        public const string Folder = "translations/";
        private const int AyahCount = 6236;

        private readonly Dictionary<int, TranslationInfo> _byId = new Dictionary<int, TranslationInfo>();
        private readonly Dictionary<int, string[]> _texts = new Dictionary<int, string[]>();
        private readonly Dictionary<string, WbwAyah[]> _wbw = new Dictionary<string, WbwAyah[]>();
        private readonly Func<int, int, int> _ayahIndex;

        public IReadOnlyList<TranslationInfo> All { get; }
        public string Problem { get; } = string.Empty;

        /// <param name="ayahIndex">(surah, ayah) -> 0-based mushaf index, or -1 when the reference is invalid.</param>
        public Translations(TextAsset index, Func<int, int, int> ayahIndex)
        {
            _ayahIndex = ayahIndex;
            var list = new List<TranslationInfo>();
            All = list;
            if (index == null) { Problem = "Translations are missing from the app."; return; }
            var parsed = JsonUtility.FromJson<TranslationIndex>(index.text);
            if (parsed?.items == null) { Problem = "The translation list failed to load."; return; }
            foreach (var t in parsed.items)
            {
                if (t == null || t.id <= 0 || _byId.ContainsKey(t.id)) continue;
                _byId[t.id] = t;
                list.Add(t);
            }
        }

        public TranslationInfo Find(int id) => _byId.TryGetValue(id, out var t) ? t : null;

        /// <summary>The whole ayah's translation; null when unavailable (missing file, failed validation).</summary>
        public string Ayah(int translationId, int surah, int ayah)
        {
            var texts = Texts(translationId);
            int i = _ayahIndex(surah, ayah);
            return texts == null || i < 0 || i >= texts.Length ? null : texts[i];
        }

        /// <summary>Glosses for canonical words [from..to] of an ayah; null when this ayah has no gloss data.</summary>
        public string Words(string wbwLanguage, int surah, int ayah, int from, int to)
        {
            if (string.IsNullOrEmpty(wbwLanguage)) return null;
            var data = Wbw(wbwLanguage);
            int i = _ayahIndex(surah, ayah);
            if (data == null || i < 0 || i >= data.Length) return null;
            var w = data[i]?.w;
            if (w == null || w.Length == 0 || from < 0 || to >= w.Length || from > to) return null;
            var sb = new StringBuilder();
            for (int k = from; k <= to; k++)
            {
                if (string.IsNullOrEmpty(w[k])) continue;
                if (sb.Length > 0) sb.Append(' ');
                sb.Append(w[k]);
            }
            return sb.ToString();
        }

        /// <summary>
        /// What a caption's translation line shows. The user's own wording wins; Bismillah is ayah 1:1;
        /// the isti'adha is not an ayah (no verified translation is bundled) and silence shows nothing.
        /// </summary>
        public string ForCaption(ManualCaption c, int translationId, int wordCount)
        {
            if (c == null || translationId <= 0) return string.Empty;
            if (!string.IsNullOrEmpty(c.translationText)) return c.translationText;
            var info = Find(translationId);
            if (info == null) return string.Empty;
            switch (c.kind)
            {
                case ManualCaptionKind.Phrase:
                    if (c.phraseKey == ManualCaption.PhraseBismillah && c.phraseWords > 0)
                    {
                        string some = Words(info.wbw, 1, 1, c.startWord, c.startWord + c.phraseWords - 1);
                        if (!string.IsNullOrEmpty(some)) return some;
                    }
                    return c.phraseKey == ManualCaption.PhraseBismillah ? Ayah(translationId, 1, 1) ?? string.Empty : string.Empty;
                case ManualCaptionKind.Words:
                    bool whole = c.startWord <= 0 && c.endWord >= wordCount - 1;
                    if (!whole)
                    {
                        string part = Words(info.wbw, c.surah, c.ayah, c.startWord, c.endWord);
                        if (!string.IsNullOrEmpty(part)) return part;
                    }
                    return Ayah(translationId, c.surah, c.ayah) ?? string.Empty;
                default:
                    return string.Empty;
            }
        }

        /// <summary>
        /// The meanings a caption's line is made of, one per recited word (empty = none bundled for that word); null
        /// when the line is a sentence (a whole ayah, the user's own wording).
        /// </summary>
        public string[] Glosses(ManualCaption c, int translationId, int wordCount)
        {
            if (c == null || c.kind != ManualCaptionKind.Words || !string.IsNullOrEmpty(c.translationText)) return null;
            if (c.startWord <= 0 && c.endWord >= wordCount - 1) return null;
            var info = Find(translationId);
            if (info == null || string.IsNullOrEmpty(Words(info.wbw, c.surah, c.ayah, c.startWord, c.endWord))) return null;
            var list = new string[c.endWord - c.startWord + 1];
            for (int k = 0; k < list.Length; k++)
                list[k] = Words(info.wbw, c.surah, c.ayah, c.startWord + k, c.startWord + k) ?? string.Empty;
            return list;
        }

        /// <summary>
        /// The bundled meaning of each recited word of a caption whose line is a sentence, in the sentence's own language
        /// (empty = none for that word); null when there are none. Never shown: they only tell which words of the
        /// sentence belong to which recited word.
        /// </summary>
        public string[] Meanings(ManualCaption c, int translationId)
        {
            var info = Find(translationId);
            if (c == null || info == null) return null;
            int surah = c.surah, ayah = c.ayah, from = c.startWord, to = c.endWord;
            if (c.kind == ManualCaptionKind.Phrase && c.phraseKey == ManualCaption.PhraseBismillah && c.phraseWords == 0) (surah, ayah, from, to) = (1, 1, 0, 3);
            else if (c.kind != ManualCaptionKind.Words) return null;
            if (string.IsNullOrEmpty(Words(info.wbw, surah, ayah, from, to))) return null;
            var list = new string[to - from + 1];
            for (int k = 0; k < list.Length; k++) list[k] = Words(info.wbw, surah, ayah, from + k, from + k) ?? string.Empty;
            return list;
        }

        /// <summary>True when a caption of part of this ayah can show only its own words' meaning.</summary>
        public bool HasWordMeanings(int translationId, int surah, int ayah)
        {
            var info = Find(translationId);
            return info != null && Words(info.wbw, surah, ayah, 0, 0) != null;
        }

        private string[] Texts(int id)
        {
            if (_texts.TryGetValue(id, out var texts)) return texts;
            texts = null;
            var file = Load<TranslationFile>("t" + id);
            if (file?.ayahs != null && file.ayahs.Length == AyahCount && file.id == id) texts = file.ayahs;
            else Debug.LogError("[Quran] Translation " + id + " failed validation; not shown.");
            _texts[id] = texts;
            return texts;
        }

        private WbwAyah[] Wbw(string lang)
        {
            if (_wbw.TryGetValue(lang, out var data)) return data;
            data = null;
            var file = Load<WbwFile>("wbw-" + lang);
            if (file?.ayahs != null && file.ayahs.Length == AyahCount && file.lang == lang) data = file.ayahs;
            else Debug.LogError("[Quran] Word-by-word '" + lang + "' failed validation; not shown.");
            _wbw[lang] = data;
            return data;
        }

        private static T Load<T>(string name) where T : class
        {
            var asset = Resources.Load<TextAsset>(Folder + name);
            if (asset == null) return null;
            try
            {
                using var input = new MemoryStream(asset.bytes);
                using var gz = new GZipStream(input, CompressionMode.Decompress);
                using var reader = new StreamReader(gz, Encoding.UTF8);
                return JsonUtility.FromJson<T>(reader.ReadToEnd());
            }
            catch (Exception e)
            {
                Debug.LogError("[Quran] Could not read " + name + ": " + e.Message);
                return null;
            }
            finally
            {
                Resources.UnloadAsset(asset);
            }
        }
    }
}
