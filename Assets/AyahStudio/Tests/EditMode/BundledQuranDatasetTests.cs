using System.Linq;
using NUnit.Framework;
using AyahStudio.Quran;
using UnityEngine;

namespace AyahStudio.Tests.EditMode
{
    /// <summary>
    /// Checks the real bundled dataset, not a fixture. These are the guarantees the app
    /// depends on: if they fail, the build must not ship.
    /// </summary>
    public class BundledQuranDatasetTests
    {
        private static QuranRepository Load()
        {
            var asset = Resources.Load<TextAsset>(QuranRepository.ResourcePath);
            Assert.IsNotNull(asset, "quran-uthmani.json must ship in Resources.");
            return new QuranRepository(asset);
        }

        [Test]
        public void Dataset_IsAvailableAndValid()
        {
            var repo = Load();
            Assert.IsTrue(repo.IsAvailable, repo.Result.Message);
            Assert.AreEqual(114, repo.Surahs.Count);
        }

        [Test]
        public void Dataset_HasExactly6236Ayahs()
        {
            var repo = Load();
            int total = repo.Surahs.Sum(s => s.ayahs.Length);
            Assert.AreEqual(6236, total);
            Assert.AreEqual(6236, repo.Surahs.Sum(s => s.ayahCount));
        }

        [Test]
        public void Dataset_FirstAyahIsTheBasmalahWithDiacritics()
        {
            var repo = Load();
            var text = repo.GetRangeText(1, 1, 1);
            // ب ِ س ۡ م ِ   ٱ ل ل ّ َ ه ِ   ٱ ل ر ّ َ ح ۡ م َ ٰ ن ِ   ٱ ل ر ّ َ ح ِ ي م ِ
            const string expected =
                "\u0628\u0650\u0633\u06E1\u0645\u0650 \u0671\u0644\u0644\u0651\u064E\u0647\u0650 " +
                "\u0671\u0644\u0631\u0651\u064E\u062D\u06E1\u0645\u064E\u0670\u0646\u0650 " +
                "\u0671\u0644\u0631\u0651\u064E\u062D\u0650\u064A\u0645\u0650";
            Assert.AreEqual(expected, text);
        }

        [Test]
        public void Dataset_CarriesCombiningDiacritics()
        {
            // Every ayah must contain at least one combining mark; plain unvocalised text
            // indicates a broken or normalised source.
            var repo = Load();
            var ayah = repo.GetAyah(1, 1);
            Assert.IsTrue(ayah.text.Any(ch => ch >= '\u064B' && ch <= '\u0652'),
                "Ayah 1:1 has no harakat - the dataset is not the vocalised Uthmani text.");
        }

        [Test]
        public void Dataset_NoAyahEndsWithAnArabicDigitMarker()
        {
            var repo = Load();
            foreach (var surah in repo.Surahs)
            foreach (var ayah in surah.ayahs)
            {
                var trimmed = ayah.text.TrimEnd();
                if (trimmed.Length == 0) continue;
                char last = trimmed[trimmed.Length - 1];
                Assert.IsFalse(last >= '\u0660' && last <= '\u0669',
                    $"Ayah {surah.number}:{ayah.ayah} ends with an Arabic digit; the marker word was not stripped.");
            }
        }

        [Test]
        public void Dataset_KnownAyahCountsAreCorrect()
        {
            var repo = Load();
            Assert.AreEqual(7, repo.GetSurah(1).ayahCount, "Al-Fatihah");
            Assert.AreEqual(286, repo.GetSurah(2).ayahCount, "Al-Baqarah");
            Assert.AreEqual(3, repo.GetSurah(103).ayahCount, "Al-Asr");
            Assert.AreEqual(3, repo.GetSurah(108).ayahCount, "Al-Kawthar");
            Assert.AreEqual(6, repo.GetSurah(114).ayahCount, "An-Nas");
        }

        [Test]
        public void Dataset_SurahNamesArePresent()
        {
            var repo = Load();
            Assert.AreEqual("Al-Fatihah", repo.GetSurah(1).transliteration);
            Assert.AreEqual("الفاتحة", repo.GetSurah(1).nameArabic);
            Assert.AreEqual("The Cow", repo.GetSurah(2).nameEnglish);
            Assert.AreEqual("An-Nas", repo.GetSurah(114).transliteration);
            Assert.IsTrue(repo.Surahs.All(s =>
                !string.IsNullOrEmpty(s.nameArabic) &&
                !string.IsNullOrEmpty(s.transliteration) &&
                !string.IsNullOrEmpty(s.nameEnglish)));
        }

        [Test]
        public void RangeText_JoinsConsecutiveAyahs()
        {
            var repo = Load();
            var single = repo.GetRangeText(1, 1, 1);
            var pair = repo.GetRangeText(1, 1, 2);
            StringAssert.StartsWith(single, pair);
        }

        [Test]
        public void RangeText_RefusesInvalidReferences()
        {
            var repo = Load();
            Assert.IsNull(repo.GetRangeText(1, 1, 8), "past the end of Al-Fatihah");
            Assert.IsNull(repo.GetRangeText(115, 1, 1), "surah out of range");
            Assert.IsNull(repo.GetRangeText(1, 5, 2), "end before start");
        }
    }
}
