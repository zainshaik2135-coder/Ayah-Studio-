using System.Collections.Generic;
using UnityEngine;
using AyahStudio.Projects;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>
    /// Feeds the preview overlay. Called every frame but only touches the overlay when something that
    /// affects the picture changed (caption, script, placement, edit mode), so text is never re-laid out
    /// during playback or scrubbing.
    /// </summary>
    public sealed class CaptionOverlayFeeder
    {
        private readonly CaptionOverlay _overlay;
        private string _key;
        private bool _shown, _editable;
        private CaptionPlacement _lastPlacement;
        private int _styleVersion = -1, _wordVersion = -1;
        private string _styleCaption;

        public CaptionOverlayFeeder(CaptionOverlay overlay) { _overlay = overlay; }

        public CaptionOverlay Overlay => _overlay;

        /// <summary>Key of the pending selection currently shown (lets the caller skip rebuilding runs).</summary>
        public string PendingKey { get; private set; }

        /// <summary>The caption on the preview (null while the pending selection shows).</summary>
        public ManualCaption ShownCaption { get; private set; }

        public void Hide()
        {
            if (!_shown && _key == null) return;
            _shown = false; _key = null; PendingKey = null; ShownCaption = null;
            _overlay.Hide();
        }

        /// <summary>
        /// <paramref name="active"/> is the caption under the playhead; otherwise the pending selection
        /// (<paramref name="pendingKey"/>, runs built only when it changed) shows dimmed while editing.
        /// </summary>
        public void Update(ProjectDocument doc, CaptionScript script, ManualCaption active,
            string pendingKey, List<GlyphRun> pendingRuns, bool editable)
        {
            string key = null;
            List<GlyphRun> runs = null;
            bool dim = false;
            if (active != null)
            {
                if (active.kind != ManualCaptionKind.Silence) key = "c:" + active.id + ":" + (int)script + ":" + PageFonts.Version;
            }
            else if (pendingKey != null)
            {
                key = "p:" + pendingKey + ":" + (int)script + ":" + PageFonts.Version;
                dim = true;
            }
            if (key == null)
            {
                if (_shown) { _shown = false; _overlay.Hide(); }
                _key = null; PendingKey = null;
                return;
            }
            if (_overlay.Gesturing) return; // the finger owns the frame until it lifts
            var p = AyahStudio.Editor.CaptionPlacements.Effective(doc, active);
            ShownCaption = active;
            RefreshStyle(doc, active, key);
            bool same = _shown && key == _key && editable == _editable
                && _lastPlacement != null && CaptionOverlay.SamePlacement(p, _lastPlacement);
            if (same) return;
            if (key != _key)
            {
                runs = active != null ? QuranText.Script(script).Runs(active) : pendingRuns;
                if (runs == null) return; // pending runs not supplied yet for a new key
                _overlay.SetRuns(runs, script, active != null && active.kind == ManualCaptionKind.Words ? active.ayah : 0,
                    active != null && active.kind == ManualCaptionKind.Phrase && active.phraseWords == 0 ? active.phraseKey : null);
            }
            _shown = true; _key = key; _editable = editable;
            PendingKey = active == null ? pendingKey : null;
            _lastPlacement = p.Clone();
            // The overlay edits a COPY: a gesture never moves other captions; the host stores it on commit.
            _overlay.Show(p.Clone(), dim, editable);
        }

        /// <summary>Re-resolves the look and translation only when the caption or any style changed.</summary>
        private void RefreshStyle(ProjectDocument doc, ManualCaption caption, string key)
        {
            int version = AyahStudio.Editor.CaptionStyles.Version;
            int words = AyahStudio.Editor.OverlayRules.Version;
            if (version == _styleVersion && words == _wordVersion && key == _styleCaption) return;
            _styleVersion = version;
            _wordVersion = words;
            _styleCaption = key;
            var look = AyahStudio.Editor.CaptionStyles.Look(doc);
            var info = look.translationId > 0 ? QuranText.Translations.Find(look.translationId) : null;
            string text = info != null && caption != null ? QuranText.TranslationFor(caption, info.id) : string.Empty;
            var tr = AyahStudio.Editor.CaptionStyles.Resolve(doc, caption, CaptionTarget.Translation);
            bool split = SplitsTranslation(AyahStudio.Editor.CaptionWordEffects.Resolve(doc, caption));
            // The ayah's number in front of its translation, once: on the caption that starts the ayah. Not while its
            // words light up one by one (their timing is matched to the translation's own words).
            if (!split && caption != null && caption.kind == ManualCaptionKind.Words && caption.startWord == 0)
                text = AyahStudio.Editor.CaptionStyleSchema.NumberedTranslation(text, tr.Choice(AyahStudio.Editor.CaptionStyleSchema.TrNumber),
                    tr.Choice(AyahStudio.Editor.CaptionStyleSchema.Digits), caption.surah, caption.ayah);
            _overlay.SetStyle(AyahStudio.Editor.CaptionStyles.Resolve(doc, caption, CaptionTarget.Arabic), tr, text, info, split);
        }

        private static bool SplitsTranslation(AyahStudio.Editor.WordSpec words) => words.Any && words.Translation;

        /// <summary>Remember a live placement change so the next Update does not redo layout.</summary>
        public void Sync(CaptionPlacement p)
        {
            _lastPlacement = p.Clone();
        }
    }
}
