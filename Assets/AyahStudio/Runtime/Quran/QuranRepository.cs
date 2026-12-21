using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace AyahStudio.Quran
{
    /// <summary>
    /// Access to the verified Quran dataset. Loads the bundled JSON once, validates it, and
    /// refuses to serve any text if validation fails - there is no fallback text source.
    ///
    /// Ayah text is never stored in captions. Captions hold only a surah/ayah reference, so
    /// corrections to the dataset propagate to every caption automatically.
    /// </summary>
    public sealed class QuranRepository
    {
        public const string ResourcePath = "quran-uthmani";

        private readonly TextAsset _asset;
        private QuranDatasetFile _file;
        private QuranValidationResult _result = QuranValidationResult.Invalid(
            QuranValidationFailure.NotFound, "The Quran dataset has not been loaded.");

        /// <param name="asset">The bundled dataset. Null means it is absent from the build.</param>
        public QuranRepository(TextAsset asset)
        {
            _asset = asset;
            Load();
        }

        public QuranValidationResult Result => _result;
        public bool IsAvailable => _result.IsValid;

        public string Edition => IsAvailable ? _file.edition : string.Empty;

        public IReadOnlyList<SurahRecord> Surahs =>
            IsAvailable ? _file.surahs : Array.Empty<SurahRecord>();

        private void Load()
        {
            if (_asset == null)
            {
                _result = QuranValidationResult.Invalid(QuranValidationFailure.NotFound,
                    "The Quran dataset is missing from the build.");
                Debug.LogError("[Quran] Dataset resource not found. Quran captions are unavailable.");
                return;
            }

            QuranDatasetFile parsed;
            try
            {
                parsed = JsonUtility.FromJson<QuranDatasetFile>(_asset.text);
            }
            catch (Exception error)
            {
                _result = QuranValidationResult.Invalid(QuranValidationFailure.Unreadable,
                    "The Quran dataset could not be read: " + error.Message);
                Debug.LogError("[Quran] " + _result.Message);
                return;
            }

            _result = QuranValidator.Validate(parsed);
            if (!_result.IsValid)
            {
                _file = null;
                Debug.LogError("[Quran] Dataset rejected: " + _result.Message);
                return;
            }

            _file = parsed;
            Debug.Log($"[Quran] Dataset accepted: {_file.surahCount} surahs, {_file.ayahCount} ayahs.");
        }

        public SurahRecord GetSurah(int surahNumber)
        {
            if (!IsAvailable) return null;
            if (surahNumber < 1 || surahNumber > _file.surahs.Length) return null;
            return _file.surahs[surahNumber - 1];
        }

        private int[] _surahStart;

        /// <summary>0-based position of an ayah in mushaf order (0..6235), or -1 for an invalid reference.</summary>
        public int MushafIndex(int surahNumber, int ayahNumber)
        {
            var surah = GetSurah(surahNumber);
            if (surah?.ayahs == null || ayahNumber < 1 || ayahNumber > surah.ayahs.Length) return -1;
            if (_surahStart == null)
            {
                var starts = new int[_file.surahs.Length];
                int total = 0;
                for (int i = 0; i < starts.Length; i++) { starts[i] = total; total += _file.surahs[i].ayahs?.Length ?? 0; }
                _surahStart = starts;
            }
            return _surahStart[surahNumber - 1] + ayahNumber - 1;
        }

        public AyahRecord GetAyah(int surahNumber, int ayahNumber)
        {
            var surah = GetSurah(surahNumber);
            if (surah?.ayahs == null) return null;
            if (ayahNumber < 1 || ayahNumber > surah.ayahs.Length) return null;
            return surah.ayahs[ayahNumber - 1];
        }

        public bool IsValidReference(int surah, int startAyah, int endAyah) =>
            IsAvailable && QuranValidator.IsValidReference(_file.surahs, surah, startAyah, endAyah);

        /// <summary>
        /// The Uthmani text for an ayah range, joined with a space. Returns null when the
        /// dataset is unavailable or the reference is invalid - never partial or substitute text.
        /// </summary>
        public string GetRangeText(int surah, int startAyah, int endAyah)
        {
            if (!IsValidReference(surah, startAyah, endAyah)) return null;
            var record = GetSurah(surah);
            var builder = new StringBuilder();
            for (int a = startAyah; a <= endAyah; a++)
            {
                if (builder.Length > 0) builder.Append(' ');
                builder.Append(record.ayahs[a - 1].text);
            }
            return builder.ToString();
        }

        /// <summary>Number of words in an ayah range, used by Phase 7 word highlighting.</summary>
        public int GetWordCount(int surah, int startAyah, int endAyah)
        {
            if (!IsValidReference(surah, startAyah, endAyah)) return 0;
            var record = GetSurah(surah);
            int count = 0;
            for (int a = startAyah; a <= endAyah; a++) count += record.ayahs[a - 1].wordCount;
            return count;
        }

        /// <summary>Human label such as "Al-Fatihah 1:1" or "Al-Baqarah 2:1-5".</summary>
        public string DescribeRange(int surah, int startAyah, int endAyah)
        {
            var record = GetSurah(surah);
            if (record == null) return $"Surah {surah}";
            return startAyah == endAyah
                ? $"{record.transliteration} {surah}:{startAyah}"
                : $"{record.transliteration} {surah}:{startAyah}-{endAyah}";
        }
    }
}
