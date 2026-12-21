using System;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// The three editor tool sections. None means the timeline is showing.
    ///
    /// Reduced from the earlier seven placeholders: Background, Effects, Adjust and Media were
    /// removed because they duplicated responsibilities or are not yet specified. Media import
    /// is an editor action, not a section.
    /// </summary>
    public enum ToolType
    {
        None = 0,
        Captions = 1,
        Text = 2,
        Templates = 3
    }

    /// <summary>
    /// Transient UI state. Never persisted to the project document and never undoable.
    /// Changing any of these must not mark the project dirty.
    /// </summary>
    public class EditorState
    {
        public string selectedClipId;
        public ClipLane selectedLane = ClipLane.Video;
        public ToolType openPanel = ToolType.None;
        public float sectionFraction = DefaultSectionFraction;
        /// <summary>Timeline height in px while no section is open. Set by the preview/timeline divider.</summary>
        public float timelineHeight = DefaultTimelineHeight;
        public const float DefaultTimelineHeight = 250f;
        /// <summary>Captions screen: caption timeline share of the preview+timeline area (0 = hidden, max 0.5).</summary>
        public float captionTimelineFraction = EditorSplitLayout.DefaultCaptionTimelineFraction;
        /// <summary>The same divider while in the Style/Overlay tab; below 0 = not dragged there yet.</summary>
        public float styleTimelineFraction = -1f;
        /// <summary>Captions screen: height of the controls box (its grip trades it against the word box).</summary>
        /// <summary>Style/Overlay/Transition tabs: height of the small caption timeline (0 = closed).</summary>
        public float captionStripHeight = EditorSplitLayout.DefaultStrip;
        public float timelineScroll;

        /// <summary>
        /// Hides the scrolling lanes while a pinch keeps the user's fingers inside ScrollView's
        /// two-pointer floor. A pinch needs at least two fingers, and the ScrollView would
        /// otherwise eat the second one as a pan.
        /// </summary>
        public bool timelinePinching;

        /// <summary>
        /// The single source of truth for timeline time, play state and zoom. The
        /// <c>playheadSeconds</c> / <c>isPlaying</c> / <c>timelineZoom</c> members below are derived
        /// views of it, kept so older code and tests keep working while the systems move over.
        /// </summary>
        public readonly PlaybackState playback = new PlaybackState();

        /// <summary>Zoom level as the ratio the editor has always stored (1 = 16 px/s).</summary>
        public float timelineZoom
        {
            get => playback.PixelsPerSecond / PlaybackState.DefaultPixelsPerSecond;
            set => playback.SetPixelsPerSecond(value * PlaybackState.DefaultPixelsPerSecond);
        }

        /// <summary>
        /// Current time, read from <see cref="playback"/>. Assigning it is an explicit seek: the
        /// duration is made to contain the new value first, so a stored position can never be
        /// silently clamped to 0 by an empty clock (state is restored independently of documents).
        /// </summary>
        public double playheadSeconds
        {
            get => playback.CurrentTime;
            set => SetPlayhead(value);
        }

        /// <summary>Transport play flag, read from <see cref="playback"/>.</summary>
        public bool isPlaying
        {
            get => playback.IsPlaying;
            set => playback.SetPlaying(value);
        }

        /// <summary>
        /// An explicit seek used by callers that hold a position but not a document (restoring
        /// editor state, tests). Grows the clock's range when needed, never shrinks it.
        /// </summary>
        public void SetPlayhead(double seconds)
        {
            if (double.IsNaN(seconds) || double.IsInfinity(seconds)) return;
            double target = Math.Max(0d, seconds);
            if (target > playback.Duration) playback.SetDuration(target);
            playback.Seek(target);
        }

        /// <summary>True when a timeline clip is selected. Media gate input.</summary>
        public bool HasMediaSelected => !string.IsNullOrEmpty(selectedClipId);

        public void Select(string clipId, ClipLane lane)
        {
            selectedClipId = clipId;
            selectedLane = lane;
        }

        public void ClearSelection() => selectedClipId = null;

        // Sections open below half the workspace: the preview stays dominant and the
        // panel keeps more distance from the device bezels.
        public const float DefaultSectionFraction = 0.4f;

        public void TogglePanel(ToolType tool)
        {
            openPanel = openPanel == tool ? ToolType.None : tool;
            sectionFraction = DefaultSectionFraction;
        }

        public void ClosePanel()
        {
            openPanel = ToolType.None;
            sectionFraction = DefaultSectionFraction;
        }

        public void ResetForNewProject()
        {
            selectedClipId = null;
            selectedLane = ClipLane.Video;
            openPanel = ToolType.None;
            sectionFraction = DefaultSectionFraction;
            timelineHeight = DefaultTimelineHeight;
            captionTimelineFraction = EditorSplitLayout.DefaultCaptionTimelineFraction;
            styleTimelineFraction = -1f;
            captionStripHeight = EditorSplitLayout.DefaultStrip;
            timelineZoom = 1f;
            timelineScroll = 0f;
            timelinePinching = false;
            playback.Reset();
        }
    }
}

