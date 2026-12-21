using System.Collections.Generic;

namespace AyahStudio.Quran
{
    /// <summary>
    /// Verification of a loaded Quran dataset. Runs once at initialisation.
    ///
    /// Rules enforced:
    ///   - exactly 114 surahs, numbered 1..114 in order
    ///   - exactly 6,236 ayahs in total
    ///   - each surah's ayahs numbered 1..N contiguously
    ///   - declared counts match the actual arrays
    ///   - no empty ayah text
    ///   - surah names all present
    ///
    /// Pure and dependency-free so it can be unit tested without Unity.
    /// </summary>
    public static class QuranValidator
    {
        public const int ExpectedSurahs = 114;
        public const int ExpectedAyahs = 6236;

        public static QuranValidationResult Validate(QuranDatasetFile file)
        {
            if (file == null)
                return QuranValidationResult.Invalid(QuranValidationFailure.NotFound,
                    "The Quran dataset could not be loaded.");

            if (file.surahs == null)
                return QuranValidationResult.Invalid(QuranValidationFailure.Unreadable,
                    "The Quran dataset is missing its surah list.");

            if (file.surahs.Length != ExpectedSurahs)
                return QuranValidationResult.Invalid(QuranValidationFailure.WrongSurahCount,
                    $"The Quran dataset has {file.surahs.Length} surahs; {ExpectedSurahs} are required.");

            if (file.surahCount != ExpectedSurahs || file.ayahCount != ExpectedAyahs)
                return QuranValidationResult.Invalid(QuranValidationFailure.DeclaredCountsMismatch,
                    $"The Quran dataset declares {file.surahCount} surahs and {file.ayahCount} ayahs; " +
                    $"{ExpectedSurahs} and {ExpectedAyahs} are required.");

            int total = 0;
            for (int i = 0; i < file.surahs.Length; i++)
            {
                var surah = file.surahs[i];
                int expectedNumber = i + 1;

                if (surah == null)
                    return QuranValidationResult.Invalid(QuranValidationFailure.Unreadable,
                        $"Surah {expectedNumber} is missing from the dataset.");

                if (surah.number != expectedNumber)
                    return QuranValidationResult.Invalid(QuranValidationFailure.SurahNumberingBroken,
                        $"Surah numbering is broken: expected surah {expectedNumber}, found {surah.number}.");

                if (string.IsNullOrEmpty(surah.nameArabic) ||
                    string.IsNullOrEmpty(surah.transliteration) ||
                    string.IsNullOrEmpty(surah.nameEnglish))
                    return QuranValidationResult.Invalid(QuranValidationFailure.MissingNames,
                        $"Surah {expectedNumber} is missing its name.");

                if (surah.ayahs == null)
                    return QuranValidationResult.Invalid(QuranValidationFailure.Unreadable,
                        $"Surah {expectedNumber} has no ayah list.");

                if (surah.ayahCount != surah.ayahs.Length)
                    return QuranValidationResult.Invalid(QuranValidationFailure.DeclaredCountsMismatch,
                        $"Surah {expectedNumber} declares {surah.ayahCount} ayahs but contains {surah.ayahs.Length}.");

                for (int a = 0; a < surah.ayahs.Length; a++)
                {
                    var ayah = surah.ayahs[a];
                    int expectedAyah = a + 1;

                    if (ayah == null)
                        return QuranValidationResult.Invalid(QuranValidationFailure.Unreadable,
                            $"Surah {expectedNumber} ayah {expectedAyah} is missing.");

                    if (ayah.ayah != expectedAyah)
                        return QuranValidationResult.Invalid(QuranValidationFailure.AyahNumberingBroken,
                            $"Ayah numbering is broken in surah {expectedNumber}: " +
                            $"expected ayah {expectedAyah}, found {ayah.ayah}.");

                    if (string.IsNullOrWhiteSpace(ayah.text))
                        return QuranValidationResult.Invalid(QuranValidationFailure.EmptyAyah,
                            $"Surah {expectedNumber} ayah {expectedAyah} has no text.");
                }

                total += surah.ayahs.Length;
            }

            if (total != ExpectedAyahs)
                return QuranValidationResult.Invalid(QuranValidationFailure.WrongAyahCount,
                    $"The Quran dataset contains {total} ayahs; {ExpectedAyahs} are required.");

            return QuranValidationResult.Valid;
        }

        /// <summary>Validates a surah/ayah reference against the dataset's actual contents.</summary>
        public static bool IsValidReference(IReadOnlyList<SurahRecord> surahs, int surah, int startAyah, int endAyah)
        {
            if (surahs == null || surah < 1 || surah > surahs.Count) return false;
            var s = surahs[surah - 1];
            if (s?.ayahs == null) return false;
            if (startAyah < 1 || endAyah < startAyah || endAyah > s.ayahs.Length) return false;
            return true;
        }
    }
}
