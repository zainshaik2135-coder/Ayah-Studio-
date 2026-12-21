using System;
using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>A caption's transitions after defaults, project values and its own values.</summary>
    public struct TransitionSpec
    {
        public string In, Out;
        public double InSeconds, OutSeconds;
        public bool Arabic, Translation;

        public bool Any => (In != CaptionTransitions.None || Out != CaptionTransitions.None) && (Arabic || Translation);
    }

    /// <summary>
    /// Text transitions: how a caption comes in and goes out. Stored and scoped exactly like an overlay (All captions |
    /// This one, undo, saving) through <see cref="OverlayRules"/> under the type "transition"; nothing is drawn by the
    /// overlay pipeline. Option names are stored in projects: never rename. To add one: a name in
    /// <see cref="Effects"/> and its pose in <see cref="CaptionMotion"/>.
    /// </summary>
    public static class CaptionTransitions
    {
        public const string Type = "transition";
        public const string In = "in", InTime = "inTime", Out = "out", OutTime = "outTime",
            Arabic = "arabic", Translation = "translation";

        public const string None = "None";
        public static readonly string[] Effects =
        {
            None, "Fade", "Appear", "Slide up", "Slide down", "Slide left", "Slide right", "Zoom in", "Zoom out", "Pop", "Bounce",
            "Elastic", "Spin", "Swing", "Roll", "Flip", "Unfold", "Stretch", "Flicker", "Soft zoom", "Settle"
        };

        private const string Group = "Transition";

        public static readonly OverlayDef Def = new OverlayDef
        {
            Type = Type, Label = "Transition",
            Fields = new List<StyleField>
            {
                CaptionStyleSchema.Cho(In, "In", Group, Effects, 0),
                CaptionStyleSchema.Num(InTime, "Duration", Group, 0.4f, 0.4f, 0.1f, 2, 0.05f, " s"),
                CaptionStyleSchema.Cho(Out, "Out", Group, Effects, 0),
                CaptionStyleSchema.Num(OutTime, "Duration", Group, 0.4f, 0.4f, 0.1f, 2, 0.05f, " s"),
                CaptionStyleSchema.Cho(Arabic, "Arabic", Group, OverlayCatalog.OffOn, 1),
                CaptionStyleSchema.Cho(Translation, "Translation", Group, OverlayCatalog.OffOn, 1),
            }
        };

        public static TransitionSpec Resolve(ProjectDocument doc, ManualCaption caption)
        {
            var r = OverlayRules.Resolve(doc, Type, caption);
            return new TransitionSpec
            {
                In = r.Raw(In), Out = r.Raw(Out), InSeconds = r.Number(InTime), OutSeconds = r.Number(OutTime),
                Arabic = r.Raw(Arabic) != "Off", Translation = r.Raw(Translation) != "Off"
            };
        }
    }

    /// <summary>Where one piece of text is during a transition. Moves are in its own unit (a word: its font size).</summary>
    public struct MotionPose
    {
        public float Alpha, X, Y, ScaleX, ScaleY, Angle;

        public static readonly MotionPose Rest = new MotionPose { Alpha = 1f, ScaleX = 1f, ScaleY = 1f };
        public bool Same(MotionPose o) => Alpha == o.Alpha && X == o.X && Y == o.Y && ScaleX == o.ScaleX && ScaleY == o.ScaleY && Angle == o.Angle;
        public bool AtRest => Alpha == 1f && X == 0f && Y == 0f && ScaleX == 1f && ScaleY == 1f && Angle == 0f;

        public static MotionPose operator *(MotionPose a, MotionPose b) => new MotionPose
        {
            Alpha = a.Alpha * b.Alpha, X = a.X + b.X, Y = a.Y + b.Y, ScaleX = a.ScaleX * b.ScaleX, ScaleY = a.ScaleY * b.ScaleY,
            Angle = a.Angle + b.Angle
        };
    }

    /// <summary>What a pick plays once on the paused preview.</summary>
    public enum CaptionPart { In, Out, WordsIn, WordsHighlight, WordsOut }

    /// <summary>
    /// The pose of a caption's text at one moment (pure: preview and export ask the same question). A transition moves
    /// the Arabic and the translation each as one block; word by word effects move and highlight their words.
    /// </summary>
    public sealed class CaptionMotion
    {
        public MotionPose Block = MotionPose.Rest, Translation = MotionPose.Rest;
        public readonly List<MotionPose> Words = new List<MotionPose>(), TranslationWords = new List<MotionPose>();
        /// <summary>How much each word is highlighted, 0 to 1.</summary>
        public readonly List<float> Marks = new List<float>(), TranslationMarks = new List<float>();
        /// <summary>The colour each word lights up in (key words take the accent colours).</summary>
        public readonly List<UnityEngine.Color> WordColours = new List<UnityEngine.Color>(), TranslationColours = new List<UnityEngine.Color>();
        /// <summary>The ayah number after the last word.</summary>
        public MotionPose Sign = MotionPose.Rest;
        public float SignMark;
        /// <summary>True where a piece of the translation belongs to the same recited word as the next one.</summary>
        public readonly List<bool> TranslationJoined = new List<bool>();
        private readonly List<double> _times = new List<double>(); // one side's different start times, in order
        public string Highlight = CaptionTransitions.None;
        public UnityEngine.Color Colour;

        public bool AtRest
        {
            get
            {
                if (!Block.AtRest || !Translation.AtRest || !Sign.AtRest || SignMark != 0f) return false;
                foreach (var w in Words) if (!w.AtRest) return false;
                foreach (var w in TranslationWords) if (!w.AtRest) return false;
                foreach (float m in Marks) if (m != 0f) return false;
                foreach (float m in TranslationMarks) if (m != 0f) return false;
                return true;
            }
        }

        /// <summary>Equal = the same picture: export need not wait for a repaint.</summary>
        public int Signature()
        {
            unchecked
            {
                int h = 17;
                void Add(MotionPose p) => h = ((((((h * 31 + p.Alpha.GetHashCode()) * 31 + p.X.GetHashCode()) * 31 + p.Y.GetHashCode()) * 31
                    + p.ScaleX.GetHashCode()) * 31 + p.ScaleY.GetHashCode()) * 31) + p.Angle.GetHashCode();
                Add(Block);
                Add(Translation);
                Add(Sign);
                h = h * 31 + SignMark.GetHashCode();
                foreach (var w in Words) Add(w);
                foreach (var w in TranslationWords) Add(w);
                foreach (float m in Marks) h = h * 31 + m.GetHashCode();
                foreach (float m in TranslationMarks) h = h * 31 + m.GetHashCode();
                return h;
            }
        }

        /// <summary>The stretch of the caption (seconds after its start) that shows a part once.</summary>
        public static (double from, double to) Demo(CaptionPart part, TransitionSpec s, WordSpec w, double length, IList<double> wordStarts)
        {
            const double Still = 0.25, Longest = 8; // it stands still before it leaves; gone for a moment after
            int n = wordStarts?.Count ?? 0;
            switch (part)
            {
                case CaptionPart.In: return (0, Math.Min(length, s.InSeconds));
                case CaptionPart.Out: return (Math.Max(0, length - s.OutSeconds - Still), length + Still);
                case CaptionPart.WordsIn:
                    double last = w.AppearRecited && n > 0 ? wordStarts[n - 1] + w.AppearSeconds : OneByOneTime(w.AppearSeconds, n, length);
                    return (0, Math.Min(Longest, Math.Min(length, last)));
                case CaptionPart.WordsOut when !w.LeaveRecited:
                    return (Math.Max(0, length - OneByOneTime(w.LeaveSeconds, n, length) - Still), length + Still);
                case CaptionPart.WordsOut: return (0, Math.Min(Longest, length + Still));
                default: return (0, Math.Min(Longest, length));
            }
        }

        // Both ends fit in a short caption: they share it in proportion.
        private static double Share(TransitionSpec s, double length)
        {
            double sum = (s.In == CaptionTransitions.None ? 0 : s.InSeconds) + (s.Out == CaptionTransitions.None ? 0 : s.OutSeconds);
            return sum > length && sum > 0 ? length / sum : 1.0;
        }
        private static double InTime(TransitionSpec s, double length) => Math.Max(0.001, s.InSeconds * Share(s, length));
        private static double OutTime(TransitionSpec s, double length) => Math.Max(0.001, s.OutSeconds * Share(s, length));

        /// <param name="local">Seconds since the caption's start.</param>
        /// <param name="length">The caption's length in seconds.</param>
        /// <param name="wordStarts">When each drawn word is recited, seconds after the caption's start, in reading order.</param>
        /// <param name="translationStarts">The same for the pieces of the translation line, which may share a start: those move and
        /// light up together (null or empty: it never moves word by word).</param>
        public void Evaluate(TransitionSpec s, WordSpec w, double local, double length, IList<double> wordStarts,
            IList<double> translationStarts = null)
        {
            Block = Translation = MotionPose.Rest;
            Highlight = w.Highlight;
            Colour = w.Colour;
            bool ar = w.Arabic && w.Any, tr = w.Translation && w.Any;
            Sign = MotionPose.Rest;
            SignMark = 0f;
            TranslationJoined.Clear();
            WordPoses(w, ar, local, length, wordStarts, Words, Marks);
            if (Words.Count > 0)
            {
                // The number comes and goes with the last word; whether it is highlighted too is the user's choice.
                int last = Words.Count - 1;
                Sign = w.Number || !w.Highlights ? Words[last] : Moves(w, last, Words.Count, local, length, wordStarts, out _, out _)
                    * Highlighted(w.Highlight, 0f, 0f);
                SignMark = w.Number ? Marks[last] : 0f;
            }
            WordPoses(w, tr, local, length, translationStarts, TranslationWords, TranslationMarks);
            WordColours.Clear();
            TranslationColours.Clear();
            for (int i = 0; i < Words.Count; i++) WordColours.Add(w.ColourOf(i));
            for (int i = 0; i < TranslationWords.Count; i++)
            {
                // A piece of the translation lights up in the colour of the recited word it belongs to.
                int k = -1;
                for (int j = 0; wordStarts != null && j < wordStarts.Count; j++)
                    if (Math.Abs(wordStarts[j] - translationStarts[i]) < 1e-6) { k = j; break; }
                TranslationColours.Add(k >= 0 ? w.ColourOf(k) : w.Colour);
            }
            for (int i = 0; i < TranslationWords.Count; i++)
                TranslationJoined.Add(i + 1 < TranslationWords.Count && Math.Abs(translationStarts[i] - translationStarts[i + 1]) < 1e-6);
            ar &= Words.Count > 0;
            tr &= TranslationWords.Count > 0;
            // Text whose words come (or go) on their own is not moved by the transition on that side as well.
            if (s.In != CaptionTransitions.None)
            {
                var pose = Pose(s.In, local / InTime(s, length), false);
                if (s.Arabic && !(ar && w.Appears)) Block *= pose;
                if (s.Translation && !(tr && w.Appears)) Translation *= pose;
            }
            if (s.Out != CaptionTransitions.None)
            {
                double time = OutTime(s, length);
                var pose = Pose(s.Out, 1.0 - (local - (length - time)) / time, true);
                if (s.Arabic && !(ar && w.Leaves)) Block *= pose;
                if (s.Translation && !(tr && w.Leaves)) Translation *= pose;
            }
        }

        private void WordPoses(WordSpec w, bool on, double local, double length, IList<double> starts, List<MotionPose> poses,
            List<float> marks)
        {
            poses.Clear();
            marks.Clear();
            _times.Clear();
            int n = on && starts != null ? starts.Count : 0;
            if (n == 0) return;
            for (int i = 0; i < n; i++) _times.Add(starts[i]);
            _times.Sort();
            int kept = 1;
            for (int i = 1; i < n; i++)
                if (_times[i] > _times[kept - 1] + 1e-6) _times[kept++] = _times[i];
            _times.RemoveRange(kept, n - kept);

            for (int i = 0; i < n; i++)
            {
                var p = Moves(w, i, n, local, length, starts, out double next, out bool isLast);
                double start = starts[i];
                float mark = 0f;
                if (w.Highlights)
                {
                    // Short (default 0.12 s): done before the next word. Longer: the word keeps brightening as the next starts.
                    double want = w.Ramp > 0 ? w.Ramp : 0.12;
                    double ramp = want > 0.12 + 1e-6 ? want : Math.Min(want, Math.Max(0.02, (next - start) * 0.5));
                    double level = Math.Min(1.0, Math.Max(0.0, (local - start) / ramp));
                    if (!w.Trail && !isLast) level *= 1.0 - Math.Min(1.0, Math.Max(0.0, (local - next) / ramp));
                    p *= Highlighted(w.Highlight, (float)level, (float)(local - start));
                    if (CaptionWordEffects.UsesColour(w.Highlight)) mark = (float)level;
                }
                poses.Add(p);
                marks.Add(mark);
            }
        }

        /// <summary>
        /// How word <paramref name="i"/> stands between coming in and going out. Its turn lasts until the next start that
        /// is later than its own, so pieces sharing a start (one Arabic word's meaning) always move as one.
        /// </summary>
        private MotionPose Moves(WordSpec w, int i, int n, double local, double length, IList<double> starts, out double next, out bool isLast)
        {
            var p = MotionPose.Rest;
            double start = starts[i];
            int turn = _times.BinarySearch(start);
            if (turn < 0) turn = Math.Max(0, ~turn - 1);
            isLast = turn >= _times.Count - 1;
            next = isLast ? length : _times[turn + 1];
            if (w.Appears)
            {
                // As recited, a word is fully in before the next one starts, however fast the recitation.
                double begin = start, time = Math.Min(w.AppearSeconds, Math.Max(0.1, next - start));
                if (!w.AppearRecited) (begin, time) = OneByOne(w.AppearSeconds, i, n, length);
                p *= Pose(w.Appear, (local - begin) / time, false);
            }
            if (w.Leaves)
            {
                double begin, time;
                if (!w.LeaveRecited)
                {
                    (begin, time) = OneByOne(w.LeaveSeconds, i, n, length);
                    begin += length - OneByOneTime(w.LeaveSeconds, n, length);
                }
                else if (!isLast)
                {
                    begin = next;
                    time = Math.Min(w.LeaveSeconds, Math.Max(0.1, (turn + 2 < _times.Count ? _times[turn + 2] : length) - next));
                }
                else
                {
                    time = Math.Min(w.LeaveSeconds, Math.Max(0.1, (length - start) * 0.5));
                    begin = length - time;
                }
                p *= Pose(w.Leave, 1.0 - (local - begin) / time, true);
            }
            return p;
        }

        /// <param name="level">0 = not highlighted, 1 = fully.</param>
        /// <param name="age">Seconds since the word's start.</param>
        private static MotionPose Highlighted(string highlight, float level, float age)
        {
            var p = MotionPose.Rest;
            switch (highlight)
            {
                case "Dim others": p.Alpha = 0.3f + 0.7f * level; return p;
                case "Only this word": p.Alpha = level; return p;
            }
            if (level <= 0f) return p;
            switch (highlight)
            {
                case "Grow": p.ScaleX = p.ScaleY = 1f + 0.18f * level; break;
                case "Pop": p.ScaleX = p.ScaleY = 1f + level * (0.08f + 0.27f * Hump(age, 0.3f)); break;
                case "Lift": p.Y = -0.22f * level; break;
                case "Bounce": p.Y = -level * (0.35f * Hump(age, 0.3f) + 0.14f * Hump(age - 0.3f, 0.2f)); break;
                case "Swing": p.Angle = level * 11f * (float)(Math.Exp(-3.5 * age) * Math.Sin(age * 16.0)); break;
            }
            return p;
        }

        private static float Hump(float t, float length) => t <= 0f || t >= length ? 0f : (float)Math.Sin(Math.PI * t / length);

        // One by one: each word takes its time and starts half of it after the one before; together at most 60 % of the caption.
        private static double OneByOneTime(double time, int n, double length) =>
            Math.Max(0.001, Math.Min(time * (1 + 0.5 * Math.Max(0, n - 1)), length * 0.6));

        private static (double begin, double time) OneByOne(double time, int i, int n, double length)
        {
            double each = OneByOneTime(time, n, length) / (1 + 0.5 * Math.Max(0, n - 1));
            return (i * each * 0.5, each);
        }

        /// <summary>
        /// One effect at <paramref name="progress"/> 0 (not there) to 1 (in place). Going out runs it backwards; a
        /// direction then carries on the same way (Slide up comes from below and leaves at the top).
        /// </summary>
        public static MotionPose Pose(string effect, double progress, bool leaving)
        {
            var p = MotionPose.Rest;
            if (effect == CaptionTransitions.None || progress >= 1.0 - 1e-6) return p;
            float t = (float)Math.Max(0.0, progress);
            if (t <= 1e-6f) { p.Alpha = 0f; return p; }
            float eased = 1f - (1f - t) * (1f - t) * (1f - t), left = 1f - eased, way = leaving ? -left : left;
            float quick = Math.Min(1f, t * 3f);
            p.Alpha = eased;
            switch (effect)
            {
                case "Appear": p.Alpha = 1f; break;
                case "Slide up": p.Y = way; break;
                case "Slide down": p.Y = -way; break;
                case "Slide left": p.X = way * 1.5f; break;
                case "Slide right": p.X = -way * 1.5f; break;
                case "Zoom in": p.ScaleX = p.ScaleY = 1f - 0.6f * way; break;
                case "Zoom out": p.ScaleX = p.ScaleY = 1f + 0.6f * way; break;
                case "Pop": p.Alpha = quick; p.ScaleX = p.ScaleY = OutBack(t); break;
                case "Bounce": p.Alpha = quick; p.Y = -1.5f * (1f - OutBounce(t)); break;
                case "Elastic": p.Alpha = quick; p.ScaleX = p.ScaleY = OutElastic(t); break;
                case "Spin": p.Angle = -180f * way; p.ScaleX = p.ScaleY = eased; break;
                case "Swing": p.Alpha = quick; p.Angle = 28f * (1f - t) * (float)Math.Cos(t * Math.PI * 3.0); break;
                case "Roll": p.X = way * 2f; p.Angle = 90f * way; break;
                case "Flip": p.Alpha = quick; p.ScaleX = eased; break;
                case "Unfold": p.Alpha = quick; p.ScaleY = eased; break;
                case "Stretch": p.ScaleX = 1f + 0.8f * left; p.ScaleY = 1f - 0.5f * left; break;
                case "Flicker": p.Alpha = (int)(t * 8f) % 2 == 0 ? 0.25f + 0.5f * t : 1f; break;
                case "Soft zoom": p.ScaleX = p.ScaleY = 1f - 0.04f * way; break; // a small punch, never a jump
                case "Settle": p.Alpha = quick; p.ScaleX = p.ScaleY = 1f + 0.06f * left; break; // lands a little big, settles
            }
            return p;
        }

        private static float OutBack(float t)
        {
            float u = t - 1f;
            return Math.Max(0f, 1f + 2.70158f * u * u * u + 1.70158f * u * u);
        }

        private static float OutElastic(float t) => 1f + (float)(Math.Pow(2, -9 * t) * Math.Sin((t * 9 - 0.75) * (2 * Math.PI / 3)));

        private static float OutBounce(float t)
        {
            const float n = 7.5625f, d = 2.75f;
            if (t < 1f / d) return n * t * t;
            if (t < 2f / d) { t -= 1.5f / d; return n * t * t + 0.75f; }
            if (t < 2.5f / d) { t -= 2.25f / d; return n * t * t + 0.9375f; }
            t -= 2.625f / d;
            return n * t * t + 0.984375f;
        }
    }
}
