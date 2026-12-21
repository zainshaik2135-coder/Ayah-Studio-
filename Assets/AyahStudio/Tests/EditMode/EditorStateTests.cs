using NUnit.Framework;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Projects;
using UnityEngine;

namespace AyahStudio.Tests.EditMode
{
    public class EditorStateTests
    {
        [Test]
        public void Defaults_NoPanelAndEqualSplit()
        {
            var state = new EditorState();

            Assert.IsNull(state.selectedClipId);
            Assert.AreEqual(ToolType.None, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);
            Assert.AreEqual(1f, state.timelineZoom);
            Assert.AreEqual(0f, state.timelineScroll);
            Assert.AreEqual(0d, state.playheadSeconds);
            Assert.IsFalse(state.isPlaying);
        }

        [Test]
        public void ResetForNewProject_RestoresAllDefaults()
        {
            var state = new EditorState
            {
                selectedClipId = "clip",
                openPanel = ToolType.Templates,
                sectionFraction = 0.8f,
                timelineZoom = 3f,
                timelineScroll = 75f,
                playheadSeconds = 12.5,
                isPlaying = true
            };

            state.ResetForNewProject();

            Assert.IsNull(state.selectedClipId);
            Assert.AreEqual(ToolType.None, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);
            Assert.AreEqual(1f, state.timelineZoom);
            Assert.AreEqual(0f, state.timelineScroll);
            Assert.AreEqual(0d, state.playheadSeconds);
            Assert.IsFalse(state.isPlaying);
        }

        [TestCase(ToolType.Captions)]
        [TestCase(ToolType.Text)]
        [TestCase(ToolType.Templates)]
        public void TogglePanel_ClosedPanelOpensAtHalf(ToolType tool)
        {
            var state = new EditorState { sectionFraction = 0.8f };

            state.TogglePanel(tool);

            Assert.AreEqual(tool, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);
        }

        [TestCase(ToolType.Captions)]
        [TestCase(ToolType.Text)]
        [TestCase(ToolType.Templates)]
        public void TogglePanel_ActivePanelClosesAndReopensAtHalf(ToolType tool)
        {
            var state = new EditorState { openPanel = tool, sectionFraction = 0.2f };

            state.TogglePanel(tool);

            Assert.AreEqual(ToolType.None, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);

            state.TogglePanel(tool);

            Assert.AreEqual(tool, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);
        }

        [TestCase(ToolType.Captions, ToolType.Text)]
        [TestCase(ToolType.Text, ToolType.Templates)]
        [TestCase(ToolType.Templates, ToolType.Captions)]
        public void TogglePanel_SwitchingToolsResetsToHalf(ToolType previous, ToolType next)
        {
            var state = new EditorState { openPanel = previous, sectionFraction = 0.7f };

            state.TogglePanel(next);

            Assert.AreEqual(next, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);
        }

        [TestCase(ToolType.None)]
        [TestCase(ToolType.Captions)]
        [TestCase(ToolType.Text)]
        [TestCase(ToolType.Templates)]
        public void ClosePanel_AlwaysClearsPanelAndResetsToHalf(ToolType tool)
        {
            var state = new EditorState { openPanel = tool, sectionFraction = 0.8f };

            state.ClosePanel();

            Assert.AreEqual(ToolType.None, state.openPanel);
            Assert.AreEqual(EditorState.DefaultSectionFraction, state.sectionFraction);
        }

        [Test]
        public void PanelChanges_PreserveOtherEditorState()
        {
            var state = new EditorState
            {
                selectedClipId = "clip",
                timelineZoom = 3f,
                timelineScroll = 75f,
                playheadSeconds = 12.5,
                isPlaying = true
            };

            state.TogglePanel(ToolType.Captions);
            state.sectionFraction = 0.7f;
            state.TogglePanel(ToolType.Captions);
            state.TogglePanel(ToolType.Captions);
            state.ClosePanel();

            Assert.AreEqual("clip", state.selectedClipId);
            Assert.AreEqual(3f, state.timelineZoom);
            Assert.AreEqual(75f, state.timelineScroll);
            Assert.AreEqual(12.5, state.playheadSeconds);
            Assert.IsTrue(state.isPlaying);

            state.ClearSelection();
            Assert.IsNull(state.selectedClipId);
        }

        [TestCase(ToolType.Captions)]
        [TestCase(ToolType.Text)]
        [TestCase(ToolType.Templates)]
        public void TransientChanges_DoNotChangeProjectJsonOrCreateUndoEntries(ToolType tool)
        {
            var doc = new ProjectDocument
            {
                metadata = new ProjectMetadata
                {
                    id = "project",
                    name = "Unchanged",
                    aspectRatio = AspectRatio.Portrait9x16,
                    createdAtUnixMs = 100,
                    updatedAtUnixMs = 200
                }
            };
            doc.videoClips.Add(new TimelineClip { id = "clip", sourceIn = 1, sourceOut = 5 });
            string before = JsonUtility.ToJson(doc);
            var stack = new UndoRedoStack();
            var state = new EditorState();

            state.TogglePanel(tool);
            state.sectionFraction = EditorSplitLayout.DragFraction(500f, -200f, 1000f);
            state.sectionFraction = EditorSplitLayout.ClampFraction(state.sectionFraction, 300f);
            EditorSplitLayout.FitPreview(640f, 300f * (1f - state.sectionFraction), doc.metadata.aspectRatio.WidthOverHeight());
            state.TogglePanel(tool);
            state.TogglePanel(tool);
            state.TogglePanel(tool == ToolType.Captions ? ToolType.Text : ToolType.Captions);
            state.ClosePanel();
            state.ResetForNewProject();

            Assert.AreEqual(before, JsonUtility.ToJson(doc));
            StringAssert.DoesNotContain("\"sectionFraction\"", before);
            StringAssert.DoesNotContain("\"openPanel\"", before);
            Assert.IsFalse(stack.CanUndo);
            Assert.IsFalse(stack.CanRedo);
            Assert.IsNull(stack.Undo(doc));
            Assert.IsNull(stack.Redo(doc));
        }

        [Test]
        public void TransientChanges_PreserveExistingUndoAndRedoHistory()
        {
            var doc = new ProjectDocument { metadata = new ProjectMetadata { id = "project", name = "original" } };
            var stack = new UndoRedoStack();
            stack.PushSnapshot(doc);
            doc.metadata.name = "edited";
            stack.PushSnapshot(doc);
            doc.metadata.name = "latest";
            doc = stack.Undo(doc);
            string before = JsonUtility.ToJson(doc);
            var state = new EditorState();

            state.TogglePanel(ToolType.Captions);
            state.sectionFraction = EditorSplitLayout.DragFraction(500f, -100f, 1000f);
            state.TogglePanel(ToolType.Templates);
            state.ClosePanel();
            state.ResetForNewProject();

            Assert.AreEqual(before, JsonUtility.ToJson(doc));
            var original = stack.Undo(doc);
            Assert.AreEqual("original", original.metadata.name);
            Assert.IsFalse(stack.CanUndo);
            var edited = stack.Redo(original);
            Assert.AreEqual("edited", edited.metadata.name);
            var latest = stack.Redo(edited);
            Assert.AreEqual("latest", latest.metadata.name);
            Assert.IsFalse(stack.CanRedo);
        }
    }
}
