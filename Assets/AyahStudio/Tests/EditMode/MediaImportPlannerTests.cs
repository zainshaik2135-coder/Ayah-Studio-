using System;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class MediaImportPlannerTests
    {
        private static MediaAsset Asset(string id, MediaKind kind, double duration = 10)
        {
            return new MediaAsset
            {
                id = id,
                fileName = MediaImportPlanner.BuildStoredFileName(id, kind == MediaKind.Video ? "mp4" : kind == MediaKind.Audio ? "mp3" : "png"),
                kind = kind,
                durationSeconds = duration
            };
        }

        [Test]
        public void KindForExtension_ClassifiesKnownTypes_CaseInsensitive()
        {
            Assert.AreEqual(MediaKind.Video, MediaImportPlanner.KindForExtension("clip.MP4"));
            Assert.AreEqual(MediaKind.Audio, MediaImportPlanner.KindForExtension("recitation.mp3"));
            Assert.AreEqual(MediaKind.Image, MediaImportPlanner.KindForExtension("bg.jpeg"));
            Assert.IsNull(MediaImportPlanner.KindForExtension("notes.txt"));
            Assert.IsNull(MediaImportPlanner.KindForExtension("noextension"));
        }

        [Test]
        public void LaneAccepts_VideoLaneTakesVideoAndImage_AudioLaneOnlyAudio()
        {
            Assert.IsTrue(MediaImportPlanner.LaneAccepts(ClipLane.Video, MediaKind.Video));
            Assert.IsTrue(MediaImportPlanner.LaneAccepts(ClipLane.Video, MediaKind.Image));
            Assert.IsFalse(MediaImportPlanner.LaneAccepts(ClipLane.Video, MediaKind.Audio));
            Assert.IsTrue(MediaImportPlanner.LaneAccepts(ClipLane.Audio, MediaKind.Audio));
            Assert.IsFalse(MediaImportPlanner.LaneAccepts(ClipLane.Audio, MediaKind.Video));
        }

        [Test]
        public void AudioTypeFor_MapsRuntimeDecodableFormats_FallsBackToWav()
        {
            Assert.AreEqual(AudioType.MPEG, MediaImportPlanner.AudioTypeFor("recitation.mp3"));
            Assert.AreEqual(AudioType.WAV, MediaImportPlanner.AudioTypeFor("dua.WAV"));
            Assert.AreEqual(AudioType.OGGVORBIS, MediaImportPlanner.AudioTypeFor("nasheed.ogg"));
            Assert.AreEqual(AudioType.OGGVORBIS, MediaImportPlanner.AudioTypeFor("nasheed.oga"));
            Assert.AreEqual(AudioType.WAV, MediaImportPlanner.AudioTypeFor("unknowncodec.flac"));
        }

        [Test]
        public void SanitizeFileName_StripsDirectoriesAndTraversal()
        {
            Assert.AreEqual("evil.mp4", MediaImportPlanner.SanitizeFileName("../../secret/evil.mp4"));
            Assert.AreEqual("clip.mov", MediaImportPlanner.SanitizeFileName(@"C:\Users\me\Videos\clip.mov"));
            Assert.AreEqual("", MediaImportPlanner.SanitizeFileName(".."));
            Assert.AreEqual("", MediaImportPlanner.SanitizeFileName(""));
        }

        [Test]
        public void SafeCombine_KeepsResultInsideDirectory()
        {
            string root = Path.GetFullPath(Path.Combine(Path.GetTempPath(), "AyahStudioPlannerTests"));
            string full = MediaImportPlanner.SafeCombine(root, "media.mp4");
            StringAssert.StartsWith(root, full);

            Assert.Throws<ArgumentException>(() => MediaImportPlanner.SafeCombine(root, "../../escape.mp4"));
            Assert.Throws<ArgumentException>(() => MediaImportPlanner.SafeCombine(root, ".."));
            Assert.Throws<ArgumentException>(() => MediaImportPlanner.SafeCombine(root, ""));
        }

        [Test]
        public void BuildStoredFileName_IsIdKeyedAndExtensionSafe()
        {
            Assert.AreEqual("abc123.mp4", MediaImportPlanner.BuildStoredFileName("abc123", "mp4"));
            Assert.AreEqual("abc123", MediaImportPlanner.BuildStoredFileName("abc123", ""));
            Assert.Throws<ArgumentException>(() => MediaImportPlanner.BuildStoredFileName("", "mp4"));
        }

        [Test]
        public void AppendClip_Video_JoinsSequentialEnd()
        {
            var doc = new ProjectDocument();
            var first = MediaImportPlanner.AppendClip(doc, Asset("m1", MediaKind.Video, 4), ClipLane.Video);
            var second = MediaImportPlanner.AppendClip(doc, Asset("m2", MediaKind.Video, 3), ClipLane.Video);

            Assert.AreEqual(0, first.timelineStart, 0.0001);
            Assert.AreEqual(4, second.timelineStart, 0.0001);
            Assert.AreEqual(0, second.sourceIn, 0.0001);
            Assert.AreEqual(3, second.sourceOut, 0.0001);
        }

        [Test]
        public void AppendClip_Audio_StartsAfterExistingAudio()
        {
            var doc = new ProjectDocument();
            var first = MediaImportPlanner.AppendClip(doc, Asset("a1", MediaKind.Audio, 5), ClipLane.Audio);
            var second = MediaImportPlanner.AppendClip(doc, Asset("a2", MediaKind.Audio, 2), ClipLane.Audio);

            Assert.AreEqual(0, first.timelineStart, 0.0001);
            Assert.AreEqual(5, second.timelineStart, 0.0001);
        }

        [Test]
        public void AppendClip_Image_GetsProvisionalDefaultDuration()
        {
            var doc = new ProjectDocument();
            var clip = MediaImportPlanner.AppendClip(
                doc, Asset("i1", MediaKind.Image, duration: 0), ClipLane.Video);
            Assert.AreEqual(MediaImportPlanner.ImageDefaultSeconds, clip.Duration, 0.0001);
        }

        [Test]
        public void AppendClip_RejectsKindLaneMismatch()
        {
            var doc = new ProjectDocument();
            Assert.Throws<ArgumentException>(() =>
                MediaImportPlanner.AppendClip(doc, Asset("a1", MediaKind.Audio), ClipLane.Video));
        }
    }
}
