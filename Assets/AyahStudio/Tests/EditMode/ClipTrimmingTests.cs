using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class ClipTrimmingTests
    {
        private static ProjectDocument Doc()
        {
            var d = new ProjectDocument();
            d.media.Add(new MediaAsset { id = "v", fileName = "v.mp4", kind = MediaKind.Video, durationSeconds = 20 });
            d.media.Add(new MediaAsset { id = "i", fileName = "i.png", kind = MediaKind.Image, durationSeconds = 3 });
            d.media.Add(new MediaAsset { id = "s", fileName = "s.mp3", kind = MediaKind.Audio, durationSeconds = 10 });
            d.videoClips.Add(new TimelineClip { id = "a", mediaAssetId = "v", sourceIn = 2, sourceOut = 10 }); // 0..8
            d.videoClips.Add(new TimelineClip { id = "b", mediaAssetId = "i", sourceIn = 0, sourceOut = 3 });  // 8..11
            d.videoClips.Add(new TimelineClip { id = "c", mediaAssetId = "v", sourceIn = 0, sourceOut = 4 });  // 11..15
            TimelineLayout.LayoutVideo(d.videoClips);
            return d;
        }

        private static TrimSession Begin(ProjectDocument d, string id, TrimEdge edge)
        {
            var s = ClipTrimming.Begin(d, id, edge, null, out var refusal);
            Assert.IsNotNull(s, refusal);
            return s;
        }

        [Test]
        public void VideoEndTrim_RipplesLaterClips_EarlierStay()
        {
            var d = Doc();
            var s = Begin(d, "b", TrimEdge.End);
            ClipTrimming.Apply(d, s, -1.0);
            Assert.AreEqual(0, d.videoClips[0].timelineStart, 1e-9);
            Assert.AreEqual(2, d.videoClips[1].Duration, 1e-9);
            Assert.AreEqual(10, d.videoClips[2].timelineStart, 1e-9); // snapped to the trimmed clip's new end
        }

        [Test]
        public void VideoStartTrim_MovesSourceIn_AndRipples()
        {
            var d = Doc();
            var s = Begin(d, "a", TrimEdge.Start);
            ClipTrimming.Apply(d, s, 3.0);
            Assert.AreEqual(5, d.videoClips[0].sourceIn, 1e-9);
            Assert.AreEqual(0, d.videoClips[0].timelineStart, 1e-9);
            Assert.AreEqual(5, d.videoClips[1].timelineStart, 1e-9);
        }

        [Test]
        public void VideoTrim_NeverLeavesSource_AndKeepsMinimum()
        {
            var d = Doc();
            var s = Begin(d, "a", TrimEdge.Start);
            ClipTrimming.Apply(d, s, -50);
            Assert.AreEqual(0, d.videoClips[0].sourceIn, 1e-9);
            ClipTrimming.Apply(d, s, 50);
            Assert.AreEqual(ClipEditing.MinClipSeconds, d.videoClips[0].Duration, 1e-9);

            var e = Begin(d, "c", TrimEdge.End);
            ClipTrimming.Apply(d, e, 100);
            Assert.AreEqual(20, d.videoClips[2].sourceOut, 1e-9); // the source file's length
        }

        [Test]
        public void ImageTrim_ChangesLengthOnly_EitherEdge()
        {
            var d = Doc();
            var s = Begin(d, "b", TrimEdge.End);
            ClipTrimming.Apply(d, s, 7);
            Assert.AreEqual(10, d.videoClips[1].Duration, 1e-9);
            var l = Begin(d, "b", TrimEdge.Start);
            ClipTrimming.Apply(d, l, -2);   // grows to the left: still starts at source 0
            Assert.AreEqual(12, d.videoClips[1].Duration, 1e-9);
            Assert.AreEqual(0, d.videoClips[1].sourceIn, 1e-9);
        }

        [Test]
        public void AudioTrim_NoRipple_StopsAtSameLayerNeighbour()
        {
            var d = Doc();
            d.audioClips.Add(new TimelineClip { id = "x", mediaAssetId = "s", sourceIn = 1, sourceOut = 4, timelineStart = 2 }); // 2..5
            d.audioClips.Add(new TimelineClip { id = "y", mediaAssetId = "s", sourceIn = 0, sourceOut = 2, timelineStart = 6 }); // 6..8
            var s = Begin(d, "x", TrimEdge.End);
            ClipTrimming.Apply(d, s, 5);
            var x = ClipEditing.Find(d, "x", out _);
            var y = ClipEditing.Find(d, "y", out _);
            Assert.AreEqual(6, x.TimelineEnd, 1e-9);   // stopped at y, no snap/ripple
            Assert.AreEqual(6, y.timelineStart, 1e-9); // y untouched

            var l = Begin(d, "x", TrimEdge.Start);
            ClipTrimming.Apply(d, l, -5);              // source starts at 1: only 1 s to reveal
            Assert.AreEqual(0, x.sourceIn, 1e-9);
            Assert.AreEqual(1, x.timelineStart, 1e-9);
            Assert.AreEqual(6, x.TimelineEnd, 1e-9);   // end stays put
        }

        [Test]
        public void AudioTrim_LeavesItemsOnOtherLayersAlone()
        {
            var d = Doc();
            d.audioClips.Add(new TimelineClip { id = "x", mediaAssetId = "s", sourceIn = 0, sourceOut = 2, timelineStart = 0, layerIndex = 0 });
            d.audioClips.Add(new TimelineClip { id = "y", mediaAssetId = "s", sourceIn = 0, sourceOut = 2, timelineStart = 3, layerIndex = 1 });
            var s = Begin(d, "x", TrimEdge.End);
            ClipTrimming.Apply(d, s, 5);
            Assert.AreEqual(7, ClipEditing.Find(d, "x", out _).TimelineEnd, 1e-9);
            Assert.AreEqual(3, ClipEditing.Find(d, "y", out _).timelineStart, 1e-9);
        }

        [Test]
        public void CaptionTrim_MinimumAndNeighbour()
        {
            var d = Doc();
            d.captions.Add(new CaptionSegment { id = "k", surah = 1, startAyah = 1, endAyah = 1, timelineStart = 1, timelineEnd = 3 });
            d.captions.Add(new CaptionSegment { id = "m", surah = 1, startAyah = 2, endAyah = 2, timelineStart = 4, timelineEnd = 5 });
            var s = Begin(d, "k", TrimEdge.End);
            ClipTrimming.Apply(d, s, 10);
            Assert.AreEqual(4, d.captions[0].timelineEnd, 1e-9);
            ClipTrimming.Apply(d, s, -10);
            Assert.AreEqual(1 + ClipEditing.MinClipSeconds, d.captions[0].timelineEnd, 1e-9);
            Assert.AreEqual(4, d.captions[1].timelineStart, 1e-9);
        }

        [Test]
        public void Commit_NoChangeIsRefused_AndRestores()
        {
            var d = Doc();
            var s = Begin(d, "a", TrimEdge.End);
            ClipTrimming.Apply(d, s, -2);
            var r = ClipTrimming.Commit(d, s, 0.0);
            Assert.IsFalse(r.Ok);
            Assert.AreEqual(10, d.videoClips[0].sourceOut, 1e-9);
            Assert.IsTrue(ClipTrimming.Commit(d, s, -2).Ok);
            Assert.AreEqual(8, d.videoClips[0].sourceOut, 1e-9);
        }

        [Test]
        public void Chrome_HidesIconBeforeText()
        {
            var wide = ClipChrome.Decide(100, 30, 19);
            Assert.IsTrue(wide.Icon); Assert.IsTrue(wide.Text);
            var mid = ClipChrome.Decide(40, 30, 19);
            Assert.IsFalse(mid.Icon); Assert.IsTrue(mid.Text);
            var narrow = ClipChrome.Decide(20, 30, 19);
            Assert.IsFalse(narrow.Icon); Assert.IsFalse(narrow.Text);
            var tile = ClipChrome.Decide(20, 0, 13);
            Assert.IsTrue(tile.Icon); Assert.IsFalse(tile.Text);
        }

        [Test]
        public void MissingMedia_RefusesWithReason()
        {
            var d = Doc();
            var s = ClipTrimming.Begin(d, "a", TrimEdge.End, _ => false, out var refusal);
            Assert.IsNull(s);
            StringAssert.Contains("missing", refusal);
        }
    }
}
