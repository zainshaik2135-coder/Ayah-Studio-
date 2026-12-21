using System;
using System.Collections.Generic;
using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class PlaybackScheduleTests
    {
        private static TimelineClip Clip(string mediaId, double sourceIn, double sourceOut, double timelineStart)
        {
            return new TimelineClip
            {
                id = Guid.NewGuid().ToString("N"),
                mediaAssetId = mediaId,
                sourceIn = sourceIn,
                sourceOut = sourceOut,
                timelineStart = timelineStart
            };
        }

        private static ProjectDocument Doc(params MediaAsset[] media)
        {
            var doc = new ProjectDocument();
            foreach (var m in media) doc.media.Add(m);
            return doc;
        }

        private static MediaAsset Asset(string id, MediaKind kind = MediaKind.Video)
        {
            return new MediaAsset { id = id, fileName = id + ".dat", kind = kind };
        }

        [Test]
        public void ResolveVideo_MidClip_AppliesSourceOffset()
        {
            var doc = Doc(Asset("m1"));
            doc.videoClips.Add(Clip("m1", 5, 9, 0)); // 4s clip starting 5s into source
            var slot = PlaybackSchedule.ResolveVideo(doc, 1.5);
            Assert.IsTrue(slot.HasMedia);
            Assert.AreEqual(6.5, slot.SourceTime, 0.0001);
            Assert.AreEqual(MediaKind.Video, slot.Kind);
        }

        [Test]
        public void ResolveVideo_Boundary_HandsOffToLaterClip()
        {
            var doc = Doc(Asset("m1"), Asset("m2"));
            var first = Clip("m1", 0, 2, 0);
            var second = Clip("m2", 0, 3, 0);
            second.id = "second";
            doc.videoClips.Add(first);
            doc.videoClips.Add(second);

            var slot = PlaybackSchedule.ResolveVideo(doc, 2.0);
            Assert.IsTrue(slot.HasMedia);
            Assert.AreEqual("second", slot.ClipId);
            Assert.AreEqual("m2", slot.MediaAssetId);
        }

        [Test]
        public void ResolveVideo_PastEnd_ExactOrBeyond_ResolvesEmpty()
        {
            var doc = Doc(Asset("m1"));
            doc.videoClips.Add(Clip("m1", 0, 4, 0));
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(doc, 4.0).HasMedia);
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(doc, 9.0).HasMedia);
        }

        [Test]
        public void ResolveVideo_NegativeTimeNullOrMissingLists_ResolvesEmpty()
        {
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(null, 1).HasMedia);
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(Doc(), -0.5).HasMedia);
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(Doc(), 0).HasMedia);
        }

        [Test]
        public void ResolveVideo_ZeroDurationClip_IsNeverSelected()
        {
            var doc = Doc(Asset("m1"));
            doc.videoClips.Add(Clip("m1", 2, 2, 0));
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(doc, 0).HasMedia);
            Assert.IsFalse(PlaybackSchedule.ResolveVideo(doc, 2).HasMedia);
        }

        [Test]
        public void ResolveVideo_ImageAsset_KindPropagates()
        {
            var doc = Doc(Asset("img", MediaKind.Image));
            doc.videoClips.Add(Clip("img", 0, 3, 0));
            Assert.AreEqual(MediaKind.Image, PlaybackSchedule.ResolveVideo(doc, 1).Kind);
        }

        [Test]
        public void ResolveVideo_UnknownMedia_FallsBackToVideoKindButStaysSelectable()
        {
            var doc = Doc();
            doc.videoClips.Add(Clip("gone", 0, 2, 0));
            var slot = PlaybackSchedule.ResolveVideo(doc, 1);
            Assert.IsTrue(slot.HasMedia);
            Assert.AreEqual(MediaKind.Video, slot.Kind);
        }

        [Test]
        public void ResolveAudio_OverlappingClips_AllReturnWithOffsets()
        {
            var doc = Doc(Asset("a1", MediaKind.Audio), Asset("a2", MediaKind.Audio));
            doc.audioClips.Add(Clip("a1", 10, 20, 0));
            doc.audioClips.Add(Clip("a2", 0, 5, 4));
            var slots = PlaybackSchedule.ResolveAudio(doc, 5);
            Assert.AreEqual(2, slots.Count);
            Assert.AreEqual(15, slots[0].SourceTime, 0.0001);
            Assert.AreEqual(1, slots[1].SourceTime, 0.0001);
        }

        [Test]
        public void ResolveAudio_EndBoundary_Excluded()
        {
            var doc = Doc(Asset("a1", MediaKind.Audio));
            doc.audioClips.Add(Clip("a1", 0, 3, 1));
            Assert.AreEqual(0, PlaybackSchedule.ResolveAudio(doc, 0.5).Count);
            Assert.AreEqual(1, PlaybackSchedule.ResolveAudio(doc, 1).Count);
            Assert.AreEqual(1, PlaybackSchedule.ResolveAudio(doc, 2).Count);
            Assert.AreEqual(0, PlaybackSchedule.ResolveAudio(doc, 4).Count);
        }

        [Test]
        public void ResolveAudio_NullAndNegative_ReturnEmpty()
        {
            Assert.AreEqual(0, PlaybackSchedule.ResolveAudio(null, 1).Count);
            Assert.AreEqual(0, PlaybackSchedule.ResolveAudio(Doc(), -1).Count);
        }
    }
}
