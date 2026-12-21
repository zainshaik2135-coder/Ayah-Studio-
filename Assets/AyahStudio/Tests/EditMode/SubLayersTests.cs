using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class SubLayersTests
    {
        private static TimelineClip Audio(string id, double start, double duration, int layer) =>
            new TimelineClip { id = id, mediaAssetId = "m", sourceIn = 0, sourceOut = duration, timelineStart = start, layerIndex = layer };

        private static CaptionSegment Caption(string id, double start, double end, int layer) =>
            new CaptionSegment { id = id, surah = 1, startAyah = 1, endAyah = 1, timelineStart = start, timelineEnd = end, layerIndex = layer };

        private static int LayerOf(ProjectDocument d, string id)
        {
            Assert.IsTrue(SubLayers.TryGet(d, id, out var item), id + " should exist");
            return item.Layer;
        }

        private static double StartOf(ProjectDocument d, string id)
        {
            SubLayers.TryGet(d, id, out var item);
            return item.Start;
        }

        [Test]
        public void Items_EnumeratesAudioAndCaptions_WithLayers()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 3, 0));
            d.captions.Add(Caption("c", 1, 2, 1));
            var items = SubLayers.Items(d);
            Assert.AreEqual(2, items.Count);
            Assert.AreEqual(2, SubLayers.LayerCount(d));
            Assert.AreEqual(ClipLane.Audio, items[0].Lane);
            Assert.AreEqual(ClipLane.Caption, items[1].Lane);
        }

        [Test]
        public void Move_FreeTime_NoSnapping_KeepsLayerAndTrim()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 3, 0));
            d.audioClips.Add(Audio("b", 10, 2, 0));
            var r = SubLayers.Move(d, "a", 6.37, 0);   // lands 0.63 s before b: no snap to b
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(6.37, StartOf(d, "a"), 1e-9);
            Assert.AreEqual(0, LayerOf(d, "a"));
            Assert.AreEqual(3, ClipEditing.Find(d, "a", out _).Duration, 1e-9);
        }

        [Test]
        public void Move_ClampsToZero()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 4, 3, 0));
            Assert.IsTrue(SubLayers.Move(d, "a", -5, 0).Ok);
            Assert.AreEqual(0, StartOf(d, "a"), 1e-9);
        }

        [Test]
        public void Move_OntoOverlap_InsertsNewLayerAndShiftsOthersDown()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 4, 0));
            d.captions.Add(Caption("c", 0, 2, 1));
            d.audioClips.Add(Audio("b", 10, 2, 2));
            // Drop b onto layer 0 where it overlaps a: b opens a new layer 0, a and c move down.
            var r = SubLayers.Move(d, "b", 1, 0);
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(0, LayerOf(d, "b"));
            Assert.AreEqual(1, LayerOf(d, "a"));
            Assert.AreEqual(2, LayerOf(d, "c"));
            Assert.AreEqual(3, SubLayers.LayerCount(d));   // b's old layer closed up
        }

        [Test]
        public void Move_AcrossLayers_WithoutOverlap_JoinsTargetLayer()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 2, 0));
            d.captions.Add(Caption("c", 5, 6, 1));
            Assert.IsTrue(SubLayers.Move(d, "c", 5, 0).Ok);
            Assert.AreEqual(0, LayerOf(d, "c"));
            Assert.AreEqual(1, SubLayers.LayerCount(d));
            Assert.AreEqual(1, d.captions[0].Duration, 1e-9);
        }

        [Test]
        public void Move_ToNewLayerAboveAndBelow()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 2, 0));
            d.audioClips.Add(Audio("b", 5, 2, 0));
            Assert.IsTrue(SubLayers.Move(d, "b", 5, -1).Ok);   // new layer above
            Assert.AreEqual(0, LayerOf(d, "b"));
            Assert.AreEqual(1, LayerOf(d, "a"));
            Assert.IsTrue(SubLayers.Move(d, "b", 5, 2).Ok);    // new layer below the last
            Assert.AreEqual(1, LayerOf(d, "b"));
            Assert.AreEqual(0, LayerOf(d, "a"));
        }

        [Test]
        public void Move_NoChange_Refuses_AndLeavesDocument()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 2, 2, 0));
            Assert.IsFalse(SubLayers.Move(d, "a", 2, 0).Ok);
            // A lone item onto a "new" row beside its own row is the same place.
            Assert.IsFalse(SubLayers.Move(d, "a", 2, -1).Ok);
            Assert.IsFalse(SubLayers.Move(d, "a", 2, 1).Ok);
            Assert.IsFalse(SubLayers.Move(d, "missing", 2, 0).Ok);
            Assert.AreEqual(2, StartOf(d, "a"), 1e-9);
        }

        [Test]
        public void Normalize_ClosesGaps_KeepsOrder()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 1, 3));
            d.captions.Add(Caption("c", 0, 1, 7));
            d.audioClips.Add(Audio("b", 0, 1, -2));
            d.NormalizeLayers();
            Assert.AreEqual(0, LayerOf(d, "b"));
            Assert.AreEqual(1, LayerOf(d, "a"));
            Assert.AreEqual(2, LayerOf(d, "c"));
        }

        [Test]
        public void FirstFreeLayer_PicksLowestFreeOrNew()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 4, 0));
            d.captions.Add(Caption("c", 0, 2, 1));
            Assert.AreEqual(0, SubLayers.FirstFreeLayer(d, 4, 6));   // touching a is fine
            Assert.AreEqual(1, SubLayers.FirstFreeLayer(d, 3, 5));
            Assert.AreEqual(2, SubLayers.FirstFreeLayer(d, 1, 3));
        }

        [Test]
        public void DeleteCaption_ClosesItsEmptyLayer()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 2, 1));
            d.captions.Add(Caption("c", 0, 2, 0));
            var r = ClipEditing.Delete(d, "c");
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(0, d.captions.Count);
            Assert.AreEqual(0, LayerOf(d, "a"));
        }

        [Test]
        public void SplitAndDuplicate_OnCaption_RefuseWithReason()
        {
            var d = new ProjectDocument();
            d.captions.Add(Caption("c", 0, 2, 0));
            var split = ClipEditing.Split(d, "c", 1);
            var dup = ClipEditing.Duplicate(d, "c");
            Assert.IsFalse(split.Ok);
            Assert.IsFalse(dup.Ok);
            StringAssert.Contains("captions", split.Reason);
            Assert.AreEqual(1, d.captions.Count);
        }

        [Test]
        public void DuplicateAudio_IntoOccupiedSpace_GoesToANewLayerBelow()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Audio("a", 0, 3, 0));
            d.audioClips.Add(Audio("b", 4, 3, 0));   // sits where a's copy would land (3..6)
            d.captions.Add(Caption("c", 0, 10, 1));
            var r = ClipEditing.Duplicate(d, "a");
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(1, LayerOf(d, r.SelectClipId));
            Assert.AreEqual(3, StartOf(d, r.SelectClipId), 1e-9);
            Assert.AreEqual(2, LayerOf(d, "c"));     // the caption row moved down for the new layer
        }

        [Test]
        public void SplitAudio_SecondPieceKeepsLayer()
        {
            var d = new ProjectDocument();
            d.captions.Add(Caption("c", 0, 1, 0));
            d.audioClips.Add(Audio("a", 0, 6, 1));
            var r = ClipEditing.Split(d, "a", 2);
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(1, LayerOf(d, r.SelectClipId));
        }
    }
}
