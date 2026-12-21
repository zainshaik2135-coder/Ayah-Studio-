using System.Linq;
using NUnit.Framework;
using AyahStudio.Media;

namespace AyahStudio.Tests.EditMode
{
    public class PickerFilterTests
    {
        [Test]
        public void MimeTypes_MapsFlagsToWildcardGroups_InOrder()
        {
            Assert.AreEqual(new[] { "video/*" },
                new PickFilter { AllowVideo = true }.MimeTypes().ToArray());
            Assert.AreEqual(new[] { "audio/*" },
                new PickFilter { AllowAudio = true }.MimeTypes().ToArray());
            Assert.AreEqual(new[] { "image/*" },
                new PickFilter { AllowImage = true }.MimeTypes().ToArray());
            Assert.AreEqual(new[] { "video/*", "audio/*", "image/*" },
                new PickFilter { AllowVideo = true, AllowAudio = true, AllowImage = true }
                    .MimeTypes().ToArray());
            Assert.IsEmpty(new PickFilter().MimeTypes());
        }
    }
}
