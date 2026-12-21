using System;
using System.Collections;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Quran;

namespace AyahStudio.UI
{
    /// <summary>Mushaf page fonts arrive while the project is open: captions are drawn again, export waits for them.</summary>
    public sealed partial class EditorView
    {
        private int _pageFonts = PageFonts.Version;
        private bool _toldFontsMissing;

        private void TickPageFonts()
        {
            PageFonts.Tick(Time.realtimeSinceStartupAsDouble);
            if (_exporting) return;
            if (_pageFonts != PageFonts.Version && _fingers.Count == 0)
            {
                _pageFonts = PageFonts.Version;
                RebuildTimelineContent();
                if (_state.openPanel == ToolType.Captions) _captionView?.RefreshAll();
            }
            if (PageFonts.AnyFailed && !_toldFontsMissing && !UIKit.ModalOpen(Root))
            {
                _toldFontsMissing = true;
                UIKit.Notice(Root, "Quran font not downloaded",
                    "Connect to the internet once to get it. Until then these captions show in the Hafs font.");
            }
        }

        /// <summary>True when every caption on the timeline has its page fonts; asks for the missing ones.</summary>
        private bool PageFontsReady()
        {
            if (_document.manualCaptions == null) return true;
            var script = QuranText.Script(QuranText.Choice(_document.captionScript));
            bool ready = true;
            void Check(string clipId)
            {
                foreach (var caption in CaptionChain.ForMedia(_document.manualCaptions, clipId))
                    if (!script.FontsReady(caption)) ready = false;
            }
            foreach (var clip in _document.videoClips) Check(clip.id);
            foreach (var clip in _document.audioClips) Check(clip.id);
            return ready;
        }

        /// <summary>Export never swaps the chosen script silently: it waits for the fonts, or says why it cannot start.</summary>
        private IEnumerator WaitForPageFonts(Func<bool> cancelled, Action<string> failed)
        {
            if (PageFontsReady()) yield break;
            PageFonts.Retry();
            while (PageFonts.Busy && !cancelled()) { PageFonts.Tick(Time.realtimeSinceStartupAsDouble); yield return null; }
            if (!cancelled() && !PageFontsReady())
                failed("The Quran font for these captions is not downloaded yet. Connect to the internet and try again.");
        }
    }
}
