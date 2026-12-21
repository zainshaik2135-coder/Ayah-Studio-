using System.Collections.Generic;
using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class TimelineLayoutTests
    {
        private static TimelineClip Clip(double duration, double start = 0)
        {
            return new TimelineClip { id = System.Guid.NewGuid().ToString("N"), sourceIn = 0, sourceOut = duration, timelineStart = start };
        }

        [Test]
        public void LayoutVideo_IsSequential()
        {
            var clips = new List<TimelineClip> { Clip(2), Clip(3), Clip(1.5) };
            TimelineLayout.LayoutVideo(clips);
            Assert.AreEqual(0, clips[0].timelineStart, 0.0001);
            Assert.AreEqual(2, clips[1].timelineStart, 0.0001);
            Assert.AreEqual(5, clips[2].timelineStart, 0.0001);
        }

        [Test]
        public void ProjectDuration_TakesMaxAcrossLanes()
        {
            var doc = new ProjectDocument();
            doc.videoClips.Add(Clip(4));
            doc.audioClips.Add(Clip(2, 10)); // audio ends at 12
            doc.captions.Add(new CaptionSegment { timelineStart = 0, timelineEnd = 6 });
            Assert.AreEqual(12, TimelineLayout.ProjectDuration(doc), 0.0001);
        }

        [Test]
        public void ClipDuration_NeverNegative()
        {
            var clip = new TimelineClip { sourceIn = 5, sourceOut = 2 };
            Assert.AreEqual(0, clip.Duration, 0.0001);
        }
    }
}
