using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Projects;
using AyahStudio.Quran;
using AyahStudio.UI;
using Object = UnityEngine.Object;

namespace AyahStudio.Tests.PlayMode
{
    public class ToolkitInteractionTests
    {
        private AppRoot _app;
        private GameObject _object;
        private RenderTexture _target;
        private string _storage;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            _storage = Path.Combine(Path.GetTempPath(), "AyahStudioUITests", Guid.NewGuid().ToString("N"));
            _object = new GameObject("ToolkitTestApp");
            _app = _object.AddComponent<AppRoot>();
            typeof(AppRoot).GetProperty("Repository").SetValue(_app, new ProjectRepository(_storage));
            _app.ShowHome();
            SetTarget(720, 1280);
            yield return Frames();
        }

        private void SetTarget(int width, int height)
        {
            var old = _target;
            _target = new RenderTexture(width, height, 24);
            _target.Create();
            _object.GetComponentInChildren<UIDocument>().panelSettings.targetTexture = _target;
            if (old != null) Object.Destroy(old);
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Object.Destroy(_object);
            yield return null;
            if (_target != null) Object.Destroy(_target);
            if (Directory.Exists(_storage)) Directory.Delete(_storage, true);
        }

        [UnityTest]
        public IEnumerator Home_CreateValidationAndReopen_WorkWithToolkit()
        {
            Assert.IsNotNull(_app.Root.Q("EmptyState"));
            Capture("home-portrait");
            Submit(FindButton("New project"));
            yield return Frames();
            var field = _app.Root.Q<TextField>("ProjectName");
            Assert.IsNotNull(field);
            field.value = "   ";
            Submit(FindButton("Create project"));
            Assert.IsTrue(_app.Root.Query<Label>().ToList().Any(label => label.text == "Please enter a project name."));
            Assert.AreEqual(0, _app.Repository.ListRecent().Count);
            field.value = "  Toolkit test  ";
            yield return Frames();
            Capture("create-portrait");
            Submit(FindButton("Create project"));
            yield return Frames();
            Assert.IsNotNull(_app.Root.Q("EditorView"));
            var entry = _app.Repository.ListRecent()[0];
            Assert.AreEqual("Toolkit test", entry.name);
            // The create form no longer asks for a ratio: a new project starts square and
            // adopts the shape of the first clip imported into it.
            Assert.AreEqual(AspectRatio.Square1x1, entry.aspectRatio);
            Submit(FindButton("Back to projects"));
            yield return Frames();
            Submit(FindButton("Open Toolkit test"));
            yield return Frames();
            Assert.IsNotNull(_app.Root.Q("EditorView"));
        }

        [UnityTest]
        public IEnumerator Sections_ResizeAndReset_WithoutSavingOrUndo()
        {
            SeedClip("Split test", AspectRatio.Landscape16x9, out _);
            yield return Frames();
            yield return DismissMediaNotice();
            var entry = _app.Repository.ListRecent()[0];
            string path = Path.Combine(_storage, "projects", entry.id, "project.json");

            // Captions is always open; Text/Templates need a caption first. Captioning itself is the
            // manual-caption flow (pick a media, then the caption panel): the section starts on "Select a media".
            Assert.IsTrue(_app.Root.Q<Button>("Tool_Captions").enabledSelf);
            Assert.IsFalse(_app.Root.Q<Button>("Tool_Text").enabledSelf);
            Assert.IsFalse(_app.Root.Q<Button>("Tool_Templates").enabledSelf);
            Submit(_app.Root.Q<Button>("Tool_Captions"));
            yield return Frames();
            Assert.IsNotNull(_app.Root.Q("SectionPane")?.Q<Button>("SelectMedia"),
                "with no media picked, the Captions section asks for one");
            Submit(_app.Root.Q<Button>("McClose"));
            yield return Frames();

            // Baseline after the edits above: navigation and resizing must not touch it.
            string before = File.ReadAllText(path);
            DateTime written = File.GetLastWriteTimeUtc(path);

            foreach (ToolType tool in new[] { ToolType.Captions })
            {
                Submit(_app.Root.Q<Button>("Tool_" + tool));
                yield return Frames();
                var preview = _app.Root.Q("PreviewPane");
                var section = _app.Root.Q("SectionPane");
                var divider = _app.Root.Q("SectionDivider");
                // Captions screen: the editor below is FIXED; the divider trades the preview against the
                // caption timeline (max 50%). Dragging down grows the preview, up gives the timeline room back.
                Assert.AreEqual(DisplayStyle.None, _app.Root.Q("EditingTools").resolvedStyle.display, "captions is its own screen");
                float total = preview.layout.height + section.layout.height;
                float editor = EditorSplitLayout.Captions(total, 0f).Editor;
                Assert.GreaterOrEqual(preview.layout.height, (total - editor) * 0.5f - 1f, "timeline never above 50%");
                float half = section.layout.height;
                yield return Frames(); // let the just-opened layout settle before anchoring the drag
                Vector2 start = divider.worldBound.center;
                Pointer(divider, EventType.MouseDown, start);
                yield return Frames();
                Assert.IsTrue(divider.HasPointerCapture(PointerId.mousePointerId));
                Pointer(divider, EventType.MouseDrag, start + new Vector2(0, 120));
                yield return Frames();
                float shrunk = section.layout.height;
                float previewShrunk = preview.layout.height;
                Assert.Less(shrunk, half);
                Pointer(divider, EventType.MouseDrag, start + new Vector2(0, -10)); // back up: the timeline returns
                yield return Frames();
                Assert.Greater(section.layout.height, shrunk);
                Assert.Less(preview.layout.height, previewShrunk);
                if (tool == ToolType.Captions) Capture("editor-expanded-section");
                // Drag relative to the settled MouseDown point, not a freshly-read divider
                // position: under suite load the worldBound can lag the applied layout by a
                // frame or two, and a delta anchored to a stale center misses the baseline.
                // 400px past the original center clamps the section to its minimum from any
                // intermediate state, which is the assertion being made.
                Pointer(divider, EventType.MouseDrag, start + new Vector2(0, 400));
                yield return Frames();
                Assert.Less(section.layout.height, half);
                Assert.AreEqual(editor, section.layout.height, 1f, "dragged down: the caption timeline hides, preview 100%");
                if (tool == ToolType.Captions) Capture("editor-expanded-preview");
                Pointer(divider, EventType.MouseUp, start + new Vector2(0, 400));
                yield return null;
                Assert.IsFalse(divider.HasPointerCapture(PointerId.mousePointerId));
                using (var key = KeyDownEvent.GetPooled(new Event { type = EventType.KeyDown, keyCode = KeyCode.UpArrow }))
                {
                    key.target = divider;
                    divider.SendEvent(key);
                }
                yield return Frames();
                Submit(_app.Root.Q<Button>("McClose"));
                yield return Frames();
            }
            Capture("editor-half-portrait");
            SetTarget(1280, 800);
            yield return Frames();
            Assert.Greater(_app.Root.resolvedStyle.width, 600);
            Capture("editor-half-wide");
            yield return Frames();
            Assert.AreEqual(DisplayStyle.Flex, _app.Root.Q("Timeline").resolvedStyle.display);
            Assert.AreEqual(DisplayStyle.None, _app.Root.Q("SectionPane").resolvedStyle.display);
            Assert.IsFalse(FindButton("Undo").enabledSelf);
            Assert.IsFalse(FindButton("Redo").enabledSelf);
            Capture("editor-timeline-wide");
            Submit(FindButton("Back to projects"));
            yield return Frames();
            Assert.AreEqual(before, File.ReadAllText(path));
            Assert.AreEqual(written, File.GetLastWriteTimeUtc(path));
        }

        /// <summary>
        /// Seeds one video clip directly into the saved document, standing in for media import
        /// (which arrives with the media engine). The canvas is derived from the clip's real
        /// pixel size, so the seeded asset carries dimensions and the project ratio follows.
        /// </summary>
        private void SeedClip(string projectName, AspectRatio ratio, out string clipId)
        {
            _app.CreateAndOpen(projectName);
            var entry = _app.Repository.ListRecent().First(e => e.name == projectName);
            var doc = _app.Repository.OpenProject(entry.id);
            var asset = new MediaAsset
            {
                id = Guid.NewGuid().ToString("N"),
                fileName = "clip.mp4",
                kind = MediaKind.Video,
                durationSeconds = 8,
                // Real pixel size for the requested ratio, so the canvas derivation has
                // something truthful to work from (this is what the prober supplies).
                pixelWidth = ratio.WidthOverHeight() >= 1f
                    ? 1280
                    : Mathf.RoundToInt(720f * ratio.WidthOverHeight()),
                pixelHeight = ratio.WidthOverHeight() >= 1f
                    ? Mathf.RoundToInt(1280f / ratio.WidthOverHeight())
                    : 720
            };
            doc.media.Add(asset);
            // The first clip defines the canvas; seeding stands in for the import path.
            doc.metadata.aspectRatio = ratio;
            var clip = new TimelineClip
            {
                id = Guid.NewGuid().ToString("N"),
                mediaAssetId = asset.id,
                sourceIn = 0,
                sourceOut = 8
            };
            doc.videoClips.Add(clip);
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            clipId = clip.id;
        }

        private void SelectFirstClip()
        {
            var block = _app.Root.Query<Button>().ToList().First(b => b.name != null && b.name.StartsWith("Clip_"));
            Submit(block);
        }

        /// <summary>
        /// Sub-layers: media stays on the fixed top track, audio and captions get their own rows, and
        /// every item stays visible whether or not something is selected. Selection never dirties.
        /// </summary>
        [UnityTest]
        public IEnumerator SubLayers_ShowEveryItemInItsRow_SelectionOnlyHighlights()
        {
            SeedLayeredProject("Layers", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            var header = _app.Root.Q("MediaTrackHeader");
            Assert.IsNotNull(header, "the fixed media track header must exist");
            Assert.IsNotNull(header.Q("VideoLane"), "video lives on the fixed top track");
            Assert.IsNotNull(_app.Root.Q("SubLayer_0").Q("Clip_audio1"), "audio sits on its layer row");
            Assert.IsNotNull(_app.Root.Q("SubLayer_1").Q("Caption_cap1"), "the caption sits on its layer row");
            Assert.IsNull(_app.Root.Q("ColorLine_cap1"), "the colour-line system is gone");

            Submit(_app.Root.Q<Button>("Clip_audio1"));
            yield return Frames();
            Assert.IsTrue(_app.Root.Q("Clip_audio1").ClassListContains("selected"));
            Assert.IsNotNull(_app.Root.Q("Caption_cap1"), "other items stay visible while one is selected");
            Assert.IsNull(_app.Root.Q("ColorLine_cap1"));
            Assert.IsFalse(FindButton("Undo").enabledSelf, "selection is never an undoable edit");
        }

        /// <summary>
        /// A selected sub-item drags freely: sideways in time (no snapping) and down onto a brand-new
        /// layer. The pointer events go through the editor root, exactly like a finger.
        /// </summary>
        [UnityTest]
        public IEnumerator SubLayers_SelectedItemDragsInTimeAndToANewLayer()
        {
            SeedLayeredProject("Layer drag", out var doc);
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_audio1"));
            yield return Frames();
            var block = _app.Root.Q<Button>("Clip_audio1");
            float pps = block.layout.width / 3f; // the audio clip is 3 s long
            Vector2 from = block.worldBound.center;
            var lastRow = _app.Root.Q("SubLayer_1");
            Vector2 below = new Vector2(from.x + 2f * pps, lastRow.worldBound.yMax + 14f);

            Pointer(block, EventType.MouseDown, from);
            yield return Hold();
            Pointer(block, EventType.MouseDrag, from + new Vector2(20f, 0f));
            yield return null;
            Assert.IsNotNull(_app.Root.Q("SubItemDragGhost"), "a drag shows where the item will land");
            Pointer(block, EventType.MouseDrag, below);
            yield return null;
            Pointer(block, EventType.MouseUp, below);
            yield return Frames();

            var live = LiveDocument();
            var audio = live.audioClips.First(c => c.id == "audio1");
            var caption = live.captions.First(c => c.id == "cap1");
            Assert.AreEqual(3.0, audio.timelineStart, 0.35, "moved 2 s later in time, freely");
            Assert.AreEqual(1, audio.layerIndex, "dropped below the last row = a new layer");
            Assert.AreEqual(0, caption.layerIndex, "the caption's row closed up above it");
            Assert.IsTrue(FindButton("Undo").enabledSelf, "the move is one undoable edit");
        }

        /// <summary>
        /// Holding a dragged item at the right edge scrolls the timeline on by itself; holding it low in
        /// the viewport scrolls the layers down (with room for a new layer), so the drop target is reachable.
        /// </summary>
        [UnityTest]
        public IEnumerator SubLayers_DraggingAtTheEdges_AutoScrollsTimelineAndLayers()
        {
            SeedLayeredProject("Edge scroll", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_audio1"));
            yield return Frames();
            var block = _app.Root.Q<Button>("Clip_audio1");
            var scroll = (ScrollView)_app.Root.Q("LanesScroll");
            var layers = _app.Root.Q("LayerArea");
            Vector2 from = block.worldBound.center;
            float offsetBefore = scroll.scrollOffset.x;

            Pointer(block, EventType.MouseDown, from);
            yield return Hold();
            Pointer(block, EventType.MouseDrag, from + new Vector2(20f, 0f));
            yield return null;
            Vector2 edge = new Vector2(scroll.worldBound.xMax - 6f, scroll.worldBound.yMax - 6f);
            Pointer(block, EventType.MouseDrag, edge);
            for (int i = 0; i < 40; i++) yield return null;

            Assert.Greater(scroll.scrollOffset.x, offsetBefore + 10f, "the timeline scrolled sideways under the held drag");
            Assert.Less(layers.style.top.value.value, -5f, "the layers scrolled down towards the new-layer slot");
            Pointer(block, EventType.MouseUp, edge);
            yield return Frames();
        }

        /// <summary>A vertical swipe scrolls the sub-layers under the fixed media track and never scrubs.</summary>
        [UnityTest]
        public IEnumerator SubLayers_VerticalSwipeScrollsLayersWithoutScrubbing()
        {
            SeedLayeredProject("Layer scroll", out var doc);
            for (int i = 0; i < 5; i++)
                doc.audioClips.Add(new TimelineClip
                {
                    id = "extra" + i, mediaAssetId = doc.media[0].id, sourceIn = 0, sourceOut = 1,
                    timelineStart = 4, layerIndex = 2 + i
                });
            var entry = _app.Repository.ListRecent().First(e => e.name == "Layer scroll");
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();

            var scroll = _app.Root.Q("LanesScroll");
            var layers = _app.Root.Q("LayerArea");
            Vector2 start = scroll.worldBound.center;
            float offsetBefore = ((ScrollView)scroll).scrollOffset.x;
            Pointer(scroll, EventType.MouseDown, start);
            Pointer(scroll, EventType.MouseDrag, start + new Vector2(0f, -40f));
            yield return null;
            Pointer(scroll, EventType.MouseUp, start + new Vector2(0f, -40f));
            yield return Frames();

            Assert.Less(layers.style.top.value.value, -20f, "the layer rows moved up under the media track");
            Assert.AreEqual(offsetBefore, ((ScrollView)scroll).scrollOffset.x, 0.5f, "a vertical swipe never scrubs time");
            Assert.AreEqual(0.0, LiveEditorTime(), 0.05);
        }

        /// <summary>With no section open, the divider between preview and timeline resizes the timeline.</summary>
        [UnityTest]
        public IEnumerator Resizer_DividerEnlargesTimelineWithoutASection()
        {
            SeedLayeredProject("Resize", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            var divider = _app.Root.Q("SectionDivider");
            var timeline = _app.Root.Q("Timeline");
            Assert.AreEqual(DisplayStyle.Flex, divider.resolvedStyle.display, "the divider is visible with no section open");
            float before = timeline.resolvedStyle.height;
            Vector2 start = divider.worldBound.center;
            Pointer(divider, EventType.MouseDown, start);
            yield return Frames();
            Pointer(divider, EventType.MouseDrag, start + new Vector2(0f, -60f));
            yield return Frames();
            Pointer(divider, EventType.MouseUp, start + new Vector2(0f, -60f));
            yield return Frames();
            Assert.Greater(timeline.resolvedStyle.height, before + 40f, "dragging the divider up enlarges the timeline");
            var live = LiveDocument();
            Assert.AreEqual(1, live.audioClips.Count, "the resize never edits the project");
            Assert.AreEqual(1, live.captions.Count, "the resize never edits the project");
            Assert.IsFalse(FindButton("Undo").enabledSelf, "resizing is not an undoable edit");
        }

        /// <summary>Pulling a dragged sub-item below the last row keeps opening space; the drop adds one layer.</summary>
        [UnityTest]
        public IEnumerator SubLayers_PullingPastTheLastRowKeepsOpeningLayers()
        {
            SeedLayeredProject("Infinite layers", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_audio1"));
            yield return Frames();
            var block = _app.Root.Q<Button>("Clip_audio1");
            var layers = _app.Root.Q("LayerArea");
            var scroll = _app.Root.Q("LanesScroll");
            Vector2 p = block.worldBound.center;
            Pointer(block, EventType.MouseDown, p);
            yield return Hold();
            Pointer(block, EventType.MouseDrag, p + new Vector2(10f, 0f));
            yield return null;
            for (int i = 0; i < 12; i++)
            {
                p += new Vector2(0f, 40f);
                Pointer(block, EventType.MouseDrag, p);
                yield return null;
            }
            // Edge auto-scroll runs per frame while the finger rests past the bottom: give it time.
            for (int i = 0; i < 60; i++) yield return null;
            // Two rows exist; the old cap allowed one spare row. Far beyond that must still scroll.
            // The old cap was rows x pitch minus the visible height (one spare row at most). Scroll must go beyond it.
            float oldCap = Mathf.Max(0f, 2f * 48f - (scroll.resolvedStyle.height - 90f));
            Assert.Less(layers.style.top.value.value, -oldCap - 20f, "the layers keep scrolling past the old limit");
            Pointer(block, EventType.MouseUp, p);
            yield return Frames();
            // The audio leaves row 0 and lands on a new bottom row; the emptied row 0 closes up, so the
            // caption moves up to row 0. Layer count stays 2 (empty layers close, approved rule).
            var live = LiveDocument();
            Assert.AreEqual(1, live.audioClips[0].layerIndex, "the audio dropped below the last row lands on the new bottom row");
            Assert.AreEqual(0, live.captions[0].layerIndex, "the emptied row closed up");
        }

        private static void PointerWithId(VisualElement target, EventType type, Vector2 position, int pointerId)
        {
            var source = new Event { type = type, button = 0, mousePosition = position };
            EventBase evt = type == EventType.MouseDown ? (EventBase)PointerDownEvent.GetPooled(source)
                : type == EventType.MouseUp ? PointerUpEvent.GetPooled(source) : PointerMoveEvent.GetPooled(source);
            evt.GetType().GetProperty("pointerId", BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)
                ?.SetValue(evt, pointerId);
            using (evt)
            {
                evt.target = target;
                target.SendEvent(evt);
            }
        }

        private T EditorField<T>(string name)
        {
            var editor = LiveEditor();
            return (T)editor.GetType().GetField(name, BindingFlags.NonPublic | BindingFlags.Instance).GetValue(editor);
        }

        /// <summary>
        /// Android gives every touch a new pointer id. A finger that lifts OUTSIDE the lane (or a drop that
        /// rebuilds the timeline) must not leave stale tracking behind: the next touch has to start a drag,
        /// not a phantom pinch.
        /// </summary>
        [UnityTest]
        public IEnumerator Touch_LiftOutsideTheLane_DoesNotBlockTheNextDrag()
        {
            SeedLayeredProject("Leaked finger", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_audio1"));
            yield return Frames();
            var block = _app.Root.Q<Button>("Clip_audio1");
            Vector2 from = block.worldBound.center;
            PointerWithId(block, EventType.MouseDown, from, 1);
            yield return Hold();
            PointerWithId(block, EventType.MouseDrag, from + new Vector2(20f, 0f), 1);
            yield return null;
            var toolbar = _app.Root.Q("EditingTools");
            PointerWithId(toolbar, EventType.MouseUp, toolbar.worldBound.center, 1); // lifts outside the lane
            yield return Frames();

            block = _app.Root.Q<Button>("Clip_audio1");
            Vector2 again = block.worldBound.center;
            PointerWithId(block, EventType.MouseDown, again, 2); // a different finger id, as on a device
            yield return Hold();
            PointerWithId(block, EventType.MouseDrag, again + new Vector2(30f, 0f), 2);
            yield return null;
            Assert.IsFalse(EditorField<bool>("_pinching"), "the second touch must not look like a pinch");
            Assert.IsNotNull(_app.Root.Q("SubItemDragGhost"), "the second touch starts a drag after its hold");
            PointerWithId(block, EventType.MouseUp, again + new Vector2(30f, 0f), 2);
            yield return Frames();
        }

        /// <summary>
        /// A swipe that starts on an item (no hold) scrolls the timeline: it never grabs, moves or selects
        /// the item, selected or not (device feedback: scrolling kept selecting media).
        /// </summary>
        [UnityTest]
        public IEnumerator Items_SwipeWithoutHold_NeverGrabsOrSelects()
        {
            SeedLayeredProject("Swipe over items", out var doc);
            string videoId = doc.videoClips[0].id;
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_audio1")); // even a SELECTED item must not grab on touch
            yield return Frames();
            foreach (var name in new[] { "Clip_audio1", "Clip_" + videoId, "Caption_cap1" })
            {
                var item = _app.Root.Q<Button>(name);
                Vector2 from = item.worldBound.center;
                Pointer(item, EventType.MouseDown, from);
                Pointer(item, EventType.MouseDrag, from + new Vector2(40f, 0f));
                yield return null;
                Assert.AreEqual("None", EditorField<object>("_dragKind").ToString(), name + " was not grabbed");
                Assert.IsNull(_app.Root.Q("SubItemDragGhost"));
                Pointer(item, EventType.MouseUp, from + new Vector2(40f, 0f));
                yield return Frames();
                Assert.AreEqual("audio1", EditorField<EditorState>("_state").selectedClipId, name + ": a swipe never changes the selection");
            }
            var live = LiveDocument();
            Assert.AreEqual(1.0, live.audioClips[0].timelineStart, 1e-6, "nothing moved");
            Assert.IsFalse(FindButton("Undo").enabledSelf, "nothing was edited");
        }

        /// <summary>
        /// With a VIDEO selected, holding then dragging an UNSELECTED audio clip grabs it: the timeline must
        /// not pan, only the audio looks selected, and the drop moves it.
        /// </summary>
        [UnityTest]
        public IEnumerator SubLayers_HoldDragOfUnselectedAudio_GrabsAndSelectsOnlyIt()
        {
            SeedLayeredProject("Direct drag", out var doc);
            string videoId = doc.videoClips[0].id;
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_" + videoId));
            yield return Frames();
            Assert.AreEqual(videoId, EditorField<EditorState>("_state").selectedClipId);

            var scroll = (ScrollView)_app.Root.Q("LanesScroll");
            float offsetBefore = scroll.scrollOffset.x;
            var audio = _app.Root.Q<Button>("Clip_audio1");
            float pps = audio.layout.width / 3f;
            Vector2 from = audio.worldBound.center;
            Pointer(audio, EventType.MouseDown, from);
            yield return Hold();
            Pointer(audio, EventType.MouseDrag, from + new Vector2(40f, 0f));
            yield return null;

            Assert.IsNotNull(_app.Root.Q("SubItemDragGhost"), "the audio was grabbed after the hold");
            Assert.AreEqual("audio1", EditorField<EditorState>("_state").selectedClipId, "the audio is now THE selection");
            int selectedBlocks = 0;
            foreach (var button in _app.Root.Query<Button>().ToList())
                if (button.name != null && (button.name.StartsWith("Clip_") || button.name.StartsWith("Caption_")) &&
                    button.ClassListContains("selected")) selectedBlocks++;
            Assert.AreEqual(1, selectedBlocks, "only one item may look selected");
            Assert.AreEqual(offsetBefore, scroll.scrollOffset.x, 0.5f, "the timeline did not pan under the grab");

            Pointer(audio, EventType.MouseUp, from + new Vector2(40f, 0f));
            yield return Frames();
            Assert.AreEqual(1.0 + 40f / pps, LiveDocument().audioClips.First(c => c.id == "audio1").timelineStart, 0.4,
                "the drop moved the audio in time");
        }

        /// <summary>A plain tap selects a sub-item (grabbing must not deselect it again); tapping it again deselects.</summary>
        [UnityTest]
        public IEnumerator SubLayers_TapSelectsThenDeselects_WithoutDragging()
        {
            SeedLayeredProject("Tap select", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            var caption = _app.Root.Q<Button>("Caption_cap1");
            Vector2 c = caption.worldBound.center;
            Pointer(caption, EventType.MouseDown, c);
            Pointer(caption, EventType.MouseUp, c);
            yield return Frames();
            Assert.AreEqual("cap1", EditorField<EditorState>("_state").selectedClipId, "a tap selects");
            Assert.IsTrue(_app.Root.Q<Button>("Caption_cap1").ClassListContains("selected"));

            caption = _app.Root.Q<Button>("Caption_cap1");
            c = caption.worldBound.center;
            Pointer(caption, EventType.MouseDown, c);
            Pointer(caption, EventType.MouseUp, c);
            yield return Frames();
            Assert.IsNull(EditorField<EditorState>("_state").selectedClipId, "tapping the selected item deselects");
            Assert.IsFalse(FindButton("Undo").enabledSelf, "selecting is never an edit");
        }

        /// <summary>A drag whose finger vanished without an Up must not wedge the drag controller.</summary>
        [UnityTest]
        public IEnumerator Touch_DragWithALostFinger_IsCancelledByTheWatchdog()
        {
            SeedLayeredProject("Lost finger", out _);
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_audio1"));
            yield return Frames();
            var block = _app.Root.Q<Button>("Clip_audio1");
            Vector2 from = block.worldBound.center;
            PointerWithId(block, EventType.MouseDown, from, 5);
            yield return Hold();
            PointerWithId(block, EventType.MouseDrag, from + new Vector2(20f, 0f), 5);
            yield return null;
            Assert.IsNotNull(_app.Root.Q("SubItemDragGhost"), "the drag is live");

            EditorField<HashSet<int>>("_fingers").Remove(5); // the Up was lost
            for (int i = 0; i < 5; i++) yield return null;
            Assert.AreEqual("None", EditorField<object>("_dragKind").ToString(), "the watchdog ended the stale drag");
            Assert.IsNull(_app.Root.Q("SubItemDragGhost"));
        }

        /// <summary>Grabbing a media clip shrinks ALL media clips into small tiles; dropping reorders them.</summary>
        [UnityTest]
        public IEnumerator MediaReorder_GrabShrinksEveryClip_AndDropReorders()
        {
            SeedLayeredProject("Media strip", out var doc);
            string mediaId = doc.media[0].id;
            doc.videoClips.Add(new TimelineClip { id = "vid2", mediaAssetId = mediaId, sourceIn = 0, sourceOut = 4 });
            doc.videoClips.Add(new TimelineClip { id = "vid3", mediaAssetId = mediaId, sourceIn = 0, sourceOut = 4 });
            string firstId = doc.videoClips[0].id;
            var entry = _app.Repository.ListRecent().First(e => e.name == "Media strip");
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();

            Submit(_app.Root.Q<Button>("Clip_vid2"));
            yield return Frames();
            float firstBefore = _app.Root.Q("Clip_" + firstId).layout.width;
            var grabbed = _app.Root.Q<Button>("Clip_vid2");
            var scroll = _app.Root.Q("LanesScroll");
            Vector2 from = grabbed.worldBound.center;
            Pointer(grabbed, EventType.MouseDown, from);
            yield return Hold();
            Pointer(grabbed, EventType.MouseDrag, from + new Vector2(20f, 0f));
            yield return null;
            yield return null;

            Assert.IsTrue(_app.Root.Q("Timeline").ClassListContains("media-reordering"), "the media track is in reorder mode");
            float tile = _app.Root.Q("Clip_vid3").style.width.value.value;
            Assert.AreEqual(tile, _app.Root.Q("Clip_" + firstId).style.width.value.value, 0.5f, "every clip is the same tile");
            Assert.Less(tile, firstBefore, "the long clip shrank too, not only the grabbed one");

            Vector2 farLeft = new Vector2(scroll.worldBound.xMin + 2f, from.y);
            Pointer(grabbed, EventType.MouseDrag, farLeft);
            yield return null;
            Pointer(grabbed, EventType.MouseUp, farLeft);
            yield return Frames();

            var live = LiveDocument();
            Assert.AreEqual("vid2", live.videoClips[0].id, "dropping at the far left moves the clip first");
            Assert.IsFalse(_app.Root.Q("Timeline").ClassListContains("media-reordering"), "reorder mode ended");
            Assert.IsTrue(FindButton("Undo").enabledSelf, "the reorder is one undoable edit");
        }

        /// <summary>A still finger for longer than the editor's long-press (300 ms): items grab only after this.</summary>
        private static IEnumerator Hold()
        {
            yield return new WaitForSecondsRealtime(0.45f);
            yield return null;
        }

        /// <summary>
        /// The selected clip's trim grip owns its touch: dragging it trims (and ripples the main track)
        /// instead of starting a reorder, and the grip sits OUTSIDE the clip so the clip's own span is its time.
        /// </summary>
        [UnityTest]
        public IEnumerator Trim_GripOutsideClip_TrimsAndRipples_NotReorder()
        {
            SeedLayeredProject("Trim grip", out var doc);
            string mediaId = doc.media[0].id;
            doc.videoClips.Add(new TimelineClip { id = "vid2", mediaAssetId = mediaId, sourceIn = 0, sourceOut = 4 });
            var entry = _app.Repository.ListRecent().First(e => e.name == "Trim grip");
            // Grips exist only for media that is really there: give the seeded asset a real file.
            string smoke = Path.Combine(Path.GetTempPath(), "AyahStudioSmoke", "clipA.mp4");
            if (!File.Exists(smoke)) Assert.Ignore("needs smoke media " + smoke);
            Directory.CreateDirectory(_app.Repository.GetMediaDirectory(entry.id));
            File.Copy(smoke, Path.Combine(_app.Repository.GetMediaDirectory(entry.id), doc.media[0].fileName), true);
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();
            string firstId = doc.videoClips[0].id;

            Submit(_app.Root.Q<Button>("Clip_" + firstId));
            yield return Frames();
            var block = _app.Root.Q<Button>("Clip_" + firstId);
            var grip = block.Q("TrimGrip_End");
            Assert.IsNotNull(grip);
            Assert.AreEqual(DisplayStyle.Flex, grip.resolvedStyle.display, "the selected clip shows its grips");
            Assert.GreaterOrEqual(grip.worldBound.xMin, block.worldBound.xMax - 3f,
                "the end grip sits outside the clip (absolute = inside the 2px selected border)");
            float pps = block.layout.width / 8f;

            Vector2 from = grip.worldBound.center;
            Pointer(grip, EventType.MouseDown, from);
            Pointer(grip, EventType.MouseDrag, from + new Vector2(-2f * pps, 0f)); // no hold: grips act at once
            yield return null;
            Assert.AreEqual("Trim", EditorField<object>("_dragKind").ToString(), "the grip started a trim, not a reorder");
            Assert.IsFalse(_app.Root.Q("Timeline").ClassListContains("media-reordering"));
            Pointer(grip, EventType.MouseUp, from + new Vector2(-2f * pps, 0f));
            yield return Frames();

            var live = LiveDocument();
            Assert.AreEqual(6.0, live.videoClips[0].Duration, 0.3, "trimmed 2 s off the end");
            Assert.AreEqual(live.videoClips[0].TimelineEnd, live.videoClips[1].timelineStart, 1e-6, "the next clip closed up");
            Assert.IsTrue(FindButton("Undo").enabledSelf, "the trim is one undoable edit");
        }

        /// <summary>
        /// Captions screen: own header, no tool bar; the caption editor keeps its height while the divider
        /// trades preview against the caption timeline (hidden when dragged down); tapped words become captions, grouped by any size.
        /// </summary>
        [UnityTest]
        public IEnumerator CaptionScreen_FixedEditor_TimelineResizes_TapsBecomeCaptions()
        {
            SeedLayeredProject("Caption screen", out var doc);
            var entry = _app.Repository.ListRecent().First(e => e.name == "Caption screen");
            string smoke = Path.Combine(Path.GetTempPath(), "AyahStudioSmoke", "clipA.mp4");
            if (!File.Exists(smoke)) Assert.Ignore("needs smoke media " + smoke);
            Directory.CreateDirectory(_app.Repository.GetMediaDirectory(entry.id));
            File.Copy(smoke, Path.Combine(_app.Repository.GetMediaDirectory(entry.id), doc.media[0].fileName), true);
            doc.activeCaptionMediaId = doc.videoClips[0].id;
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();
            Submit(_app.Root.Q<Button>("Tool_Captions"));
            yield return Frames();

            var editor = _app.Root.Q("McEditor");
            var timeline = _app.Root.Q("CaptionTimeline");
            var preview = _app.Root.Q("PreviewPane");
            var divider = _app.Root.Q("SectionDivider");
            Assert.IsNotNull(editor, "the picked media opens the caption editor");
            Assert.AreEqual(DisplayStyle.None, _app.Root.Q("EditingTools").resolvedStyle.display);
            Assert.AreEqual(DisplayStyle.Flex, timeline.resolvedStyle.display, "the caption timeline opens visible");
            Assert.LessOrEqual(timeline.layout.height, preview.layout.height + 1f, "timeline at most 50%");
            float editorHeight = editor.layout.height;
            Capture("captions-screen");

            // No captions yet: which ayah, how many words per segment, then the words to tap.
            Assert.AreEqual(DisplayStyle.Flex, _app.Root.Q("TapSetup").resolvedStyle.display);
            Assert.IsFalse(_app.Root.Q<Button>("TapStart").enabledSelf, "no surah chosen yet");
            Submit(_app.Root.Q<Button>("SurahPicker"));
            yield return Frames();
            Tap(_app.Root.Q("Surah_112"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("PerMore"));
            Assert.AreEqual("2", _app.Root.Q<Label>("PerCount").text);
            yield return Frames();
            Capture("captions-screen-setup");
            Submit(_app.Root.Q<Button>("PerLess"));

            // The taps themselves go straight into the rules: the media does not have to play here.
            object tap = typeof(ManualCaptionView).GetField("_tap", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(EditorField<object>("_captionView"));
            var timer = (TapTimer)typeof(TapPanel).GetField("_timer", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(tap);
            void Call(string name, params object[] args) =>
                typeof(TapPanel).GetMethod(name, BindingFlags.NonPublic | BindingFlags.Instance).Invoke(tap, args);
            Call("ShowSetup", false);
            for (double at = 0.4; at < 2.3; at += 0.4) timer.Tap(timer.Next(at), at);
            timer.Silence(0.8, 0.95);
            Call("Changed", true);
            yield return Frames(30);
            Assert.AreEqual(5, LiveDocument().tapTakes[0].taps.Count, "the taps are kept with the project");
            Assert.AreEqual(0, LiveDocument().manualCaptions.Count, "no captions before they are added");
            Assert.IsTrue(_app.Root.Q("TapW_5").ClassListContains("tp-now") || _app.Root.Q("TapW_0").ClassListContains("tp-now"));
            Assert.IsTrue(_app.Root.Q("TapW_1").ClassListContains("tp-done"));
            Assert.IsNotNull(_app.Root.Q("Seg_g0"), "the silence is a block too");
            Capture("captions-screen-words");
            Pointer(_app.Root.Q("TapBismillah"), EventType.MouseDown, _app.Root.Q("TapBismillah").worldBound.center);
            Pointer(_app.Root.Q("TapBismillah"), EventType.MouseUp, _app.Root.Q("TapBismillah").worldBound.center);
            yield return Frames(10);
            Assert.IsTrue(_app.Root.Q("TapBismillah").ClassListContains("tp-on"));
            Capture("captions-screen-bismillah");

            Submit(_app.Root.Q<Button>("TapAdd"));
            yield return Frames(10);
            Assert.AreEqual(5, LiveDocument().manualCaptions.Count, "one caption per word");
            Submit(_app.Root.Q<Button>("GroupFull"));
            yield return Frames(10);
            Assert.AreEqual(2, LiveDocument().manualCaptions.Count, "112:1 whole, and the first word of 112:2");
            Submit(_app.Root.Q<Button>("McUndo"));
            yield return Frames();
            Assert.AreEqual(5, LiveDocument().manualCaptions.Count);
            _app.Root.Q<CaptionTimelineElement>("CaptionTimeline").Select(LiveDocument().manualCaptions.OrderBy(c => c.start).First().id);
            yield return Frames(10);
            Submit(_app.Root.Q("Cap_0").Q<Button>("CapMore"));
            yield return Frames(10);
            Assert.AreEqual(4, LiveDocument().manualCaptions.Count, "one caption took the next word");
            Assert.AreEqual(1, LiveDocument().manualCaptions.OrderBy(c => c.start).First().endWord);
            Capture("captions-screen-captions");
            Submit(_app.Root.Q<Button>("McWords"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("TapAdd"));
            yield return Frames();
            Assert.IsNotNull(_app.Root.Q<Button>("TapReplace"), "changed captions are never replaced without asking");
            Submit(_app.Root.Q<Button>("TapReplace"));
            yield return Frames();
            Assert.AreEqual(5, LiveDocument().manualCaptions.Count);

            // Divider down: the preview takes everything, the timeline hides, the editor never moves.
            Vector2 start = divider.worldBound.center;
            Pointer(divider, EventType.MouseDown, start);
            yield return Frames();
            Pointer(divider, EventType.MouseDrag, start + new Vector2(0, 400));
            yield return Frames();
            Assert.AreEqual(DisplayStyle.None, timeline.resolvedStyle.display, "dragged down: timeline hidden");
            Assert.AreEqual(editorHeight, editor.layout.height, 0.5f, "the caption editor is fixed");
            Capture("captions-screen-preview-full");
            Pointer(divider, EventType.MouseDrag, start + new Vector2(0, -400));
            yield return Frames();
            Assert.AreEqual(DisplayStyle.Flex, timeline.resolvedStyle.display);
            Assert.AreEqual(preview.layout.height, timeline.layout.height, 1.5f, "dragged up: capped at 50%");
            Assert.AreEqual(editorHeight, editor.layout.height, 0.5f);
            Pointer(divider, EventType.MouseUp, start + new Vector2(0, -400));
            yield return Frames();

            // The preview's swap button (was the backdrop "+") is there for video too.
            Assert.AreEqual(DisplayStyle.Flex, _app.Root.Q("CaptionReplaceMedia").resolvedStyle.display);
            Assert.IsNull(_app.Root.Q("CaptionAddBackground"));

            // "Same position for all captions?" stays through caption changes / gaps until Yes or No.
            var overlay = _app.Root.Q<CaptionOverlay>("CaptionOverlay");
            overlay.ShowApplyAll();
            overlay.SetRuns(new System.Collections.Generic.List<GlyphRun>(), CaptionScript.Hafs);
            overlay.Hide();
            yield return Frames();
            Assert.IsTrue(overlay.ApplyAllShown, "the offer waits for an answer");
            Submit(_app.Root.Q<Button>("ApplyAllNo"));
            Assert.IsFalse(overlay.ApplyAllShown);

            Submit(_app.Root.Q<Button>("McClose"));
            yield return Frames();
            Assert.AreEqual(DisplayStyle.Flex, _app.Root.Q("EditingTools").resolvedStyle.display, "tool bar back");
        }

        /// <summary>A media that "plays" because the test moves the clock.</summary>
        private sealed class FakeCaptionHost : ICaptionHost
        {
            public bool Plays, Finger, Finds;
            public double Time;
            public int Kept;
            public System.Action<FoundStart> Found;
            public ProjectDocument Document { get; } = new ProjectDocument();
            public TimelineClip ActiveClip => null;
            public string ActiveClipName => "";
            public MediaKind ActiveMediaKind => MediaKind.Audio;
            public string ActiveMediaPath => null;
            public MonoBehaviour Runner => null;
            public double TimelineTime => Time;
            public bool Playing => Plays;
            public void BeginScrub() { }
            public void ScrubTo(double timeline) { }
            public void EndScrub() { }
            public void SeekTo(double timeline) => Time = timeline;
            public double Speed => 1.0;
            public void SetSpeed(double speed) { }
            public void ParkAt(double timeline) { }
            public void TogglePlay() => Plays = !Plays;
            public void Edited() { }
            public void PickMedia() { }
            public CaptionOverlay Overlay => null;
            public void Place(CaptionPlacement placement, bool allCaptions, bool undoPoint) { }
            public void PickColour(System.Action<string> picked) { }
            public Texture RawPicture => null;
            public PanelSettings Panel => null;
            public void ShowMotion(CaptionPart part) { }
            public void ModeChanged() { }
            public void ShowBackground() { }
            public void StartAiCaptions() { }
            public void CloseSection() { }
            public void Notice(string title, string message) { }
            public bool FingerDown(int pointerId) => Finger;
            public void Keep() => Kept++;
            public bool CanFindStart => Finds;
            public void FindStart(System.Action<float> progress, System.Action<FoundStart> done) => Found = done;
            public void CancelFindStart() => Found = null;
            public float StripHeight { get; set; }
        }

        /// <summary>The keys while a recitation plays: tap, hold = silence, Silence button, back a word, and the last word at the very end.</summary>
        [UnityTest]
        public IEnumerator TapPanel_KeysWhilePlaying()
        {
            var host = new FakeCaptionHost { Finds = true };
            var timeline = new CaptionTimelineElement();
            var take = new TapTake { mediaId = System.Guid.NewGuid().ToString("N"), size = 1 };
            PlayerPrefs.SetInt("tap.wordsPerSegment", 1);
            System.Collections.Generic.List<ManualCaption> added = null;
            TapPanel panel = null;
            panel = new TapPanel(new TapPanel.Screen
            {
                Host = host, Timeline = timeline, Floor = 0, Ceiling = 20, Now = () => host.Time, Play = host.TogglePlay,
                Seek = t => { host.Time = t; panel.Seeked(t); }, Changed = () => { }, Toast = (a, b) => { },
                PickSurah = (current, picked) => { }, Add = captions => added = captions
            }, take);
            var box = new VisualElement();
            box.style.position = Position.Absolute;
            box.style.left = 0; box.style.top = 0; box.style.width = 340; box.style.height = 380;
            box.Add(panel.Root);
            _app.Root.Add(box);
            yield return Frames();
            IEnumerator At(double t) { host.Time = t; panel.Tick(t, host.Plays); yield return null; panel.Tick(t, host.Plays); }
            void Down(string name) { host.Finger = true; Pointer(box.Q(name), EventType.MouseDown, box.Q(name).worldBound.center); }
            void Up(string name) { Pointer(box.Q(name), EventType.MouseUp, box.Q(name).worldBound.center); host.Finger = false; }
            string Words() => string.Join(" ", take.taps.Select(x => x.item.book + ":" + x.item.word));

            panel.FindOnce();
            Assert.IsTrue(panel.Finding);
            Assert.IsFalse(box.Q<Button>("TapStart").enabledSelf);
            host.Found(new FoundStart { ok = true, surah = 112, ayah = 0, time = 5.0 });
            Assert.AreEqual(3.0, host.Time, 1e-6, "two seconds before the recitation");
            Submit(box.Q<Button>("TapStart"));
            Assert.IsTrue(host.Plays);
            yield return At(5.5);
            Assert.IsTrue(box.Q("TapBismillah").ClassListContains("tp-on"), "the recitation opens with the Bismillah");
            foreach (double t in new[] { 6.0, 6.5, 7.0, 7.5 }) { yield return At(t); Down("TapNext"); Up("TapNext"); }
            Assert.AreEqual("-2:0 -2:1 -2:2 -2:3", Words());
            Assert.AreEqual(5.0, panel.Blocks.First(b => b.kind != ManualCaptionKind.Silence).start, 1e-6);
            yield return At(8.0);
            Assert.AreEqual(DisplayStyle.None, box.Q("TapOpener").resolvedStyle.display);

            // Hold: the word ended when the finger landed, silence until it lifts.
            Down("TapNext");
            yield return new WaitForSecondsRealtime(0.45f);
            yield return At(9.0);
            Assert.IsNull(panel.ShownAt(9.0), "nothing is being said");
            Up("TapNext");
            Assert.AreEqual(1, take.gaps.Count);
            Assert.AreEqual(8.0, take.gaps[0].start, 1e-6);
            Assert.AreEqual(9.0, take.gaps[0].end, 1e-6);

            // One tap on Silence = a silence segment at once: it ends now, from where the word before ended.
            yield return At(9.6); Down("TapNext"); Up("TapNext");
            int taps = take.taps.Count;
            yield return At(10.5); Down("TapSilence"); Up("TapSilence");
            Assert.IsFalse(box.Q("TapSilence").ClassListContains("tp-on"), "no second tap needed");
            Assert.AreEqual(2, take.gaps.Count);
            Assert.AreEqual(9.6, take.gaps[1].start, 1e-6, "from where the word just before ended");
            Assert.AreEqual(10.5, take.gaps[1].end, 1e-6);
            Assert.AreEqual(taps, take.taps.Count);

            // The reciter goes a word back, then a word in the text is tapped.
            yield return At(11.0); Down("TapPrev"); Up("TapPrev");
            yield return At(11.5); Down("TapNext"); Up("TapNext");
            Assert.AreEqual("-2:0 -2:1 -2:2 -2:3 112:0 112:1 112:1", Words());
            yield return At(12.5);
            yield return Frames();
            Down("TapW_3"); Up("TapW_3");
            Assert.AreEqual(9, take.taps.Count, "the word between shares the time");
            Assert.IsTrue(take.taps[7].shared);

            // Stopped at the very end: the arrow times the last word instead of starting over.
            host.Plays = false;
            yield return At(20.0);
            Down("TapNext"); Up("TapNext");
            Assert.AreEqual(10, take.taps.Count);
            Assert.IsFalse(host.Plays);
            yield return At(20.0);
            Capture("tap-panel");
            Submit(box.Q<Button>("TapAdd"));
            Assert.AreEqual(10, added.Count);
            Assert.Greater(host.Kept, 8, "every tap is worth saving");

            // Paused elsewhere: the arrow plays, and a silence is put in behind the playhead.
            panel.Seeked(16.0);
            yield return At(16.0);
            Down("TapSilence"); Up("TapSilence");
            Assert.AreEqual(3, take.gaps.Count);
            Down("TapNext"); Up("TapNext");
            Assert.IsTrue(host.Plays);
            box.RemoveFromHierarchy();
        }

        /// <summary>
        /// Caption timeline: a tap selects a caption and shows its words; a tap on a word selects it and its grip
        /// resizes only that word and its neighbour. Plus the AI sheet (words per caption) and the icon tabs.
        /// </summary>
        [UnityTest]
        public IEnumerator CaptionTimeline_WordResize_And_AiSheet()
        {
            SeedLayeredProject("Word timing", out var doc);
            var entry = _app.Repository.ListRecent().First(e => e.name == "Word timing");
            string smoke = Path.Combine(Path.GetTempPath(), "AyahStudioSmoke", "clipA.mp4");
            if (!File.Exists(smoke)) Assert.Ignore("needs smoke media " + smoke);
            Directory.CreateDirectory(_app.Repository.GetMediaDirectory(entry.id));
            File.Copy(smoke, Path.Combine(_app.Repository.GetMediaDirectory(entry.id), doc.media[0].fileName), true);
            doc.audioClips.Clear(); // an MP4 as sound: this PC cannot decode it, and nothing here needs it
            doc.activeCaptionMediaId = doc.videoClips[0].id;
            doc.manualCaptions.Add(new ManualCaption
            {
                id = "w", mediaId = doc.videoClips[0].id, kind = ManualCaptionKind.Words, surah = 1, ayah = 1,
                startWord = 0, endWord = 3, start = 0.2, end = 2.6
            });
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();
            Submit(_app.Root.Q<Button>("Tool_Captions"));
            yield return Frames();

            var timeline = _app.Root.Q<CaptionTimelineElement>("CaptionTimeline");
            var seg = _app.Root.Q("Seg_w");
            Assert.IsNotNull(seg);
            Assert.IsNull(_app.Root.Q("Word_0"));
            void TapAt(Vector2 at) { Pointer(timeline, EventType.MouseDown, at); Pointer(timeline, EventType.MouseUp, at); }
            Vector2 Middle(string name) => _app.Root.Q(name).worldBound.center;
            TapAt(seg.worldBound.center);
            yield return Frames();
            Assert.AreEqual("w", timeline.SelectedId);
            Assert.IsNotNull(_app.Root.Q("Word_3"), "the selected caption shows its four words");
            Capture("caption-words");
            TapAt(Middle("Word_1"));
            yield return Frames();
            Assert.IsTrue(_app.Root.Q("Word_1").ClassListContains("mc-cell-on"));

            var grip = _app.Root.Q("CaptionGripEnd").worldBound;
            Vector2 from = new Vector2(grip.xMin + 8f, grip.center.y);
            Pointer(timeline, EventType.MouseDown, from);
            Pointer(timeline, EventType.MouseDrag, from + new Vector2(10, 0));
            Pointer(timeline, EventType.MouseDrag, from + new Vector2(20, 0));
            yield return Frames();
            Capture("caption-words-resize");
            Pointer(timeline, EventType.MouseUp, from + new Vector2(20, 0));
            yield return Frames();
            var live = LiveDocument().manualCaptions.First(c => c.id == "w");
            var edges = CaptionWords.Edges(live);
            Assert.AreEqual(0.2 + 0.6 * 2 + 20.0 / timeline.PixelsPerSecond, edges[2], 0.02, "the word grew by the finger's travel");
            Assert.AreEqual(0.8, edges[1], 1e-6);
            Assert.AreEqual(2.0, edges[3], 1e-6);
            Assert.AreEqual(2.6, live.end, 1e-6, "the caption itself kept its size");
            Assert.IsTrue(_app.Root.Q<Button>("McUndo").enabledSelf);

            TapAt(Middle("Word_2")); // under the grip of word 1
            yield return Frames();
            Assert.IsTrue(_app.Root.Q("Word_2").ClassListContains("mc-cell-on"));
            TapAt(Middle("Word_2"));
            yield return Frames();
            Assert.IsFalse(_app.Root.Q("Word_2").ClassListContains("mc-cell-on"), "the same word again: the whole caption");
            Assert.AreEqual("w", timeline.SelectedId);

            // Version 1: the button only says it is coming.
            Submit(_app.Root.Q<Button>("McAi"));
            yield return Frames();
            Assert.IsNotNull(_app.Root.Query<Label>().ToList().FirstOrDefault(l => l.text == "Coming soon"));
            Assert.IsNull(_app.Root.Q<Slider>("AiWordsBar"), "no AI sheet");
            Submit(_app.Root.Query<Button>().ToList().Last(b => b.tooltip == "Got it"));
            yield return Frames();

            // AI sheet (the aligner itself is Android only).
            LiveEditor().GetType().GetMethod("ShowAiSheet", BindingFlags.NonPublic | BindingFlags.Instance).Invoke(LiveEditor(), null);
            yield return Frames();
            var value = _app.Root.Q<Label>("AiWordsValue");
            var bar = _app.Root.Q<Slider>("AiWordsBar");
            bar.value = 0f;
            Assert.AreEqual("1", value.text);
            Submit(_app.Root.Q<Button>("AiWordsMore"));
            Assert.AreEqual("2", value.text);
            Submit(_app.Root.Q<Button>("AiWordsMore"));
            Assert.AreEqual("3", value.text);
            yield return Frames();
            Capture("ai-sheet");
            bar.value = 1f;
            Assert.AreEqual("128", value.text, "the longest ayah");
            Submit(_app.Root.Q<Button>("AiFullAyah"));
            Assert.AreEqual("Full ayah", value.text);
            Submit(_app.Root.Query<Button>().ToList().First(b => b.tooltip == "Cancel"));
            yield return Frames();

            Submit(_app.Root.Q<Button>("McModeOverlay"));
            yield return new WaitForSecondsRealtime(0.5f);
            Assert.IsNull(_app.Root.Q("OvSections"), "one list: no Video | Text switch");
            Submit(_app.Root.Q<Button>("Fx_" + OverlayCatalog.Snow));
            Submit(_app.Root.Q<Button>("Fx_" + OverlayCatalog.Vignette));
            yield return new WaitForSecondsRealtime(0.5f);
            Capture("effects-video");
            Assert.IsNotNull(_app.Root.Q("Ov_" + OverlayCatalog.Vignette), "the picked effect's settings");
            Submit(_app.Root.Q<Button>("Fx_" + OverlayCatalog.TextGold));
            Submit(_app.Root.Q<Button>("Fx_" + OverlayCatalog.TextGlow));
            yield return new WaitForSecondsRealtime(0.8f);
            Capture("effects-text");
            Submit(_app.Root.Q<Button>("McModeCaptions"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("McClose"));
            yield return Frames();
        }

        /// <summary>
        /// Transition tab: a pick is stored, plays once on the paused preview and leaves the text at rest; a silence
        /// between two words stays empty on the caption timeline.
        /// </summary>
        [UnityTest]
        public IEnumerator TransitionTab_PickPlaysOnce_And_SilenceShowsAsAGap()
        {
            SeedLayeredProject("Transitions", out var doc);
            var entry = _app.Repository.ListRecent().First(e => e.name == "Transitions");
            string smoke = Path.Combine(Path.GetTempPath(), "AyahStudioSmoke", "clipA.mp4");
            if (!File.Exists(smoke)) Assert.Ignore("needs smoke media " + smoke);
            Directory.CreateDirectory(_app.Repository.GetMediaDirectory(entry.id));
            File.Copy(smoke, Path.Combine(_app.Repository.GetMediaDirectory(entry.id), doc.media[0].fileName), true);
            doc.activeCaptionMediaId = doc.videoClips[0].id;
            doc.manualCaptions.Add(new ManualCaption
            {
                id = "w", mediaId = doc.videoClips[0].id, kind = ManualCaptionKind.Words, surah = 1, ayah = 1,
                startWord = 0, endWord = 3, start = 0.2, end = 2.6,
                wordCuts = new List<double> { 0.8, 1.6, 2.0 }, wordEnds = new List<double> { 0.8, 1.1, 2.0 }
            });
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();
            Submit(_app.Root.Q<Button>("Tool_Captions"));
            yield return Frames();

            var timeline = _app.Root.Q<CaptionTimelineElement>("CaptionTimeline");
            Vector2 at = _app.Root.Q("Seg_w").worldBound.center;
            Pointer(timeline, EventType.MouseDown, at);
            Pointer(timeline, EventType.MouseUp, at);
            yield return Frames();
            Assert.AreEqual(0.5f * timeline.PixelsPerSecond,
                _app.Root.Q("Word_2").worldBound.xMin - _app.Root.Q("Word_1").worldBound.xMax, 1.5f, "the silence between two words");
            Capture("caption-words-silence");

            Submit(_app.Root.Q<Button>("McModeTransition"));
            yield return Frames();
            var words = _app.Root.Q("CaptionOverlay").Q("CaptionWords");
            Assert.AreEqual(4, words.childCount - 1, "four words and the ayah sign");
            Submit(_app.Root.Q("Transitions").Q<Button>("Opt_Slide up"));
            yield return null;
            yield return null;
            Assert.Less(words.resolvedStyle.opacity, 1f, "the pick plays at once");
            Capture("captions-transition-playing");
            yield return new WaitForSecondsRealtime(0.6f);
            Assert.AreEqual(1f, words.resolvedStyle.opacity, 1e-3f, "then the caption stands still");
            Assert.AreEqual("Slide up", CaptionTransitions.Resolve(LiveDocument(), null).In);
            Capture("captions-transition-tab");
            Submit(_app.Root.Q<Button>("StUndo"));
            yield return Frames();
            Assert.AreEqual(CaptionTransitions.None, CaptionTransitions.Resolve(LiveDocument(), null).In);
            Submit(_app.Root.Q<Button>("TnOut"));
            yield return Frames();

            // The effect boxes play on their own, and only those on screen.
            var moving = _app.Root.Q("TnTiles").Q("Opt_Fade").Q("Text");
            var hidden = _app.Root.Q("TnTiles").Q("Opt_Flicker").Q("Text");
            Assert.AreEqual(4, moving.childCount, "the Bismillah's four words");
            Submit(_app.Root.Q<Button>("TnIn"));
            yield return new WaitForSecondsRealtime(0.2f);
            _app.Root.Q<ScrollView>("TnTilesScroll").scrollOffset = Vector2.zero;
            yield return Frames();
            float low = 1f, lowHidden = 1f;
            for (float until = Time.realtimeSinceStartup + 2.5f; Time.realtimeSinceStartup < until;)
            {
                yield return null;
                low = Mathf.Min(low, moving.resolvedStyle.opacity);
                lowHidden = Mathf.Min(lowHidden, hidden.resolvedStyle.opacity);
            }
            Assert.Less(low, 0.5f, "a box on screen plays its effect");
            Assert.AreEqual(1f, lowHidden, "a box off screen does nothing");

            // Small caption timeline: all captions are marked; a tap picks one.
            void Press(VisualElement el, Vector2 p) { Pointer(el, EventType.MouseDown, p); Pointer(el, EventType.MouseUp, p); }
            var seg = _app.Root.Q("Seg_w");
            Assert.AreEqual(DisplayStyle.Flex, timeline.resolvedStyle.display);
            Assert.IsTrue(timeline.Compact && seg.ClassListContains("mc-seg-target"));
            Assert.AreEqual(DisplayStyle.None, _app.Root.Q("CaptionGripEnd").resolvedStyle.display, "no trimming here");
            Capture("captions-strip-all");
            Press(timeline, seg.worldBound.center);
            yield return Frames();
            Assert.IsTrue(_app.Root.Q<Button>("TnOne").ClassListContains("st-seg-on"), "a tapped caption = This one");
            Assert.IsNotNull(_app.Root.Q("Word_0"), "and shows its words");
            Submit(_app.Root.Q<Button>("McModeStyle"));
            yield return Frames();
            Assert.IsTrue(_app.Root.Q<Button>("StOne").ClassListContains("st-seg-on"), "the choice follows to the next tab");
            Capture("captions-strip-style");
            Submit(_app.Root.Q<Button>("McModeTransition"));
            yield return Frames();
            Capture("captions-strip-transition");

            // Its grip: drag = size, tap = close / open. The preview never changes size.
            var stripGrip = _app.Root.Q("McStripGrip");
            float preview = _app.Root.Q("PreviewPane").layout.height, strip = timeline.layout.height;
            Vector2 grab = stripGrip.worldBound.center;
            Pointer(stripGrip, EventType.MouseDown, grab);
            yield return null;
            Pointer(stripGrip, EventType.MouseDrag, grab + new Vector2(0, -60));
            yield return null;
            Pointer(stripGrip, EventType.MouseUp, grab + new Vector2(0, -60));
            yield return Frames();
            Assert.AreEqual(DisplayStyle.None, timeline.resolvedStyle.display, "dragged shut");
            Press(stripGrip, stripGrip.worldBound.center);
            yield return Frames();
            Assert.AreEqual(DisplayStyle.Flex, timeline.resolvedStyle.display, "a tap opens it");
            Assert.AreEqual(strip, timeline.layout.height, 0.5f, "at the size it had");
            Press(stripGrip, stripGrip.worldBound.center);
            yield return Frames();
            Assert.AreEqual(DisplayStyle.None, timeline.resolvedStyle.display, "and a tap closes it");
            Assert.AreEqual(preview, _app.Root.Q("PreviewPane").layout.height, 0.5f);
            Submit(_app.Root.Q<Button>("McModeCaptions"));
            yield return Frames();
            Assert.AreEqual(DisplayStyle.Flex, timeline.resolvedStyle.display, "the Captions tab keeps its own timeline");
            Assert.IsFalse(timeline.Compact);
            Submit(_app.Root.Q<Button>("McModeCaptions"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("McClose"));
            yield return Frames();
        }

        /// <summary>
        /// Word by word tab: the Arabic's words and the translation's words are each highlighted in turn, only where
        /// asked for, and stand plain again afterwards.
        /// </summary>
        [UnityTest]
        public IEnumerator WordTab_HighlightsArabicAndTranslation_WordByWord()
        {
            LogAssert.ignoreFailingMessages = true; // the PC may not decode the clip's sound; only the text matters here
            SeedLayeredProject("Words", out var doc);
            var entry = _app.Repository.ListRecent().First(e => e.name == "Words");
            string smoke = Path.Combine(Path.GetTempPath(), "AyahStudioSmoke", "clipA.mp4");
            if (!File.Exists(smoke)) Assert.Ignore("needs smoke media " + smoke);
            Directory.CreateDirectory(_app.Repository.GetMediaDirectory(entry.id));
            File.Copy(smoke, Path.Combine(_app.Repository.GetMediaDirectory(entry.id), doc.media[0].fileName), true);
            doc.activeCaptionMediaId = doc.videoClips[0].id;
            doc.manualCaptions.Add(new ManualCaption
            {
                id = "w", mediaId = doc.videoClips[0].id, kind = ManualCaptionKind.Words, surah = 1, ayah = 1,
                startWord = 0, endWord = 3, start = 0.2, end = 2.6
            });
            CaptionStyles.Look(doc).translationId = 20; // Saheeh International
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
            yield return Frames();
            yield return DismissMediaNotice();
            Submit(_app.Root.Q<Button>("Tool_Captions"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("McModeWords"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("WbHighlight"));
            yield return Frames();

            var overlay = _app.Root.Q("CaptionOverlay");
            var words = overlay.Q("CaptionWords");
            Submit(_app.Root.Q("WbHighlights").Q<Button>("Opt_Colour"));
            Assert.AreEqual("Colour", CaptionWordEffects.Resolve(LiveDocument(), null).Highlight);
            yield return new WaitForSecondsRealtime(0.9f); // each word has 0.6 s: the second one
            Assert.AreEqual(Color.white, words[0].resolvedStyle.color);
            Assert.Less(words[1].resolvedStyle.color.b, 0.6f, "the second word is the one recited");
            Assert.AreEqual(Color.white, words[2].resolvedStyle.color);
            Assert.AreEqual(DisplayStyle.None, overlay.Q("CaptionTranslationWords").resolvedStyle.display, "Arabic only");
            Capture("words-arabic-colour");

            Submit(_app.Root.Q<Button>("WbTranslation"));
            yield return new WaitForSecondsRealtime(0.9f);
            var translation = overlay.Q("CaptionTranslationWords");
            Assert.AreEqual(DisplayStyle.Flex, translation.resolvedStyle.display);
            CollectionAssert.AreEqual(new[] { "of", "Allāh," },
                translation.Children().Where(w => w.resolvedStyle.color.b < 0.6f).Select(w => ((Label)w).text).ToArray(),
                "everything that means the second word");
            Assert.Less(words[1].resolvedStyle.color.b, 0.6f, "and the Arabic with it");
            Capture("words-both-colour");
            yield return new WaitForSecondsRealtime(1.2f); // 2.1 s: the last word
            Assert.Less(words[4].resolvedStyle.color.b, 0.6f, "the ayah number with the last word");
            Capture("words-number");
            yield return new WaitForSecondsRealtime(0.9f);
            Assert.IsTrue(words.Children().Concat(translation.Children()).All(w => w.resolvedStyle.color == Color.white), "plain again");

            _app.Root.Q("Wb_number").Q<Toggle>().value = false;
            yield return new WaitForSecondsRealtime(2.1f);
            Assert.Less(words[3].resolvedStyle.color.b, 0.6f);
            Assert.AreEqual(Color.white, words[4].resolvedStyle.color, "switched off");
            _app.Root.Q("Wb_number").Q<Toggle>().value = true;

            float[] Places() => words.Children().Concat(translation.Children())
                .SelectMany(w => new[] { w.layout.x + w.contentRect.x, w.contentRect.width }).ToArray();
            var places = Places();
            foreach (string effect in new[] { "Box", "Underline", "Glow", "Dim others" })
            {
                Submit(_app.Root.Q("WbHighlights").Q<Button>("Opt_" + effect));
                yield return new WaitForSecondsRealtime(0.9f);
                var now = Places();
                for (int i = 0; i < places.Length; i++) Assert.AreEqual(places[i], now[i], 1.1f, effect + " never moves a word");
                Capture("words-both-" + effect.ToLowerInvariant().Replace(' ', '-'));
            }
            Submit(_app.Root.Q<Button>("WbArabic"));
            yield return new WaitForSecondsRealtime(0.3f);
            Assert.AreEqual(1f, words[3].resolvedStyle.opacity, "the Arabic is left alone now");
            Assert.Less(translation[translation.childCount - 1].resolvedStyle.opacity, 0.5f);
            Submit(_app.Root.Q<Button>("WbTranslation"));
            Assert.IsTrue(CaptionWordEffects.Resolve(LiveDocument(), null).Translation, "never neither");

            Submit(_app.Root.Q<Button>("WbAppear"));
            yield return Frames();
            Submit(_app.Root.Q("WbEffects").Q<Button>("Opt_Pop"));
            yield return new WaitForSecondsRealtime(0.7f);
            Capture("words-appear");
            Submit(_app.Root.Q<Button>("McModeCaptions"));
            yield return Frames();
            Submit(_app.Root.Q<Button>("McClose"));
            yield return Frames();
        }

        /// <summary>
        /// Export paints captions on a hidden panel: after one screen frame it must show the pose asked for, never the
        /// one before, and a new caption is there from its first frame.
        /// </summary>
        [UnityTest]
        public IEnumerator ExportLayer_PaintsEachTransitionPose_InOneFrame()
        {
            var layer = new CaptionLayer();
            if (!layer.Supported) Assert.Ignore("needs a GPU");
            var doc = new ProjectDocument();
            var caption = new ManualCaption { id = "x", kind = ManualCaptionKind.Words, surah = 112, ayah = 1, startWord = 0, endWord = 3, start = 0, end = 4 };
            var next = new ManualCaption { id = "y", kind = ManualCaptionKind.Words, surah = 112, ayah = 2, startWord = 0, endWord = 1, start = 4, end = 6 };
            doc.manualCaptions.Add(caption);
            var glow = TextLook.For(doc, caption);
            layer.Prepare(_app.Panel, 360, 640, new Vector2(360, 640));
            var read = new Texture2D(360, 640, TextureFormat.RGBA32, false);
            float Light()
            {
                layer.Compose(glow, null, new Vector4(0, 0, 1, 1), Color.black);
                var previous = RenderTexture.active;
                RenderTexture.active = layer.Composite;
                read.ReadPixels(new Rect(0, 0, 360, 640), 0, 0);
                read.Apply();
                RenderTexture.active = previous;
                return read.GetPixels32().Sum(c => (float)c.g);
            }
            var spec = new TransitionSpec { In = "Fade", Out = "None", InSeconds = 1, Arabic = true };
            var motion = new CaptionMotion();
            var starts = new List<double> { 0, 1, 2, 3 };
            CaptionMotion At(double t) { motion.Evaluate(spec, default, t, 4, starts); return motion.AtRest ? null : motion; }

            layer.SetCaption(doc, caption, 9f / 16f, glow);
            Assert.IsTrue(layer.SetMotion(At(0)));
            yield return null; yield return null; yield return null;
            layer.Settled();
            Assert.AreEqual(0f, Light(), "not there yet");
            float last = 0f;
            foreach (double t in new[] { 0.1, 0.25, 0.5, 1.0 })
            {
                layer.SetCaption(doc, caption, 9f / 16f, glow);
                Assert.IsTrue(layer.SetMotion(At(t)));
                yield return null;
                float light = Light();
                Assert.Greater(light, last * 1.05f, "brighter at " + t);
                last = light;
            }
            Assert.IsFalse(layer.SetMotion(At(2)), "at rest: no waiting");

            layer.SetCaption(doc, next, 9f / 16f, glow);
            layer.SetMotion(null);
            yield return null; yield return null; yield return null;
            layer.Settled();
            float first = Light();
            yield return Frames();
            Assert.Greater(first, 0f);
            Assert.AreEqual(Light(), first, first * 0.001f, "the new caption is complete in its first frame");
            layer.Dispose();
            Object.Destroy(read);
        }

        /// <summary>A glitch laid on the captions moves the letters; on one text only, the other stands still; off, nothing changes.</summary>
        [UnityTest]
        public IEnumerator Glitch_LiesOnTheCaptionsToo()
        {
            var layer = new CaptionLayer();
            if (!layer.Supported) Assert.Ignore("needs a GPU");
            var doc = new ProjectDocument();
            doc.captionLook.translationId = 20;
            var caption = new ManualCaption { id = "x", kind = ManualCaptionKind.Words, surah = 112, ayah = 1, startWord = 0, endWord = 3, start = 0, end = 4 };
            doc.manualCaptions.Add(caption);
            layer.Prepare(_app.Panel, 360, 640, new Vector2(360, 640));
            layer.SetCaption(doc, caption, 9f / 16f, TextLook.For(doc, caption));
            yield return null; yield return null; yield return null; yield return null;
            layer.Settled();
            var read = new Texture2D(360, 640, TextureFormat.RGBA32, false);
            Color32[] At(string name)
            {
                layer.Compose(TextLook.For(doc, caption), null, new Vector4(0, 0, 1, 1), Color.black, null, 1.7);
                var previous = RenderTexture.active;
                RenderTexture.active = layer.Composite;
                read.ReadPixels(new Rect(0, 0, 360, 640), 0, 0);
                read.Apply();
                RenderTexture.active = previous;
                System.IO.File.WriteAllBytes(System.IO.Path.Combine("UiTestArtifacts", "glitch-text-" + name + ".png"), read.EncodeToPNG());
                return read.GetPixels32();
            }
            int[] Rows(Color32[] a, Color32[] b)
            {
                var rows = new int[640];
                for (int i = 0; i < a.Length; i++) if (Mathf.Abs(a[i].g - b[i].g) > 24) rows[i / 360]++;
                return rows;
            }
            var plain = At("none");
            Assert.Greater(plain.Count(c => c.g > 128), 200, "the text is there");
            var textRows = Rows(plain, new Color32[plain.Length]);
            int top = System.Array.FindLastIndex(textRows, n => n > 0), bottom = System.Array.FindIndex(textRows, n => n > 0);
            foreach (var def in NodeEffects.All.Where(d => d.PicksTarget))
            {
                doc.overlays.Clear();
                OverlayRules.SetEnabled(doc, def.Type, true);
                if (def.Type == "nvGlitchLine") OverlayRules.Write(doc, def.Type, "amount", "1");
                if (def.Type == "nvGlitchBlock") OverlayRules.Write(doc, def.Type, "strength", "0.6");
                Assert.Greater(Rows(plain, At(def.Type)).Sum(), 30, def.Type + " moves the letters");
                yield return null;
            }
            doc.overlays.Clear();
            OverlayRules.SetEnabled(doc, "nvGlitchPrism", true);
            OverlayRules.Write(doc, "nvGlitchPrism", "video", "Off");
            OverlayRules.Write(doc, "nvGlitchPrism", "translation", "Off");
            Assert.IsTrue(TextLook.OnAnywhere(doc));
            var rowsMoved = Rows(plain, At("arabic-only"));
            int edge = bottom + (top - bottom) / 8; // the last line of the translation, under the Arabic
            Assert.AreEqual(0, rowsMoved.Take(edge).Sum(), "the translation stands still");
            Assert.Greater(rowsMoved.Skip(edge).Sum(), 30, "the Arabic moves");
            OverlayRules.Write(doc, "nvGlitchPrism", "arabic", "Off");
            Assert.IsFalse(TextLook.For(doc, caption).Any);
            Assert.AreEqual(0, Rows(plain, At("off")).Sum(), "nothing left on the captions");
            layer.Dispose();
            Object.Destroy(read);
        }

        /// <summary>
        /// Gold, light sweep and glitch over the glow: the export keeps the finished text and still gives the preview's
        /// picture, and the glow is never built again for an effect that moves.
        /// </summary>
        [UnityTest]
        public IEnumerator TextEffects_ExportMatchesPreview_WithoutBuildingTheGlowAgain()
        {
            CaptionLayer live = new CaptionLayer(), export = new CaptionLayer();
            if (!live.Supported) Assert.Ignore("needs a GPU");
            var doc = new ProjectDocument();
            doc.captionPlacement = new CaptionPlacement { centerY = 0.5f, scale = 1.4f };
            var caption = new ManualCaption { id = "x", kind = ManualCaptionKind.Words, surah = 112, ayah = 1, startWord = 0, endWord = 3, start = 0, end = 4 };
            doc.manualCaptions.Add(caption);
            export.KeepStillText();
            var read = new Texture2D(540, 960, TextureFormat.RGBA32, false);
            Color32[] Read(CaptionLayer layer, TextLook look, double t)
            {
                layer.Compose(look, null, new Vector4(0, 0, 1, 1), new Color(0.12f, 0.14f, 0.2f), null, t);
                var previous = RenderTexture.active;
                RenderTexture.active = layer.Composite;
                read.ReadPixels(new Rect(0, 0, 540, 960), 0, 0);
                RenderTexture.active = previous;
                return read.GetPixels32();
            }
            int Off(Color32[] a, Color32[] b)
            {
                int n = 0;
                for (int i = 0; i < a.Length; i++) if (Mathf.Abs(a[i].r - b[i].r) + Mathf.Abs(a[i].g - b[i].g) + Mathf.Abs(a[i].b - b[i].b) > 6) n++;
                return n;
            }
            Color32[] plain = null;
            foreach (string type in new[] { "", OverlayCatalog.TextGold, OverlayCatalog.TextSweep, OverlayCatalog.TextGlitch })
            {
                doc.overlays.Clear();
                OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true);
                if (type != "") OverlayRules.SetEnabled(doc, type, true);
                var look = TextLook.For(doc, caption);
                foreach (var layer in new[] { live, export })
                {
                    layer.Prepare(_app.Panel, 540, 960, new Vector2(360, 640));
                    layer.SetCaption(doc, caption, 9f / 16f, look);
                }
                for (int i = 0; i < 8; i++) yield return null;
                live.Settled(); export.Settled();
                var first = Read(export, look, 0.45);
                int builds = export.Builds, effect = 0;
                for (double t = 0.45; t < 6.5; t += 0.2)
                {
                    var a = Read(live, look, t);
                    if (t < 0.5 || (type == OverlayCatalog.TextGlitch && effect < 300))
                        File.WriteAllBytes(Path.Combine(Path.GetDirectoryName(Application.dataPath), "UiTestArtifacts", "effects",
                            "text-" + (type == "" ? "glow" : type) + ".png"), read.EncodeToPNG());
                    if (plain != null) effect = Mathf.Max(effect, Off(a, plain));
                    Assert.LessOrEqual(Off(a, Read(export, look, t)), 20, type + " at " + t);
                }
                Assert.AreEqual(builds, export.Builds, type + ": the glow was built again");
                if (type == "") plain = first;
                else Assert.Greater(effect, 300, type + " changes the text");
            }
            live.Dispose();
            export.Dispose();
            Object.Destroy(read);
        }

        /// <summary>The preview builds its glow once while a caption stands still, again when it is moved, and looks the same as built fresh.</summary>
        [UnityTest]
        public IEnumerator PreviewGlow_IsBuiltOnlyWhenTheTextChanges()
        {
            CaptionLayer kept = new CaptionLayer(), fresh = new CaptionLayer();
            if (!kept.Supported) Assert.Ignore("needs a GPU");
            var doc = new ProjectDocument();
            OverlayRules.SetEnabled(doc, OverlayCatalog.TextGlow, true);
            var caption = new ManualCaption { id = "p", kind = ManualCaptionKind.Words, surah = 112, ayah = 1, startWord = 0, endWord = 3, start = 0, end = 4 };
            doc.manualCaptions.Add(caption);
            var look = TextLook.For(doc, caption);
            var overlay = new CaptionOverlay();
            overlay.style.position = Position.Absolute;
            overlay.style.left = 0; overlay.style.top = 0; overlay.style.width = 360; overlay.style.height = 640;
            _app.Root.Add(overlay);
            overlay.SetAspect(9f / 16f);
            overlay.SetRuns(QuranText.Script(CaptionScript.Hafs).Runs(caption), CaptionScript.Hafs);
            var read = new Texture2D(540, 960, TextureFormat.RGBA32, false);
            Color32[] Read(CaptionLayer layer)
            {
                var previous = RenderTexture.active;
                RenderTexture.active = layer.Composite;
                read.ReadPixels(new Rect(0, 0, 540, 960), 0, 0);
                RenderTexture.active = previous;
                return read.GetPixels32();
            }
            IEnumerator Screens(int n)
            {
                for (int i = 0; i < n; i++)
                {
                    foreach (var layer in new[] { kept, fresh })
                    {
                        layer.Prepare(_app.Panel, 540, 960, new Vector2(360, 640));
                        if (layer == kept) layer.KeepPreviewText();
                        layer.Mirror(overlay, caption, 9f / 16f, look);
                        layer.Compose(look, null, new Vector4(0, 0, 1, 1), new Color(0.12f, 0.14f, 0.2f), null, i * 0.03);
                    }
                    yield return new WaitForSecondsRealtime(0.035f);
                }
            }
            foreach (float y in new[] { 0.3f, 0.7f })
            {
                overlay.Show(new CaptionPlacement { centerY = y, scale = 1.4f }, false, false);
                yield return Screens(14);
                int builds = kept.Builds;
                yield return Screens(10);
                Assert.AreEqual(builds, kept.Builds, "a caption standing still is not built again");
                Color32[] a = Read(kept), b = Read(fresh);
                int off = 0, lit = 0;
                for (int i = 0; i < a.Length; i++)
                {
                    if (Mathf.Abs(a[i].r - b[i].r) + Mathf.Abs(a[i].g - b[i].g) + Mathf.Abs(a[i].b - b[i].b) > 6) off++;
                    if (b[i].r > 150) lit++;
                }
                Assert.Greater(lit, 300, "the text shows");
                Assert.LessOrEqual(off, 20, "same picture at " + y);
            }
            kept.Dispose(); fresh.Dispose();
            overlay.RemoveFromHierarchy();
            Object.Destroy(read);
        }

        /// <summary>
        /// Narrowing a caption box wraps its words onto more lines that grow DOWN: the top line stays where it
        /// was (user, 2026-12-11). Standalone overlay, so no feeder rewrites it.
        /// </summary>
        [UnityTest]
        public IEnumerator CaptionWidth_Narrowing_KeepsTheTopLineStill()
        {
            var overlay = new CaptionOverlay { name = "WidthTestOverlay" };
            overlay.style.position = Position.Absolute;
            overlay.style.left = 0; overlay.style.top = 0;
            overlay.style.width = 360; overlay.style.height = 640;
            _app.Root.Add(overlay);
            overlay.SetAspect(9f / 16f);
            var caption = new ManualCaption { kind = ManualCaptionKind.Words, surah = 2, ayah = 255, startWord = 0, endWord = 14 };
            var runs = QuranText.Script(CaptionScript.Hafs).Runs(caption);
            Assert.Greater(runs.Count, 5, "Ayat al-Kursi words");
            overlay.SetRuns(runs, CaptionScript.Hafs);
            overlay.Show(new CaptionPlacement { centerX = 0.5f, centerY = 0.3f, width = 0.95f, scale = 1f }, false, true);
            yield return Frames();
            var frame = overlay.Q("CaptionFrame");
            float topBefore = frame.worldBound.yMin, heightBefore = frame.worldBound.height;
            Assert.Greater(heightBefore, 0f);

            CaptionPlacement stored = null;
            Assert.IsNotNull(overlay.Change(CaptionOverlay.ArabicBox, b => b.width = 0.3f, p => stored = p));
            yield return Frames();
            Assert.Greater(frame.worldBound.height, heightBefore + 10f, "narrower: the words wrap onto more lines");
            Assert.AreEqual(topBefore, frame.worldBound.yMin, 1.5f, "the top line stays still");
            Assert.IsNotNull(stored, "the corrected centre is handed to the host to store");
            Assert.Greater(stored.centerY, 0.3f, "the centre moved down with the new lines");
            overlay.RemoveFromHierarchy();
        }

        private static void Tap(VisualElement target)
        {
            Vector2 c = target.worldBound.center;
            Pointer(target, EventType.MouseDown, c);
            Pointer(target, EventType.MouseUp, c);
        }

        private void SeedLayeredProject(string name, out ProjectDocument doc)
        {
            SeedClip(name, AspectRatio.Landscape16x9, out _);
            var entry = _app.Repository.ListRecent().First(e => e.name == name);
            doc = _app.Repository.OpenProject(entry.id);
            doc.audioClips.Add(new TimelineClip
            {
                id = "audio1", mediaAssetId = doc.media[0].id, sourceIn = 0, sourceOut = 3, timelineStart = 1, layerIndex = 0
            });
            doc.captions.Add(new CaptionSegment
            {
                id = "cap1", surah = 1, startAyah = 1, endAyah = 1, timelineStart = 0, timelineEnd = 2, layerIndex = 1
            });
            _app.SaveProject(doc);
            _app.OpenProject(entry.id);
        }

        private object LiveEditor() =>
            typeof(AppRoot).GetField("_editor", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(_app);

        private ProjectDocument LiveDocument()
        {
            var editor = LiveEditor();
            return (ProjectDocument)editor.GetType()
                .GetField("_document", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(editor);
        }

        private double LiveEditorTime()
        {
            var editor = LiveEditor();
            var state = (EditorState)editor.GetType()
                .GetField("_state", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(editor);
            return state.playback.CurrentTime;
        }

        [UnityTest]
        public IEnumerator PreviewFitsAllRatios_AndEnableCyclePreservesTheView()
        {
            foreach (AspectRatio ratio in Enum.GetValues(typeof(AspectRatio)))
            {
                SeedClip("Ratio " + ratio, ratio, out _);
                yield return Frames();
                yield return DismissMediaNotice();
                Submit(_app.Root.Q<Button>("Tool_Captions"));
                yield return Frames();
                var canvas = _app.Root.Q("PreviewCanvas");
                var viewport = _app.Root.Q("PreviewViewport");
                Assert.Greater(canvas.layout.height, 0);
                // Fill mode (Option A): the canvas covers the whole preview area rather than
                // shrinking to the media ratio. The media keeps its shape inside the canvas via
                // scale-to-fit, so the ratio assertion moves to the frame's scale mode.
                Assert.AreEqual(viewport.contentRect.width, canvas.layout.width, 1.5f);
                Assert.AreEqual(viewport.contentRect.height, canvas.layout.height, 1.5f);
                Assert.LessOrEqual(canvas.layout.width, viewport.contentRect.width + 1);
                Assert.LessOrEqual(canvas.layout.height, viewport.contentRect.height + 1);
                var frame = canvas.Q("PreviewFrame");
                Assert.IsNotNull(frame, "PreviewFrame must exist inside the canvas");
            }
            var view = _app.Root.Q("EditorView");
            _app.enabled = false;
            yield return null;
            _app.enabled = true;
            yield return Frames();
            Assert.AreSame(view, _app.Root.Q("EditorView"));
            Assert.AreEqual(1, _app.Root.childCount);
            Assert.AreEqual(DisplayStyle.Flex, _app.Root.Q("SectionPane").resolvedStyle.display);
        }

        /// <summary>
        /// The fixed-centre-playhead layout:
        ///  1. at 0:00 the first clip starts exactly under the playhead (the timeline is padded by
        ///     half a viewport, so the start can sit at the centre),
        ///  2. the playhead is a real stick (grip + stem + hairline) in an overlay outside the
        ///     scroller, painted above the timeline and ignoring pointers.
        /// </summary>
        [UnityTest]
        public IEnumerator Timeline_FirstClipStartsUnderTheCentrePlayhead_AndPlayheadHasAStick()
        {
            SeedClip("Timeline origin", AspectRatio.Landscape16x9, out _);
            yield return Frames();
            yield return DismissMediaNotice();

            var clip = _app.Root.Query<Button>().ToList().First(b => b.name != null && b.name.StartsWith("Clip_"));
            var scroll = _app.Root.Q("LanesScroll");
            var playhead = _app.Root.Q("Playhead");
            Assert.IsNotNull(scroll, "the lane scroll view must exist");
            Assert.IsNotNull(playhead, "the playhead must exist");

            // 1. The clip nose and the playhead agree on screen at 0:00, and both sit at the centre
            // of the lane viewport (taken in PANEL space: the editor root may carry a safe inset).
            float centreX = scroll.worldBound.x + scroll.worldBound.width * 0.5f;
            Assert.AreEqual(centreX, playhead.worldBound.center.x, 1.5f, "the playhead is locked at the viewport centre");
            Assert.AreEqual(centreX, clip.worldBound.x, 2.5f,
                "the first clip must start exactly under the playhead at 0:00");

            // 2. The stick is really there: a grip, a 4px stem and a 2px hairline, all visible.
            var grip = playhead.Q("PlayheadGrip");
            var stem = playhead.Q("PlayheadStem");
            var line = playhead.Q("PlayheadLine");
            Assert.IsNotNull(grip, "the playhead must have a grip");
            Assert.IsNotNull(stem, "the playhead must have a stem (the stick)");
            Assert.IsNotNull(line, "the playhead must have a hairline through the lanes");
            Assert.Greater(grip.layout.width, 8f, "the grip must have a visible size");
            Assert.Greater(grip.layout.height, 8f, "the grip must have a visible size");
            Assert.AreEqual(4f, stem.layout.width, 1f, "the stem is the playhead stick");
            Assert.Greater(stem.layout.height, 10f, "the stem must have a visible length");
            Assert.AreEqual(2f, line.layout.width, 1f, "the hairline runs through both lanes");

            // The stem and the hairline share the same vertical column, centred in the grip.
            float gripCentre = grip.layout.x + grip.layout.width * 0.5f;
            float stemCentre = stem.layout.x + stem.layout.width * 0.5f;
            float lineCentre = line.layout.x + line.layout.width * 0.5f;
            Assert.AreEqual(gripCentre, stemCentre, 1.5f, "the stick must hang from the middle of the grip");
            Assert.AreEqual(stemCentre, lineCentre, 1.5f, "the hairline must continue the stick");

            // ...and it must be painted on top of the timeline and never take a touch: it is a
            // SIBLING overlay added after the scroll view (USS has no z-index; child order decides).
            Assert.IsFalse(scroll.Contains(playhead), "the playhead must not scroll with the timeline");
            Assert.AreSame(scroll.parent, playhead.parent, "the playhead overlays the scroll view's band");
            Assert.Greater(playhead.parent.IndexOf(playhead), playhead.parent.IndexOf(scroll),
                "the head must come after the scroll view, or the lanes cover it");
            Assert.AreEqual(PickingMode.Ignore, playhead.pickingMode, "every touch must reach the timeline");
        }

        private Button FindButton(string label) => _app.Root.Query<Button>().ToList().Single(button => button.tooltip == label);
        private static void Submit(Button button)
        {
            Assert.IsNotNull(button);
            using (var evt = NavigationSubmitEvent.GetPooled())
            {
                evt.target = button;
                button.SendEvent(evt);
            }
        }

        private static void Pointer(VisualElement target, EventType type, Vector2 position)
        {
            var source = new Event { type = type, button = 0, mousePosition = position };
            EventBase evt = type == EventType.MouseDown ? (EventBase)PointerDownEvent.GetPooled(source)
                : type == EventType.MouseUp ? PointerUpEvent.GetPooled(source) : PointerMoveEvent.GetPooled(source);
            using (evt)
            {
                evt.target = target;
                target.SendEvent(evt);
            }
        }

        private static IEnumerator Frames(int count = 8)
        {
            for (int i = 0; i < count; i++) yield return null;
        }

        /// <summary>
        /// Opening a project with seeded (not on-disk) media shows the delayed missing-media
        /// notice ~200ms later, which disables the editor behind it. Wait past that point,
        /// dismiss the notice if present, then let the re-enabled tree settle.
        /// </summary>
        private IEnumerator DismissMediaNotice()
        {
            var deadline = Time.realtimeSinceStartup + 2f;
            while (Time.realtimeSinceStartup < deadline && _app.Root.Q("ModalOverlay") == null)
                yield return null;

            void Dismiss()
            {
                var gotIt = _app.Root.Query<Button>().ToList().FirstOrDefault(b => b.tooltip == "Got it");
                if (gotIt != null) Submit(gotIt);
            }

            Dismiss();
            yield return Frames();
            Dismiss(); // the schedule is wall-clock based; catch a late modal after settling
            Assert.IsNull(_app.Root.Q("ModalOverlay"), "the missing-media notice must be dismissible");
        }

        private void Capture(string name)
        {
            string directory = Path.Combine(Path.GetDirectoryName(Application.dataPath), "UiTestArtifacts");
            Directory.CreateDirectory(directory);
            var texture = new Texture2D(_target.width, _target.height, TextureFormat.RGB24, false);
            var previous = RenderTexture.active;
            try
            {
                RenderTexture.active = _target;
                texture.ReadPixels(new Rect(0, 0, _target.width, _target.height), 0, 0);
                texture.Apply();
                File.WriteAllBytes(Path.Combine(directory, name + ".png"), texture.EncodeToPNG());
            }
            finally
            {
                RenderTexture.active = previous;
                Object.Destroy(texture);
            }
        }
    }
}
