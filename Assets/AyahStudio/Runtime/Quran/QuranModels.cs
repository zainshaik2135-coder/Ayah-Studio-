using System;

namespace AyahStudio.Quran
{
    /// <summary>One ayah of the verified dataset. Text is Uthmani script with full diacritics.</summary>
    [Serializable]
    public class AyahRecord
    {
        public int ayah;
        public string text;
        public int wordCount;
    }

    /// <summary>One surah with its ayahs. Names are reference metadata, never Quranic text.</summary>
    [Serializable]
    public class SurahRecord
    {
        public int number;
        public string nameArabic;
        public string transliteration;
        public string nameEnglish;
        public int ayahCount;
        public AyahRecord[] ayahs;
    }

    /// <summary>Root of the bundled Quran JSON. Field names match the generated file exactly.</summary>
    [Serializable]
    public class QuranDatasetFile
    {
        public string edition;
        public string source;
        public string generatedBy;
        public string generatedUtc;
        public int surahCount;
        public int ayahCount;
        public SurahRecord[] surahs;
    }

    /// <summary>
    /// Why the dataset was rejected. A rejected dataset is never used - there is no fallback
    /// text, because substituting invented or partial Quran text is never acceptable.
    /// </summary>
    public enum QuranValidationFailure
    {
        None = 0,
        NotFound = 1,
        Unreadable = 2,
        WrongSurahCount = 3,
        WrongAyahCount = 4,
        SurahNumberingBroken = 5,
        AyahNumberingBroken = 6,
        DeclaredCountsMismatch = 7,
        EmptyAyah = 8,
        MissingNames = 9
    }

    public sealed class QuranValidationResult
    {
        public QuranValidationFailure Failure { get; }
        public string Message { get; }
        public bool IsValid => Failure == QuranValidationFailure.None;

        private QuranValidationResult(QuranValidationFailure failure, string message)
        {
            Failure = failure;
            Message = message;
        }

        public static readonly QuranValidationResult Valid =
            new QuranValidationResult(QuranValidationFailure.None, string.Empty);

        public static QuranValidationResult Invalid(QuranValidationFailure failure, string message) =>
            new QuranValidationResult(failure, message);
    }
}
