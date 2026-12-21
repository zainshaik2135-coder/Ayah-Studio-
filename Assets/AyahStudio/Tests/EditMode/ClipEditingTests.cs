using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class ClipEditingTests
    {
        private static TimelineClip Clip(string id, double sIn, double sOut, double start = 0) =>
            new TimelineClip { id = id, mediaAssetId = "m", sourceIn = sIn, sourceOut = sOut, timelineStart = start };

        private static ProjectDocument TwoVideo()
        {
            var d = new ProjectDocument();
            d.videoClips.Add(Clip("a", 2, 10));   // 8 s
            d.videoClips.Add(Clip("b", 0, 4));    // 4 s
            TimelineLayout.LayoutVideo(d.videoClips);
            return d;
        }

        private static ManualCaption Cap(string id, string media, double s, double e) =>
            new ManualCaption { id = id, mediaId = media, kind = ManualCaptionKind.Silence, start = s, end = e };

        [Test]
        public void Split_ManualCaptionsFollowTheirHalf_SpanningOneInBoth()
        {
            var d = TwoVideo();                                   // a: source 2..10 at 0..8
            d.manualCaptions.Add(Cap("early", "a", 2, 4));
            d.manualCaptions.Add(Cap("span", "a", 4, 7));
            d.manualCaptions.Add(Cap("late", "a", 7, 9));
            var r = ClipEditing.Split(d, "a", 4);                 // timeline 4 = source 6
            Assert.IsTrue(r.Ok);
            Assert.AreEqual("a", d.manualCaptions.Find(c => c.id == "early").mediaId);
            Assert.AreEqual(r.SelectClipId, d.manualCaptions.Find(c => c.id == "late").mediaId);
            Assert.AreEqual(2, d.manualCaptions.FindAll(c => c.start == 4 && c.end == 7).Count);
            Assert.AreEqual(1, d.manualCaptions.FindAll(c => c.start == 4 && c.mediaId == r.SelectClipId).Count);
        }

        [Test]
        public void Duplicate_CopiesManualCaptions_WithFreshIds()
        {
            var d = TwoVideo();
            d.manualCaptions.Add(Cap("c1", "a", 2, 4));
            var r = ClipEditing.Duplicate(d, "a");
            Assert.IsTrue(r.Ok);
            var copy = d.manualCaptions.Find(c => c.mediaId == r.SelectClipId);
            Assert.IsNotNull(copy);
            Assert.AreNotEqual("c1", copy.id);
            Assert.AreEqual(2, copy.start, 1e-9);
        }

        [Test]
        public void MoveAudio_SlidesWithoutChangingTrim()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Clip("x", 1, 4, 2));
            var r = ClipEditing.MoveAudio(d, "x", 7.5);
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(7.5, d.audioClips[0].timelineStart, 1e-9);
            Assert.AreEqual(1, d.audioClips[0].sourceIn);
            Assert.AreEqual(4, d.audioClips[0].sourceOut);
        }

        [Test]
        public void MoveAudio_ClampsToZero_PassesNeighbours_AndOverlapOpensANewLayer()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Clip("x", 0, 2, 1));   // 1..3
            d.audioClips.Add(Clip("y", 0, 2, 6));   // 6..8
            Assert.IsTrue(ClipEditing.MoveAudio(d, "x", -5).Ok);
            Assert.AreEqual(0, ClipEditing.Find(d, "x", out _).timelineStart, 1e-9);
            Assert.IsTrue(ClipEditing.MoveAudio(d, "x", 50).Ok);       // free: jumps past y, no clamp
            Assert.AreEqual(50, ClipEditing.Find(d, "x", out _).timelineStart, 1e-9);
            Assert.AreEqual(0, ClipEditing.Find(d, "x", out _).layerIndex);
            Assert.IsTrue(ClipEditing.MoveAudio(d, "x", 7).Ok);        // lands on y: own new layer
            var x = ClipEditing.Find(d, "x", out _);
            var y = ClipEditing.Find(d, "y", out _);
            Assert.AreEqual(7, x.timelineStart, 1e-9);
            Assert.AreNotEqual(x.layerIndex, y.layerIndex);
            Assert.AreEqual(6, y.timelineStart, 1e-9);
        }

        [Test]
        public void MoveAudio_Refuses_VideoClipAndNoOp()
        {
            var d = TwoVideo();
            d.audioClips.Add(Clip("x", 0, 2, 3));
            Assert.IsFalse(ClipEditing.MoveAudio(d, "a", 5).Ok);
            Assert.IsFalse(ClipEditing.MoveAudio(d, "x", 3).Ok);
        }

        [Test]
        public void ReorderVideo_MovesAndRepacks()
        {
            var d = TwoVideo();   // a(8s) b(4s)
            var r = ClipEditing.ReorderVideo(d, "b", 0);
            Assert.IsTrue(r.Ok);
            Assert.AreEqual("b", d.videoClips[0].id);
            Assert.AreEqual(0, d.videoClips[0].timelineStart, 1e-9);
            Assert.AreEqual(4, d.videoClips[1].timelineStart, 1e-9);
            Assert.AreEqual(12, TimelineLayout.ProjectDuration(d), 1e-9);
        }

        [Test]
        public void ReorderVideo_SameIndexRefused_AudioRefused()
        {
            var d = TwoVideo();
            d.audioClips.Add(Clip("x", 0, 2, 3));
            Assert.IsFalse(ClipEditing.ReorderVideo(d, "a", 0).Ok);
            Assert.IsFalse(ClipEditing.ReorderVideo(d, "x", 0).Ok);
        }

        [Test]
        public void VideoDropIndex_UsesMidpoints()
        {
            var d = TwoVideo();   // a 0..8 (mid 4), b 8..12 (mid 10)
            var b = d.videoClips[1];
            Assert.AreEqual(0, ClipEditing.VideoDropIndex(d, b, 3.0));
            Assert.AreEqual(1, ClipEditing.VideoDropIndex(d, b, 5.0));
        }

        [Test]
        public void Split_Video_KeepsDurationAndSourceRefs()
        {
            var d = TwoVideo();
            double before = TimelineLayout.ProjectDuration(d);
            var r = ClipEditing.Split(d, "a", 3);
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(3, d.videoClips.Count);
            Assert.AreEqual(5, d.videoClips[0].sourceOut, 1e-9);
            Assert.AreEqual(5, d.videoClips[1].sourceIn, 1e-9);
            Assert.AreEqual(10, d.videoClips[1].sourceOut, 1e-9);
            Assert.AreEqual("m", d.videoClips[1].mediaAssetId);
            Assert.AreEqual(3, d.videoClips[1].timelineStart, 1e-9);
            Assert.AreEqual(before, TimelineLayout.ProjectDuration(d), 1e-9);
            Assert.AreEqual(r.SelectClipId, d.videoClips[1].id);
        }

        [Test]
        public void Split_Audio_KeepsIndependentPosition()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Clip("x", 0, 6, 10));
            var r = ClipEditing.Split(d, "x", 12);
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(2, d.audioClips[0].Duration, 1e-9);
            Assert.AreEqual(12, d.audioClips[1].timelineStart, 1e-9);
            Assert.AreEqual(2, d.audioClips[1].sourceIn, 1e-9);
            Assert.AreEqual(16, d.audioClips[1].TimelineEnd, 1e-9);
        }

        [Test]
        public void Split_PlayheadOutsideClip_RefusesAndLeavesDocument()
        {
            var d = TwoVideo();
            var r = ClipEditing.Split(d, "a", 9);
            Assert.IsFalse(r.Ok);
            StringAssert.Contains("playhead", r.Reason);
            Assert.AreEqual(2, d.videoClips.Count);
            Assert.AreEqual(10, d.videoClips[0].sourceOut, 1e-9);
        }

        [Test]
        public void Split_TooCloseToEdge_Refuses()
        {
            var d = TwoVideo();
            Assert.IsFalse(ClipEditing.Split(d, "a", 0.05).Ok);
            Assert.IsFalse(ClipEditing.Split(d, "a", 7.95).Ok);
            Assert.IsTrue(ClipEditing.Split(d, "a", 0.5).Ok);
        }

        [Test]
        public void Split_MissingMedia_Refuses()
        {
            var d = TwoVideo();
            var r = ClipEditing.Split(d, "a", 3, _ => false);
            Assert.IsFalse(r.Ok);
            StringAssert.Contains("missing", r.Reason);
            Assert.AreEqual(2, d.videoClips.Count);
        }

        [Test]
        public void Split_NoSelection_Refuses()
        {
            Assert.IsFalse(ClipEditing.Split(TwoVideo(), null, 1).Ok);
            Assert.IsFalse(ClipEditing.Split(TwoVideo(), "nope", 1).Ok);
        }

        [Test]
        public void Duplicate_Video_GoesBesideOriginalAndRipples()
        {
            var d = TwoVideo();
            var r = ClipEditing.Duplicate(d, "a");
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(3, d.videoClips.Count);
            Assert.AreEqual("a", d.videoClips[0].id);
            Assert.AreEqual(r.SelectClipId, d.videoClips[1].id);
            Assert.AreEqual(8, d.videoClips[1].timelineStart, 1e-9);
            Assert.AreEqual("b", d.videoClips[2].id);
            Assert.AreEqual(16, d.videoClips[2].timelineStart, 1e-9);
        }

        [Test]
        public void Duplicate_Audio_StartsImmediatelyAfterOriginal()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Clip("x", 1, 4, 5));
            var r = ClipEditing.Duplicate(d, "x");
            Assert.IsTrue(r.Ok);
            Assert.AreEqual(8, d.audioClips[1].timelineStart, 1e-9);
            Assert.AreEqual(3, d.audioClips[1].Duration, 1e-9);
            Assert.AreNotEqual("x", d.audioClips[1].id);
        }

        [Test]
        public void Duplicate_MissingMedia_Refuses()
        {
            var d = TwoVideo();
            Assert.IsFalse(ClipEditing.Duplicate(d, "a", _ => false).Ok);
            Assert.AreEqual(2, d.videoClips.Count);
        }

        [Test]
        public void Delete_Video_RipplesLaterClipsAndClearsSelection()
        {
            var d = TwoVideo();
            var r = ClipEditing.Delete(d, "a");
            Assert.IsTrue(r.Ok);
            Assert.IsNull(r.SelectClipId);
            Assert.AreEqual(1, d.videoClips.Count);
            Assert.AreEqual(0, d.videoClips[0].timelineStart, 1e-9);
        }

        [Test]
        public void Delete_Audio_LeavesOthersInPlace()
        {
            var d = new ProjectDocument();
            d.audioClips.Add(Clip("x", 0, 2, 1));
            d.audioClips.Add(Clip("y", 0, 2, 6));
            Assert.IsTrue(ClipEditing.Delete(d, "x").Ok);
            Assert.AreEqual(1, d.audioClips.Count);
            Assert.AreEqual(6, d.audioClips[0].timelineStart, 1e-9);
        }
    }
}
