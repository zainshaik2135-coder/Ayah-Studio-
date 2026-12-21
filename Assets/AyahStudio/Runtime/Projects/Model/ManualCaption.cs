using System;
using System.Collections.Generic;

namespace AyahStudio.Projects
{
    public enum ManualCaptionKind { Words = 0, Phrase = 1, Silence = 2 }

    /// <summary>
    /// A manually timed caption on one media. Words reference canonical (Hafs) word indices, never
    /// text. Script-independent: another script re-maps through the canonical indices.
    /// Captions on one media never overlap and are chained back to back.
    /// </summary>
    [Serializable]
    public class ManualCaption
    {
        public const string PhraseAuzubillah = "auzubillah";
        public const string PhraseBismillah = "bismillah";

        public string id;
        public ManualCaptionKind kind;
        public string mediaId;
        public int surah;
        public int ayah;
        /// <summary>Inclusive canonical word indices (0-based) within the ayah. Words only.</summary>
        public int startWord;
        public int endWord;
        /// <summary>Phrase key for phrase captions.</summary>
        public string phraseKey;
        /// <summary>A part of the phrase: this many words from <see cref="startWord"/> on. 0 = the whole phrase.</summary>
        public int phraseWords;
        public double start;
        public double end;
        /// <summary>True when this caption was moved on its own; else it uses the project default placement.</summary>
        public bool hasPlacement;
        public CaptionPlacement placement;
        /// <summary>This caption's own style values ("This caption" scope); empty = project look.</summary>
        public StyleOverrides arabicStyle = new StyleOverrides();
        public StyleOverrides translationStyle = new StyleOverrides();
        /// <summary>This caption's own overlay values ("This one" in the Overlay tab), keys "&lt;type&gt;/&lt;key&gt;", on/off = "&lt;type&gt;/on".</summary>
        public StyleOverrides overlayStyle = new StyleOverrides();
        /// <summary>
        /// The user's own wording of this caption's translation (e.g. their split of a long ayah). Empty =
        /// the bundled translation. Never filled automatically.
        /// </summary>
        public string translationText;

        /// <summary>
        /// Media times of the cuts between this caption's words (words - 1 values), from the aligner or the user's
        /// own trims. Empty = not timed. Read through CaptionWords.
        /// </summary>
        public List<double> wordCuts = new List<double>();
        /// <summary>
        /// Where the word before each cut stops (same count as <see cref="wordCuts"/>): earlier than the cut when the
        /// reciter is silent before the next word. Empty = every word lasts until the next one.
        /// </summary>
        public List<double> wordEnds = new List<double>();

        public StyleOverrides StyleFor(CaptionTarget target) =>
            target == CaptionTarget.Arabic ? (arabicStyle ??= new StyleOverrides()) : (translationStyle ??= new StyleOverrides());

        public double Duration => Math.Max(0.0, end - start);
    }

    /// <summary>The caption's own look on the video: free position and size, canvas-relative.</summary>
    [Serializable]
    public class CaptionPlacement
    {
        /// <summary>Block centre as a fraction of the canvas (0..1).</summary>
        public float centerX = 0.5f;
        public float centerY = 0.72f;
        /// <summary>Block width as a fraction of canvas width.</summary>
        public float width = 0.9f;
        /// <summary>Uniform scale applied to the text (resizer frame drags this).</summary>
        public float scale = 1f;

        /// <summary>
        /// False (and for every older project): the translation sits under/above the Arabic inside the
        /// same frame, which then centres on the whole block. True: the translation is its own box at
        /// <see cref="trX"/>/<see cref="trY"/> with its own width/scale, and centerX/centerY/width/scale
        /// above then describe the Arabic box alone.
        /// </summary>
        public bool trDetached;
        public float trX = 0.5f;
        public float trY = 0.85f;
        public float trWidth = 0.9f;
        public float trScale = 1f;

        public CaptionPlacement Clone() =>
            new CaptionPlacement
            {
                centerX = centerX, centerY = centerY, width = width, scale = scale,
                trDetached = trDetached, trX = trX, trY = trY, trWidth = trWidth, trScale = trScale
            };
    }

    public enum CaptionBackdropKind { None = 0, Colour = 1, Image = 2, Video = 3 }

    /// <summary>What shows behind captions when the captioned media is audio only.</summary>
    [Serializable]
    public class CaptionBackdrop
    {
        public CaptionBackdropKind kind = CaptionBackdropKind.Colour;
        public Color32Serializable colour = new Color32Serializable(0, 0, 0);
        /// <summary>Id of a project media asset (image or video) when kind is Image or Video.</summary>
        public string mediaAssetId;
    }

    [Serializable]
    public struct Color32Serializable
    {
        public byte r, g, b;
        public Color32Serializable(byte r, byte g, byte b) { this.r = r; this.g = g; this.b = b; }
    }
}
