using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class SectionGateTests
    {
        // --- Captions always open; Text/Templates need a caption ------------------

        [Test]
        public void Captions_IsAlwaysOpen_WithOrWithoutSelection()
        {
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Captions, false, false));
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Captions, true, false));
        }

        [Test]
        public void TextAndTemplates_LockedUntilACaptionExists_RegardlessOfSelection()
        {
            foreach (bool selected in new[] { false, true })
            {
                Assert.IsFalse(SectionGate.CanOpen(ToolType.Text, selected, false));
                Assert.IsFalse(SectionGate.CanOpen(ToolType.Templates, selected, false));
                Assert.AreEqual(SectionBlock.NoCaptionsYet, SectionGate.BlockReason(ToolType.Text, selected, false));
            }
            StringAssert.Contains("Add a caption", SectionGate.Explain(SectionBlock.NoCaptionsYet));
        }

        // --- captions present: everything open -----------------------------------

        [Test]
        public void CaptionsPresent_UnlocksAllThree()
        {
            foreach (var tool in SectionGate.All)
            {
                Assert.IsTrue(SectionGate.CanOpen(tool, hasMediaSelected: true, hasCaptions: true),
                    $"{tool} must be open once captions exist.");
                Assert.AreEqual(SectionBlock.None, SectionGate.BlockReason(tool, true, true));
            }
        }

        [Test]
        public void OpenSections_ExplainNothing()
        {
            Assert.AreEqual(string.Empty, SectionGate.Explain(SectionBlock.None));
        }

        // --- shape ---------------------------------------------------------------

        [Test]
        public void OnlyThreeSectionsExist()
        {
            Assert.AreEqual(3, SectionGate.All.Length);
            CollectionAssert.AreEquivalent(
                new[] { ToolType.Captions, ToolType.Text, ToolType.Templates },
                SectionGate.All);
        }

        [Test]
        public void RemovedSectionValues_AreRejected()
        {
            Assert.IsFalse(SectionGate.IsSection(ToolType.None));
            Assert.IsFalse(SectionGate.CanOpen((ToolType)99, true, true));
        }

        // --- state/document overloads -------------------------------------------

        [Test]
        public void StateOverload_UsesLiveSelectionAndCaptionCount()
        {
            var state = new EditorState();
            var document = new ProjectDocument();

            Assert.AreEqual(SectionBlock.None,
                SectionGate.BlockReason(ToolType.Captions, state, document));

            state.Select("clip-1", ClipLane.Video);
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Captions, state, document));
            Assert.IsFalse(SectionGate.CanOpen(ToolType.Text, state, document));

            document.captions.Add(new CaptionSegment { id = "c1", surah = 1, startAyah = 1, endAyah = 1 });
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Text, state, document));
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Templates, state, document));
        }

        [Test]
        public void Deselecting_DoesNotRelockSections()
        {
            var state = new EditorState();
            var document = new ProjectDocument();
            state.Select("clip-1", ClipLane.Video);
            document.captions.Add(new CaptionSegment { id = "c1", surah = 1, startAyah = 1, endAyah = 1 });
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Templates, state, document));

            state.ClearSelection();
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Captions, state, document));
            Assert.IsTrue(SectionGate.CanOpen(ToolType.Text, state, document), "captions exist, selection is irrelevant");
        }
    }
}
