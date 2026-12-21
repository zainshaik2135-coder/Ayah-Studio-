using System;
using System.Collections.Generic;
using AyahStudio.Projects;
using UnityEngine;

namespace AyahStudio.Editor
{
    /// <summary>A caption's word by word effects after defaults, project values and its own values.</summary>
    public struct WordSpec
    {
        public string Appear, Highlight, Leave;
        public double AppearSeconds, LeaveSeconds;
        /// <summary>True = at the word's own time; false = quickly one after another at the caption's start / end.</summary>
        public bool AppearRecited, LeaveRecited;
        /// <summary>The highlight stays on the words already recited.</summary>
        public bool Trail;
        public Color Colour;
        /// <summary>Seconds a word takes to light up.</summary>
        public double Ramp;
        /// <summary>Every other word lights up in an accent colour instead (two, taking turns).</summary>
        public bool Accents;
        public Color Accent1, Accent2;

        /// <summary>The colour word <paramref name="i"/> lights up in.</summary>
        public Color ColourOf(int i) => Accents && i % 2 == 1 ? ((i / 2) % 2 == 0 ? Accent1 : Accent2) : Colour;
        public bool Arabic, Translation;
        /// <summary>The ayah number at the end is highlighted with the last word.</summary>
        public bool Number;

        public bool Appears => On(Appear);
        public bool Highlights => On(Highlight);
        public bool Leaves => On(Leave);
        public bool Any => (Appears || Highlights || Leaves) && (Arabic || Translation);
        private static bool On(string effect) => !string.IsNullOrEmpty(effect) && effect != CaptionTransitions.None;
    }

    /// <summary>
    /// Word by word: how each word comes in, how the word being recited stands out, how words go. Stored and scoped
    /// exactly like an overlay (All captions | This one, undo, saving) through <see cref="OverlayRules"/> under the
    /// type "words". Option names are stored in projects: never rename.
    /// </summary>
    public static class CaptionWordEffects
    {
        public const string Type = "words";
        public const string Appear = "appear", AppearTime = "appearTime", AppearWhen = "appearWhen",
            Highlight = "highlight", Colour = "colour", Reach = "reach",
            Leave = "leave", LeaveTime = "leaveTime", LeaveWhen = "leaveWhen", Arabic = "arabic", Translation = "translation",
            Number = "number", Ramp = "ramp", Accents = "accents", Accent1 = "accent1", Accent2 = "accent2";
        public const string EveryOther = "Every other word";
        public static readonly string[] AccentModes = { "Off", EveryOther };

        public const string Recited = "As recited", OneByOne = "One by one", AfterWord = "After each word";
        public static readonly string[] AppearTimings = { Recited, OneByOne };
        public static readonly string[] LeaveTimings = { AfterWord, OneByOne };
        public const string CurrentWord = "Current word", AllRecited = "All recited words";
        public static readonly string[] Reaches = { CurrentWord, AllRecited };

        public const string HlColour = "Colour", HlBox = "Box", HlUnderline = "Underline", HlGlow = "Glow";
        public static readonly string[] Highlights =
        {
            CaptionTransitions.None, HlColour, HlBox, HlUnderline, HlGlow, "Grow", "Pop", "Lift", "Bounce", "Swing",
            "Dim others", "Only this word"
        };
        public static bool UsesColour(string highlight) =>
            highlight == HlColour || highlight == HlBox || highlight == HlUnderline || highlight == HlGlow;

        private const string Group = "Words";

        public static readonly OverlayDef Def = new OverlayDef
        {
            Type = Type, Label = "Word by word",
            Fields = new List<StyleField>
            {
                CaptionStyleSchema.Cho(Appear, "Appear", Group, CaptionTransitions.Effects, 0),
                CaptionStyleSchema.Num(AppearTime, "Duration", Group, 0.3f, 0.3f, 0.1f, 2, 0.05f, " s"),
                CaptionStyleSchema.Cho(AppearWhen, "Timing", Group, AppearTimings, 0),
                CaptionStyleSchema.Cho(Highlight, "Highlight", Group, Highlights, 0),
                CaptionStyleSchema.Col(Colour, "Colour", Group, "#FFD27A", "#FFD27A"),
                CaptionStyleSchema.Cho(Reach, "Highlighted", Group, Reaches, 0),
                CaptionStyleSchema.Num(Ramp, "Light up time", Group, 0.12f, 0.12f, 0.05f, 2, 0.05f, " s"),
                CaptionStyleSchema.Cho(Accents, "Key word colours", Group, AccentModes, 0),
                CaptionStyleSchema.Col(Accent1, "Key colour 1", Group, "#39FF14", "#39FF14"),
                CaptionStyleSchema.Col(Accent2, "Key colour 2", Group, "#D4F03C", "#D4F03C"),
                CaptionStyleSchema.Cho(Leave, "Disappear", Group, CaptionTransitions.Effects, 0),
                CaptionStyleSchema.Num(LeaveTime, "Duration", Group, 0.3f, 0.3f, 0.1f, 2, 0.05f, " s"),
                CaptionStyleSchema.Cho(LeaveWhen, "Timing", Group, LeaveTimings, 0),
                CaptionStyleSchema.Cho(Arabic, "Arabic", Group, OverlayCatalog.OffOn, 1),
                CaptionStyleSchema.Cho(Translation, "Translation", Group, OverlayCatalog.OffOn, 0),
                CaptionStyleSchema.Cho(Number, "Ayah number", Group, OverlayCatalog.OffOn, 1),
            }
        };

        public static WordSpec Resolve(ProjectDocument doc, ManualCaption caption)
        {
            var r = OverlayRules.Resolve(doc, Type, caption);
            return new WordSpec
            {
                Appear = r.Raw(Appear), AppearSeconds = r.Number(AppearTime), AppearRecited = r.Raw(AppearWhen) != OneByOne,
                Highlight = r.Raw(Highlight), Colour = r.Colour(Colour), Trail = r.Raw(Reach) == AllRecited,
                Ramp = r.Number(Ramp), Accents = r.Raw(Accents) == EveryOther, Accent1 = r.Colour(Accent1), Accent2 = r.Colour(Accent2),
                Leave = r.Raw(Leave), LeaveSeconds = r.Number(LeaveTime), LeaveRecited = r.Raw(LeaveWhen) != OneByOne,
                Arabic = r.Raw(Arabic) != "Off", Translation = r.Raw(Translation) != "Off",
                Number = r.Raw(Number) != "Off"
            };
        }

        // ---------------------------------------------------------------- translation words
        private static readonly char[] Spaces = { ' ', '\t', '\n', '\r' };

        /// <summary>The pieces a translation line is drawn in when its words move one by one.</summary>
        public static string[] Tokens(string text) =>
            string.IsNullOrEmpty(text) ? Array.Empty<string>() : text.Split(Spaces, StringSplitOptions.RemoveEmptyEntries);

        /// <summary>
        /// The recited word each piece of the translation belongs to; null = unknown. <paramref name="glosses"/>: the line is
        /// made of them, one meaning per recited word. <paramref name="meanings"/>: the line is a sentence, matched to the
        /// word meanings of its language. Depends on the text only, so it is worked out once per caption.
        /// </summary>
        public static int[] WordsOf(string[] tokens, string[] glosses, string[] meanings)
        {
            if (glosses == null) return TranslationMatch.Align(tokens, meanings);
            var of = new List<int>();
            for (int k = 0; k < glosses.Length; k++)
                for (int i = Tokens(glosses[k]).Length; i > 0; i--) of.Add(k);
            return of.Count == tokens.Length ? of.ToArray() : null;
        }

        /// <summary>
        /// When each piece of the translation shows, seconds after the caption's start: everything that means one recited
        /// word starts with that word. Unknown words (<paramref name="wordsOf"/> null) are shared out along the recitation
        /// by length. <paramref name="drawn"/>: when the words as the script writes them start (one may cover two
        /// recited words: their meanings come together).
        /// </summary>
        public static void TranslationStarts(string[] tokens, int[] wordsOf, double[] edges, double[] ends, IList<double> drawn,
            List<double> into)
        {
            into.Clear();
            int words = ends.Length;
            if (tokens.Length == 0 || words == 0) return;
            bool known = wordsOf != null && wordsOf.Length == tokens.Length;
            double total = 0, before = 0, voiced = 0, passed = 0;
            foreach (string t in tokens) total += t.Length;
            for (int k = 0; k < words; k++) voiced += ends[k] - edges[k];
            int word = 0;
            for (int i = 0; i < tokens.Length; i++)
            {
                if (known) word = Math.Max(0, Math.Min(words - 1, wordsOf[i]));
                else
                {
                    double at = voiced * (before + tokens[i].Length * 0.5) / total;
                    while (word < words - 1 && at >= passed + ends[word] - edges[word] - 1e-9)
                    {
                        passed += ends[word] - edges[word];
                        word++;
                    }
                    before += tokens[i].Length;
                }
                double start = edges[word] - edges[0];
                if (drawn != null)
                    for (int k = drawn.Count - 1; k >= 0; k--)
                        if (drawn[k] <= start + 1e-9) { start = drawn[k]; break; }
                into.Add(start);
            }
        }

        // ---------------------------------------------------------------- older projects
        private const string OldIn = "inWords", OldOut = "outWords", OldTogether = "Together", OldRecited = "As recited";

        /// <summary>
        /// Projects saved while "Words" was a setting of the Transition tab: a transition that ran word by word moves
        /// here with its effect and duration. Call once when a project opens; does nothing to any other project.
        /// </summary>
        public static bool AdoptOldTransitions(ProjectDocument doc)
        {
            if (doc == null) return false;
            var project = OverlayRules.Find(doc, CaptionTransitions.Type)?.values;
            string Key(string key) => OverlayRules.CaptionKey(CaptionTransitions.Type, key);
            bool found = project != null && (project.TryGet(OldIn, out _) || project.TryGet(OldOut, out _));
            if (doc.manualCaptions != null)
                foreach (var c in doc.manualCaptions)
                    found |= c?.overlayStyle != null && (c.overlayStyle.TryGet(Key(OldIn), out _) || c.overlayStyle.TryGet(Key(OldOut), out _));
            if (!found) return false;

            string Read(ManualCaption c, string key, string otherwise)
            {
                if (c?.overlayStyle != null && c.overlayStyle.TryGet(Key(key), out var mine)) return mine;
                return project != null && project.TryGet(key, out var v) ? v : otherwise;
            }
            var moves = new List<(ManualCaption caption, string key, string value, string oldKey)>();
            void Plan(ManualCaption c)
            {
                foreach (bool leaving in new[] { false, true })
                {
                    string effect = leaving ? CaptionTransitions.Out : CaptionTransitions.In;
                    string words = Read(c, leaving ? OldOut : OldIn, OldTogether);
                    bool moved = words != OldTogether && Read(c, effect, CaptionTransitions.None) != CaptionTransitions.None;
                    bool projectMoved = c != null && Read(null, leaving ? OldOut : OldIn, OldTogether) != OldTogether;
                    if (!moved && !projectMoved) continue;
                    moves.Add((c, leaving ? Leave : Appear, moved ? Read(c, effect, CaptionTransitions.None) : CaptionTransitions.None, moved ? effect : null));
                    if (!moved) continue;
                    moves.Add((c, leaving ? LeaveTime : AppearTime, Read(c, leaving ? CaptionTransitions.OutTime : CaptionTransitions.InTime, "0.4"), null));
                    moves.Add((c, leaving ? LeaveWhen : AppearWhen, !leaving && words == OldRecited ? Recited : OneByOne, null));
                }
            }
            if (doc.manualCaptions != null)
                foreach (var c in doc.manualCaptions)
                {
                    bool own = false;
                    if (c?.overlayStyle == null) continue;
                    foreach (var key in new[] { CaptionTransitions.In, CaptionTransitions.InTime, OldIn, CaptionTransitions.Out, CaptionTransitions.OutTime, OldOut })
                        own |= c.overlayStyle.TryGet(Key(key), out _);
                    if (own) Plan(c);
                }
            Plan(null);

            foreach (var (caption, key, value, oldKey) in moves)
            {
                var values = caption?.overlayStyle ?? ProjectValues(doc);
                values.Set(caption != null ? OverlayRules.CaptionKey(Type, key) : key, value);
                if (oldKey == null) continue;
                if (caption != null) caption.overlayStyle.Set(Key(oldKey), CaptionTransitions.None);
                else project?.Remove(oldKey);
            }
            project?.Remove(OldIn);
            project?.Remove(OldOut);
            if (doc.manualCaptions != null)
                foreach (var c in doc.manualCaptions)
                {
                    c?.overlayStyle?.Remove(Key(OldIn));
                    c?.overlayStyle?.Remove(Key(OldOut));
                }
            OverlayRules.Touch();
            return true;
        }

        private static StyleOverrides ProjectValues(ProjectDocument doc)
        {
            var o = OverlayRules.Find(doc, Type);
            if (o == null)
            {
                doc.overlays ??= new List<OverlayEffect>();
                doc.overlays.Add(o = new OverlayEffect { type = Type, enabled = false });
            }
            return o.values ??= new StyleOverrides();
        }
    }
}
