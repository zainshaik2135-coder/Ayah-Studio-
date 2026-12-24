using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Why a tool section can or cannot be opened. Every refusal carries a sentence the UI
    /// shows the user, so a locked section is never silently inert.
    /// </summary>
    public enum SectionBlock
    {
        None = 0,
        NoMediaSelected = 1,
        NoCaptionsYet = 2
    }

    /// <summary>
    /// Pure gating rules for the three editor sections. Independent of the UI and of project
    /// persistence: evaluating this must never mark a project dirty or push an undo entry.
    ///
    /// Rules (the toolbar swaps to clip tools while a clip is selected, so selection never gates):
    ///   Captions                  -> always open; adding a caption asks for a clip first
    ///   Text (surah/reciter names, own text, logos) -> always open
    ///   Templates                 -> open once at least one caption exists
    /// </summary>
    public static class SectionGate
    {
        public static readonly ToolType[] All =
        {
            ToolType.Captions,
            ToolType.Text,
            ToolType.Templates
        };

        public static bool CanOpen(ToolType tool, bool hasMediaSelected, bool hasCaptions) =>
            BlockReason(tool, hasMediaSelected, hasCaptions) == SectionBlock.None;

        public static SectionBlock BlockReason(ToolType tool, bool hasMediaSelected, bool hasCaptions)
        {
            if (tool == ToolType.None) return SectionBlock.None;
            if (!IsSection(tool)) return SectionBlock.NoMediaSelected;
            if (tool == ToolType.Captions || tool == ToolType.Text) return SectionBlock.None;
            return hasCaptions ? SectionBlock.None : SectionBlock.NoCaptionsYet;
        }

        public static bool IsSection(ToolType tool)
        {
            for (int i = 0; i < All.Length; i++)
                if (All[i] == tool) return true;
            return false;
        }

        /// <summary>Convenience overload reading the gate inputs straight from live state.</summary>
        public static SectionBlock BlockReason(ToolType tool, EditorState state, ProjectDocument document) =>
            BlockReason(tool,
                state != null && state.HasMediaSelected,
                document != null && document.captions != null && document.captions.Count > 0);

        public static bool CanOpen(ToolType tool, EditorState state, ProjectDocument document) =>
            BlockReason(tool, state, document) == SectionBlock.None;

        /// <summary>A short sentence explaining why a section is locked. Empty when open.</summary>
        public static string Explain(SectionBlock block)
        {
            switch (block)
            {
                case SectionBlock.NoMediaSelected:
                    return "Select a clip on the timeline first.";
                case SectionBlock.NoCaptionsYet:
                    return "Add a caption first, then this section unlocks.";
                default:
                    return string.Empty;
            }
        }
    }
}
