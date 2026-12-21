using System.Linq;
using NUnit.Framework;
using AyahStudio.Quran;

namespace AyahStudio.Tests.EditMode
{
    public class QuranValidatorTests
    {
        private static QuranDatasetFile Valid()
        {
            var surahs = new SurahRecord[114];
            for (int s = 1; s <= 114; s++)
            {
                int count = s == 114 ? 21 : 55; // 113*55 + 21 = 6236
                surahs[s - 1] = new SurahRecord
                {
                    number = s,
                    nameArabic = "س",
                    transliteration = "S" + s,
                    nameEnglish = "E" + s,
                    ayahCount = count,
                    ayahs = Enumerable.Range(1, count)
                        .Select(a => new AyahRecord { ayah = a, text = "نص", wordCount = 1 })
                        .ToArray()
                };
            }
            return new QuranDatasetFile
            {
                surahCount = 114,
                ayahCount = surahs.Sum(x => x.ayahs.Length),
                surahs = surahs
            };
        }

        [Test]
        public void NullDataset_IsRejected()
        {
            var r = QuranValidator.Validate(null);
            Assert.IsFalse(r.IsValid);
            Assert.AreEqual(QuranValidationFailure.NotFound, r.Failure);
        }

        [Test]
        public void NullSurahArray_IsRejected()
        {
            var r = QuranValidator.Validate(new QuranDatasetFile { surahCount = 114, ayahCount = 6236 });
            Assert.IsFalse(r.IsValid);
            Assert.AreEqual(QuranValidationFailure.Unreadable, r.Failure);
        }

        [Test]
        public void TooFewSurahs_IsRejected()
        {
            var file = Valid();
            file.surahs = file.surahs.Take(113).ToArray();
            var r = QuranValidator.Validate(file);
            Assert.AreEqual(QuranValidationFailure.WrongSurahCount, r.Failure);
            StringAssert.Contains("113", r.Message);
        }

        [Test]
        public void BrokenSurahNumbering_IsRejected()
        {
            var file = Valid();
            file.surahs[4].number = 99;
            Assert.AreEqual(QuranValidationFailure.SurahNumberingBroken, QuranValidator.Validate(file).Failure);
        }

        [Test]
        public void BrokenAyahNumbering_IsRejected()
        {
            var file = Valid();
            file.surahs[0].ayahs[2].ayah = 9;
            Assert.AreEqual(QuranValidationFailure.AyahNumberingBroken, QuranValidator.Validate(file).Failure);
        }

        [Test]
        public void EmptyAyah_IsRejected()
        {
            var file = Valid();
            file.surahs[1].ayahs[0].text = "   ";
            Assert.AreEqual(QuranValidationFailure.EmptyAyah, QuranValidator.Validate(file).Failure);
        }

        [Test]
        public void MissingName_IsRejected()
        {
            var file = Valid();
            file.surahs[10].transliteration = null;
            Assert.AreEqual(QuranValidationFailure.MissingNames, QuranValidator.Validate(file).Failure);
        }

        [Test]
        public void DeclaredCountMismatch_IsRejected()
        {
            var file = Valid();
            file.ayahCount = 6000; // declared total no longer matches the contents
            Assert.AreEqual(QuranValidationFailure.DeclaredCountsMismatch, QuranValidator.Validate(file).Failure);
        }

        [Test]
        public void SurahDeclaredCountMismatch_IsRejected()
        {
            var file = Valid();
            file.surahs[3].ayahCount = 10; // does not match its ayah array
            Assert.AreEqual(QuranValidationFailure.DeclaredCountsMismatch, QuranValidator.Validate(file).Failure);
        }

        [Test]
        public void ValidDataset_Passes()
        {
            var r = QuranValidator.Validate(Valid());
            Assert.IsTrue(r.IsValid, r.Message);
        }

        private static SurahRecord[] Sample() => new[]
        {
            new SurahRecord { number = 1, ayahCount = 7,
                ayahs = Enumerable.Range(1, 7).Select(a => new AyahRecord { ayah = a, text = "x" }).ToArray() }
        };

        [Test]
        public void ReferenceValidation_AcceptsInRange()
        {
            Assert.IsTrue(QuranValidator.IsValidReference(Sample(), 1, 1, 7));
            Assert.IsTrue(QuranValidator.IsValidReference(Sample(), 1, 2, 5));
        }

        [Test]
        public void ReferenceValidation_RejectsOutOfRange()
        {
            Assert.IsFalse(QuranValidator.IsValidReference(Sample(), 1, 1, 8), "past last ayah");
            Assert.IsFalse(QuranValidator.IsValidReference(Sample(), 1, 0, 3), "before first ayah");
            Assert.IsFalse(QuranValidator.IsValidReference(Sample(), 2, 1, 1), "surah not present");
            Assert.IsFalse(QuranValidator.IsValidReference(Sample(), 1, 5, 2), "end before start");
        }
    }
}

