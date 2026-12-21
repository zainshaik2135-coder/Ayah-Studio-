using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;

namespace AyahStudio.UI
{
    /// <summary>
    /// Draws one word's pose and highlight on its label: the same code for the preview, the export and the sample
    /// boxes. A label is only touched when its own state changed, so a long caption costs its one or two moving words
    /// per frame.
    /// </summary>
    internal static class WordLooks
    {
        private sealed class State
        {
            public MotionPose Pose = MotionPose.Rest;
            public float Unit, Mark;
            public string Kind;
            public Color Colour, Letters = Color.white;
            public TextShadow Shadow;
            public bool Paints;
            public bool JoinLeft, JoinRight; // one mark runs on into the neighbour on that side
            public float Gap;                // the word's own margin on either side
        }

        private static State Of(VisualElement word)
        {
            if (word.userData is State s) return s;
            s = new State();
            word.userData = s;
            return s;
        }

        /// <summary>The word's own look was just set: what a highlight starts from and returns to. Drops any highlight.</summary>
        public static void SetBase(VisualElement word, Color letters, TextShadow shadow)
        {
            var s = Of(word);
            s.Letters = letters;
            s.Shadow = shadow;
            s.Gap = word.style.marginLeft.keyword == StyleKeyword.Undefined ? word.style.marginLeft.value.value : 0f;
            Clear(word, s);
        }

        /// <param name="joinLeft">The neighbour on the left is marked as one with this word: the mark fills the space between.</param>
        public static void Show(VisualElement word, MotionPose pose, float unit, float mark, string kind, Color colour,
            bool joinLeft = false, bool joinRight = false)
        {
            var s = Of(word);
            if (!pose.Same(s.Pose) || (unit != s.Unit && !pose.AtRest))
            {
                s.Pose = pose;
                s.Unit = unit;
                CaptionOverlay.Pose(word, pose, unit);
            }
            mark = CaptionWordEffects.UsesColour(kind) ? Mathf.Round(mark * 16f) / 16f : 0f;
            if (mark == s.Mark && (mark == 0f || (kind == s.Kind && colour == s.Colour && joinLeft == s.JoinLeft && joinRight == s.JoinRight))) return;
            if (kind != s.Kind || mark == 0f) Clear(word, s);
            s.Kind = kind;
            s.Mark = mark;
            s.Colour = colour;
            if (mark == 0f) return;
            bool joins = joinLeft != s.JoinLeft || joinRight != s.JoinRight;
            s.JoinLeft = joinLeft;
            s.JoinRight = joinRight;
            switch (kind)
            {
                case CaptionWordEffects.HlColour:
                    word.style.color = Color.Lerp(s.Letters, colour, mark);
                    break;
                case CaptionWordEffects.HlBox:
                    float size = Size(word);
                    word.style.backgroundColor = Faded(colour, 0.45f * mark);
                    Round(word, joinLeft ? 0f : size * 0.22f, joinRight ? 0f : size * 0.22f);
                    if (joins) Fill(word, s);
                    break;
                case CaptionWordEffects.HlUnderline:
                    // Painted, never a child element: a label with children is no longer measured by its text.
                    if (!s.Paints)
                    {
                        s.Paints = true;
                        word.generateVisualContent += c => Underline(c, word, s);
                    }
                    word.MarkDirtyRepaint();
                    break;
                case CaptionWordEffects.HlGlow:
                    word.style.color = Color.Lerp(s.Letters, colour, mark * 0.5f);
                    word.style.textShadow = new TextShadow { offset = Vector2.zero, blurRadius = Size(word) * 0.5f, color = Faded(colour, mark) };
                    break;
            }
        }

        private static void Clear(VisualElement word, State s)
        {
            if (s.Mark > 0f)
            {
                word.style.color = s.Letters;
                word.style.textShadow = s.Shadow;
                word.style.backgroundColor = StyleKeyword.Null;
                if (s.Paints) word.MarkDirtyRepaint();
            }
            if (s.JoinLeft || s.JoinRight)
            {
                s.JoinLeft = s.JoinRight = false;
                Fill(word, s);
            }
            s.Mark = 0f;
            s.Kind = null;
        }

        // The space to a joined neighbour becomes part of the word's box; the word itself stays where it is.
        private static void Fill(VisualElement word, State s)
        {
            word.style.marginLeft = s.JoinLeft ? 0f : s.Gap;
            word.style.paddingLeft = s.JoinLeft ? s.Gap : 0f;
            word.style.marginRight = s.JoinRight ? 0f : s.Gap;
            word.style.paddingRight = s.JoinRight ? s.Gap : 0f;
        }

        private static void Underline(MeshGenerationContext context, VisualElement word, State s)
        {
            if (s.Mark <= 0f || s.Kind != CaptionWordEffects.HlUnderline) return;
            var box = word.contentRect;
            float thick = Mathf.Max(1f, Size(word) * 0.06f), half = box.width * 0.5f * s.Mark, y = box.yMax - thick * 0.5f;
            var p = context.painter2D;
            p.lineWidth = thick;
            p.strokeColor = s.Colour;
            p.BeginPath();
            p.MoveTo(new Vector2(box.center.x - half - (s.JoinLeft ? s.Gap * s.Mark : 0f), y));
            p.LineTo(new Vector2(box.center.x + half + (s.JoinRight ? s.Gap * s.Mark : 0f), y));
            p.Stroke();
        }

        private static float Size(VisualElement word)
        {
            var size = word.style.fontSize;
            return size.keyword == StyleKeyword.Undefined && size.value.value > 0f ? size.value.value : 16f;
        }

        private static Color Faded(Color c, float alpha) => new Color(c.r, c.g, c.b, c.a * alpha);

        private static void Round(VisualElement e, float left, float right)
        {
            e.style.borderTopLeftRadius = left; e.style.borderTopRightRadius = right;
            e.style.borderBottomLeftRadius = left; e.style.borderBottomRightRadius = right;
        }
    }
}
