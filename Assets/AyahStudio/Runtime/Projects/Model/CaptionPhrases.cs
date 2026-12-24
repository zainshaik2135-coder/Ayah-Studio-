using System.Collections.Generic;

namespace AyahStudio.Projects
{
    /// <summary>One phrase a recording may hold besides the ayahs (isti'adha, Bismillah, prayer phrases).</summary>
    public sealed class CaptionPhrase
    {
        /// <summary>Stored in projects (<see cref="ManualCaption.phraseKey"/>): never rename.</summary>
        public string Key;
        /// <summary>Tap captioning's book id (negative, see <see cref="TapItem"/>): stored in tap takes, never change.</summary>
        public int Book;
        public string Label;
        /// <summary>Hafs Unicode text, drawn in the Hafs font in every script. Empty for the Bismillah (it is ayah 1:1).</summary>
        public string Hafs;
        /// <summary>Not part of the Quran: offered under "More" and never given a Quran translation.</summary>
        public bool Prayer;
        public int WordCount => string.IsNullOrEmpty(Hafs) ? 4 : Hafs.Split(' ').Length;
    }

    /// <summary>
    /// The phrases a caption can be, besides ayah words. The texts are the standard wording, written once here
    /// (the isti'adha is the same text as <c>ScriptText.AuzubillahHafs</c>; a test keeps them equal).
    /// </summary>
    public static class CaptionPhrases
    {
        public const string Amin = "amin", Takbir = "takbir", Tahmid = "tahmid", Taslim = "taslim", Sadaqa = "sadaqa";

        public static readonly IReadOnlyList<CaptionPhrase> All = new List<CaptionPhrase>
        {
            new CaptionPhrase { Key = ManualCaption.PhraseAuzubillah, Book = TapItem.Auzubillah, Label = "A'udhu",
                Hafs = "أَعُوذُ بِٱللَّهِ مِنَ ٱلشَّيۡطَٰنِ ٱلرَّجِيمِ" },
            new CaptionPhrase { Key = ManualCaption.PhraseBismillah, Book = TapItem.Bismillah, Label = "Bismillah", Hafs = string.Empty },
            new CaptionPhrase { Key = Amin, Book = -3, Label = "Amin", Hafs = "ءَامِين", Prayer = true },
            new CaptionPhrase { Key = Takbir, Book = -4, Label = "Takbir", Hafs = "ٱللَّهُ أَكۡبَرُ", Prayer = true },
            new CaptionPhrase { Key = Tahmid, Book = -5, Label = "Sami'Allah", Hafs = "سَمِعَ ٱللَّهُ لِمَنۡ حَمِدَهُۥ", Prayer = true },
            new CaptionPhrase { Key = Taslim, Book = -6, Label = "Taslim", Hafs = "ٱلسَّلَٰمُ عَلَيۡكُمۡ وَرَحۡمَةُ ٱللَّهِ", Prayer = true },
            new CaptionPhrase { Key = Sadaqa, Book = -7, Label = "Sadaq Allah", Hafs = "صَدَقَ ٱللَّهُ ٱلۡعَظِيمُ", Prayer = true },
        };

        public static CaptionPhrase ByKey(string key)
        {
            foreach (var p in All) if (p.Key == key) return p;
            return null;
        }

        public static CaptionPhrase ByBook(int book)
        {
            foreach (var p in All) if (p.Book == book) return p;
            return null;
        }

        /// <summary>Drawn from its own Unicode text (everything but the Bismillah, which is ayah 1:1 of the script).</summary>
        public static bool Unicode(string key) => key != ManualCaption.PhraseBismillah && ByKey(key) != null;
    }
}
