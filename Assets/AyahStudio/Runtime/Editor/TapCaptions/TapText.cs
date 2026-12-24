using System;
using System.Collections.Generic;
using System.Linq;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>One word the reciter says. Marks written as words of their own (rub, sajdah) belong to the word beside them.</summary>
    public sealed class TapWord
    {
        public int Ayah;
        /// <summary>Canonical word index of the word itself, and the range with its marks.</summary>
        public int Index, First, Last;
        /// <summary>As written, with its marks.</summary>
        public string Text;
        /// <summary>Letters said: how words that share a time are weighed.</summary>
        public int Letters;
    }

    /// <summary>The words to tap: every surah's recited words in order, the Bismillah and the isti'adha. Pure.</summary>
    public sealed class TapText
    {
        private readonly Func<int, string[]> _ayahs;
        private readonly Dictionary<int, TapWord[]> _books = new Dictionary<int, TapWord[]>();

        /// <param name="ayahs">The ayah texts of a surah (verified dataset).</param>
        public TapText(Func<int, string[]> ayahs, string auzubillah)
        {
            _ayahs = ayahs;
            _books[TapItem.Auzubillah] = Read(new[] { auzubillah }, 0).ToArray();
            foreach (var p in CaptionPhrases.All)
                if (p.Prayer) _books[p.Book] = Read(new[] { p.Hafs }, 0).ToArray();
        }

        public TapWord[] Book(int book)
        {
            if (_books.TryGetValue(book, out var words)) return words;
            words = (book == TapItem.Bismillah ? Read(new[] { _ayahs(1)[0] }, 0) : Read(_ayahs(book) ?? new string[0], 1)).ToArray();
            _books[book] = words;
            return words;
        }

        public TapWord Word(TapItem item) => Book(item.book)[item.word];

        private static bool Recited(char c) => (c >= '\u0621' && c <= '\u064A') || c == '\u0671';

        private static List<TapWord> Read(string[] ayahs, int firstAyah)
        {
            var words = new List<TapWord>();
            for (int a = 0; a < ayahs.Length; a++)
            {
                var tokens = ayahs[a].Split(new[] { ' ' }, StringSplitOptions.RemoveEmptyEntries);
                int pending = 0; // marks waiting for the word after them
                TapWord last = null;
                for (int k = 0; k < tokens.Length; k++)
                {
                    if (!tokens[k].Any(Recited))
                    {
                        if (last != null) { last.Last = k; last.Text += " " + tokens[k]; } else pending++;
                        continue;
                    }
                    last = new TapWord
                    {
                        Ayah = firstAyah + a, Index = k, First = k - pending, Last = k, Text = string.Join(" ", tokens, k - pending, pending + 1),
                        Letters = Math.Max(1, tokens[k].Count(c => Recited(c) || c == '\u0670'))
                    };
                    pending = 0;
                    words.Add(last);
                }
            }
            return words;
        }

        private static bool OpensSurah(TapItem it) => it.book > 0 && it.word == 0 && it.book != 1 && it.book != 9;

        /// <summary>The word at a canonical index, or the next one after it in the ayah.</summary>
        public TapItem Find(int surah, int ayah, int index = 0)
        {
            var words = Book(surah);
            int i = Array.FindIndex(words, w => w.Ayah == ayah && w.Index >= index);
            if (i < 0) i = Array.FindIndex(words, w => w.Ayah == ayah);
            return new TapItem(surah, Math.Max(0, i));
        }

        public TapItem Opener(int book, TapItem then) => new TapItem(book, 0, then.Target.book, then.Target.word);

        public TapItem Follow(TapItem it)
        {
            if (it.IsNone) return it;
            if (it.word + 1 < Book(it.book).Length) return it.At(it.word + 1);
            if (it.IsOpener)
                return it.book == TapItem.Auzubillah && OpensSurah(it.Target) ? Opener(TapItem.Bismillah, it.Target) : it.Target;
            if (it.book == 114) return TapItem.None;
            var next = new TapItem(it.book + 1, 0);
            return OpensSurah(next) ? Opener(TapItem.Bismillah, next) : next;
        }

        public static TapItem Before(TapItem it) => !it.IsNone && it.word > 0 ? it.At(it.word - 1) : TapItem.None;

        /// <summary>Last word of the segment that starts with <paramref name="it"/>; size 0 = the whole ayah. Never crosses an ayah.</summary>
        public TapItem EndOf(TapItem it, int size)
        {
            var words = Book(it.book);
            int i = it.word;
            while (i + 1 < words.Length && words[i + 1].Ayah == words[it.word].Ayah && (size <= 0 || i - it.word + 1 < size)) i++;
            return it.At(i);
        }

        /// <summary>Recited words of the longest ayah of a surah.</summary>
        public int LongestAyah(int surah) => surah < 1 ? 1 : Book(surah).GroupBy(w => w.Ayah).Max(g => g.Count());

        public int Weight(int book, int from, int to)
        {
            var words = Book(book);
            int n = 0;
            for (int i = from; i <= to; i++) n += words[i].Letters;
            return n;
        }
    }
}
