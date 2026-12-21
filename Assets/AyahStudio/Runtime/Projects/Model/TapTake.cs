using System;
using System.Collections.Generic;

namespace AyahStudio.Projects
{
    /// <summary>
    /// One recited word as tapping counts them: <see cref="word"/> is its place in the surah's recited words (marks like
    /// the rub sign are not words), or in an opener, which then leads to a word of a surah.
    /// </summary>
    [Serializable]
    public struct TapItem : IEquatable<TapItem>
    {
        public const int Auzubillah = -1, Bismillah = -2;

        /// <summary>1..114 = a surah, <see cref="Auzubillah"/>, <see cref="Bismillah"/>, 0 = none.</summary>
        public int book;
        public int word;
        public int thenSurah, thenWord;

        public TapItem(int book, int word, int thenSurah = 0, int thenWord = 0)
        {
            this.book = book; this.word = word; this.thenSurah = thenSurah; this.thenWord = thenWord;
        }

        public static readonly TapItem None = default;
        public bool IsNone => book == 0;
        public bool IsOpener => book < 0;
        public TapItem At(int i) => new TapItem(book, i, thenSurah, thenWord);
        /// <summary>The surah word meant: itself, or the one the opener leads to.</summary>
        public TapItem Target => IsOpener ? new TapItem(thenSurah, thenWord) : this;
        /// <summary>Same word, whatever an opener leads to.</summary>
        public bool Same(TapItem o) => book == o.book && word == o.word;
        public bool Equals(TapItem o) => Same(o) && thenSurah == o.thenSurah && thenWord == o.thenWord;
        public override bool Equals(object o) => o is TapItem t && Equals(t);
        public override int GetHashCode() => book * 397 ^ word;
    }

    /// <summary>One tap: the segment of <see cref="n"/> words ending with <see cref="item"/> ended at <see cref="t"/> (media seconds). Never changed in place.</summary>
    [Serializable]
    public class TapMark
    {
        public int id;
        public double t;
        /// <summary>Playback speed when tapped (the reaction time is real time).</summary>
        public double rate = 1.0;
        /// <summary>Which stretch of playing it belongs to: a seek starts a new one.</summary>
        public int pass;
        /// <summary>Not tapped itself: it shares the time up to the tap after it.</summary>
        public bool shared;
        /// <summary>Tapped word by word, so its word has a real time and may be grouped.</summary>
        public bool solo;
        public int n = 1;
        public TapItem item;
        /// <summary>Earliest time its voice may start when it does not follow the segment before it; below 0 = it follows.</summary>
        public double from = -1.0;
        /// <summary>Resized by hand: <see cref="start"/> and <see cref="end"/> are its times.</summary>
        public bool resized;
        public double start, end;

        public TapMark With(double newStart, double newEnd)
        {
            var m = (TapMark)MemberwiseClone();
            m.resized = true; m.start = newStart; m.end = newEnd;
            return m;
        }
    }

    [Serializable]
    public struct TapGap { public double start, end; }

    /// <summary>The taps of one media, kept with the project so a half-done recitation can go on later. Captions are made from it.</summary>
    [Serializable]
    public class TapTake
    {
        public string mediaId;
        public List<TapMark> taps = new List<TapMark>();
        public List<TapGap> gaps = new List<TapGap>();
        /// <summary>The silences found in the sound (<see cref="gaps"/> also holds the user's own changes).</summary>
        public List<TapGap> foundGaps = new List<TapGap>();
        public bool gapsKnown;
        public TapItem cursor;
        public double from;
        /// <summary>Words per segment, 0 = the full ayah.</summary>
        public int size = 1;
        /// <summary>Words per caption when the taps become captions, 0 = the full ayah.</summary>
        public int group = 1;
        public bool ownDelay;
        public double delay;
        /// <summary>The captions screen shows the words to tap (else the captions).</summary>
        public bool open = true;
        /// <summary>Fingerprint of the captions last made from these taps: changed ones are never replaced without asking.</summary>
        public string added;
    }
}
