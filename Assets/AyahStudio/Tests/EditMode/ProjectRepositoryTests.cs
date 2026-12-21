using System.IO;
using NUnit.Framework;
using AyahStudio.Core;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class ProjectRepositoryTests
    {
        private string _root;
        private ProjectRepository _repo;

        [SetUp]
        public void SetUp()
        {
            _root = Path.Combine(Path.GetTempPath(), "AyahStudioTests", System.Guid.NewGuid().ToString("N"));
            _repo = new ProjectRepository(_root);
        }

        [TearDown]
        public void TearDown()
        {
            if (Directory.Exists(_root)) Directory.Delete(_root, true);
        }

        [Test]
        public void OpenV1_MigratesToSubLayers_AudioAboveCaptions()
        {
            var doc = _repo.CreateProject("Old schema", AspectRatio.Square1x1);
            doc.schemaVersion = 1;
            doc.audioClips.Add(new TimelineClip { id = "a1", mediaAssetId = "m", sourceOut = 3, timelineStart = 0, layerIndex = 5 });
            doc.audioClips.Add(new TimelineClip { id = "a2", mediaAssetId = "m", sourceOut = 3, timelineStart = 4, layerIndex = 9 });
            doc.captions.Add(new CaptionSegment { id = "c1", surah = 1, startAyah = 1, endAyah = 1, timelineStart = 0, timelineEnd = 2 });
            _repo.SaveProject(doc);

            var opened = _repo.OpenProject(doc.metadata.id);
            Assert.AreEqual(ProjectDocument.CurrentSchemaVersion, opened.schemaVersion);
            Assert.AreEqual(0, opened.audioClips[0].layerIndex);
            Assert.AreEqual(0, opened.audioClips[1].layerIndex);
            Assert.AreEqual(1, opened.captions[0].layerIndex);
        }

        [Test]
        public void OpenV1_CaptionsOnly_StartOnFirstLayer()
        {
            var doc = _repo.CreateProject("Captions only", AspectRatio.Square1x1);
            doc.schemaVersion = 1;
            doc.captions.Add(new CaptionSegment { id = "c1", surah = 1, startAyah = 1, endAyah = 1, timelineStart = 0, timelineEnd = 2, layerIndex = 4 });
            _repo.SaveProject(doc);
            Assert.AreEqual(0, _repo.OpenProject(doc.metadata.id).captions[0].layerIndex);
        }

        [Test]
        public void OpenV3_HafsScript_MigratesToQpcV2()
        {
            var doc = _repo.CreateProject("Hafs captions", AspectRatio.Square1x1);
            doc.schemaVersion = 3;
            doc.captionScript = 0;
            _repo.SaveProject(doc);
            Assert.AreEqual(3, _repo.OpenProject(doc.metadata.id).captionScript);
        }

        [Test]
        public void NewProject_DefaultsToQpcV2()
        {
            Assert.AreEqual(3, _repo.CreateProject("New", AspectRatio.Square1x1).captionScript);
        }

        [Test]
        public void CreateThenOpen_RoundTrips()
        {
            var created = _repo.CreateProject("My Video", AspectRatio.Portrait9x16);
            var opened = _repo.OpenProject(created.metadata.id);
            Assert.AreEqual("My Video", opened.metadata.name);
            Assert.AreEqual(AspectRatio.Portrait9x16, opened.metadata.aspectRatio);
            Assert.AreEqual(created.metadata.id, opened.metadata.id);
        }

        [Test]
        public void Create_RejectsEmptyName()
        {
            Assert.Throws<System.ArgumentException>(() => _repo.CreateProject("  ", AspectRatio.Square1x1));
        }

        [Test]
        public void ListRecent_SortsByUpdatedDescending()
        {
            var a = _repo.CreateProject("A", AspectRatio.Square1x1);
            System.Threading.Thread.Sleep(5);
            var b = _repo.CreateProject("B", AspectRatio.Square1x1);
            var recent = _repo.ListRecent();
            Assert.AreEqual(2, recent.Count);
            Assert.AreEqual(b.metadata.id, recent[0].id);
        }

        [Test]
        public void Save_UpdatesIndexName()
        {
            var doc = _repo.CreateProject("Old", AspectRatio.Square1x1);
            doc.metadata.name = "New";
            _repo.SaveProject(doc);
            Assert.AreEqual("New", _repo.ListRecent()[0].name);
        }

        [Test]
        public void Delete_RemovesDirectoryAndIndex()
        {
            var doc = _repo.CreateProject("Gone", AspectRatio.Square1x1);
            _repo.DeleteProject(doc.metadata.id);
            Assert.IsFalse(Directory.Exists(_repo.GetProjectDirectory(doc.metadata.id)));
            Assert.AreEqual(0, _repo.ListRecent().Count);
        }

        [Test]
        public void Open_RecoversFromBackup()
        {
            var doc = _repo.CreateProject("Recover", AspectRatio.Square1x1);
            doc.metadata.name = "Updated";
            _repo.SaveProject(doc); // backup = "Recover", current = "Updated"
            _repo.SaveProject(doc); // backup = "Updated", current = "Updated"

            string path = Path.Combine(_repo.GetProjectDirectory(doc.metadata.id), "project.json");
            File.Delete(path);

            var opened = _repo.OpenProject(doc.metadata.id);
            Assert.AreEqual("Updated", opened.metadata.name);
        }

        [Test]
        public void Open_CorruptDocument_Throws()
        {
            var doc = _repo.CreateProject("Corrupt", AspectRatio.Square1x1);
            string path = Path.Combine(_repo.GetProjectDirectory(doc.metadata.id), "project.json");
            File.WriteAllText(path, "{ not valid json ");
            string bak = path + ".bak";
            if (File.Exists(bak)) File.Delete(bak);
            Assert.Throws<InvalidDataException>(() => _repo.OpenProject(doc.metadata.id));
        }

        [Test]
        public void MediaDirectory_IsCreated()
        {
            var doc = _repo.CreateProject("Media", AspectRatio.Square1x1);
            Assert.IsTrue(Directory.Exists(_repo.GetMediaDirectory(doc.metadata.id)));
        }
    }
}
