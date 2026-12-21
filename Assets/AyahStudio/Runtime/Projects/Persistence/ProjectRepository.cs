using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using AyahStudio.Core;
using UnityEngine;

namespace AyahStudio.Projects
{
    /// <summary>
    /// Owns local project storage: documents, media directories and the recent-project index.
    /// The root directory is injectable so it can be tested against a temp folder.
    /// Layout: {root}/index.json and {root}/projects/{id}/project.json (+ /media).
    /// </summary>
    public class ProjectRepository
    {
        private readonly string _root;
        private string IndexPath => Path.Combine(_root, "index.json");
        private string ProjectsDir => Path.Combine(_root, "projects");

        public ProjectRepository(string rootDirectory)
        {
            if (string.IsNullOrEmpty(rootDirectory))
                throw new ArgumentException("Root directory required", nameof(rootDirectory));
            _root = rootDirectory;
            Directory.CreateDirectory(ProjectsDir);
        }

        public string GetProjectDirectory(string id) => Path.Combine(ProjectsDir, id);
        public string GetMediaDirectory(string id) => Path.Combine(GetProjectDirectory(id), "media");
        private string GetDocumentPath(string id) => Path.Combine(GetProjectDirectory(id), "project.json");

        public ProjectIndex LoadIndex()
        {
            if (!File.Exists(IndexPath)) return new ProjectIndex();
            try
            {
                var index = JsonUtility.FromJson<ProjectIndex>(File.ReadAllText(IndexPath));
                if (index == null || index.projects == null) return new ProjectIndex();
                return index;
            }
            catch (Exception e)
            {
                Debug.LogWarning($"[Projects] Index unreadable, starting fresh: {e.Message}");
                return new ProjectIndex();
            }
        }

        private void SaveIndex(ProjectIndex index)
        {
            AtomicFileWriter.WriteAllText(IndexPath, JsonUtility.ToJson(index, true));
        }

        public IReadOnlyList<ProjectIndexEntry> ListRecent()
        {
            return LoadIndex().projects
                .Where(p => p != null && !string.IsNullOrEmpty(p.id))
                .OrderByDescending(p => p.updatedAtUnixMs)
                .ToList();
        }

        public ProjectDocument CreateProject(string name, AspectRatio ratio)
        {
            if (string.IsNullOrWhiteSpace(name))
                throw new ArgumentException("Project name required", nameof(name));

            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            var doc = new ProjectDocument
            {
                schemaVersion = ProjectDocument.CurrentSchemaVersion,
                metadata = new ProjectMetadata
                {
                    id = Guid.NewGuid().ToString("N"),
                    name = name.Trim(),
                    aspectRatio = ratio,
                    createdAtUnixMs = now,
                    updatedAtUnixMs = now
                }
            };

            Directory.CreateDirectory(GetMediaDirectory(doc.metadata.id));
            WriteDocument(doc);
            UpsertIndex(doc);
            return doc;
        }

        public ProjectDocument OpenProject(string id)
        {
            string path = GetDocumentPath(id);
            string json = ReadWithRecovery(path);
            if (json == null)
                throw new FileNotFoundException("Project document not found", path);

            ProjectDocument doc;
            try
            {
                doc = JsonUtility.FromJson<ProjectDocument>(json);
            }
            catch (Exception e)
            {
                throw new InvalidDataException($"Project document is corrupt: {path} ({e.Message})");
            }
            Validate(doc, path);
            Migrate(doc);
            EnsureCollections(doc);
            return doc;
        }

        public void SaveProject(ProjectDocument doc)
        {
            if (doc == null || doc.metadata == null || string.IsNullOrEmpty(doc.metadata.id))
                throw new ArgumentException("Cannot save an invalid document");
            doc.metadata.updatedAtUnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            WriteDocument(doc);
            UpsertIndex(doc);
        }

        public void DeleteProject(string id)
        {
            string dir = GetProjectDirectory(id);
            if (Directory.Exists(dir)) Directory.Delete(dir, true);

            var index = LoadIndex();
            index.projects.RemoveAll(p => p != null && p.id == id);
            SaveIndex(index);
        }

        public bool MediaExists(string projectId, MediaAsset asset) => MediaPath(projectId, asset) != null;

        /// <summary>
        /// The file to play/decode for <paramref name="asset"/>: its playback copy when that exists, else the
        /// original; null when neither is on disk.
        /// </summary>
        public string MediaPath(string projectId, MediaAsset asset)
        {
            if (asset == null || string.IsNullOrEmpty(asset.fileName)) return null;
            string dir = GetMediaDirectory(projectId);
            if (!string.IsNullOrEmpty(asset.playbackFileName))
            {
                string copy = Path.Combine(dir, asset.playbackFileName);
                if (File.Exists(copy)) return copy;
            }
            string original = Path.Combine(dir, asset.fileName);
            return File.Exists(original) ? original : null;
        }

        private void WriteDocument(ProjectDocument doc)
        {
            AtomicFileWriter.WriteAllText(GetDocumentPath(doc.metadata.id), JsonUtility.ToJson(doc, true));
        }

        private void UpsertIndex(ProjectDocument doc)
        {
            var index = LoadIndex();
            var entry = index.projects.FirstOrDefault(p => p != null && p.id == doc.metadata.id);
            if (entry == null)
            {
                entry = new ProjectIndexEntry { id = doc.metadata.id };
                index.projects.Add(entry);
            }
            entry.name = doc.metadata.name;
            entry.aspectRatio = doc.metadata.aspectRatio;
            entry.updatedAtUnixMs = doc.metadata.updatedAtUnixMs;
            SaveIndex(index);
        }

        private static string ReadWithRecovery(string path)
        {
            if (File.Exists(path)) return File.ReadAllText(path);
            string bak = path + ".bak";
            if (File.Exists(bak))
            {
                Debug.LogWarning($"[Projects] Recovering {path} from backup");
                return File.ReadAllText(bak);
            }
            return null;
        }

        private static void Validate(ProjectDocument doc, string path)
        {
            if (doc == null || doc.metadata == null || string.IsNullOrEmpty(doc.metadata.id))
                throw new InvalidDataException($"Project document is corrupt: {path}");
            if (doc.schemaVersion <= 0)
                throw new InvalidDataException($"Project document has invalid schema version: {path}");
        }

        private static void EnsureCollections(ProjectDocument doc)
        {
            doc.media ??= new List<MediaAsset>();
            doc.videoClips ??= new List<TimelineClip>();
            doc.audioClips ??= new List<TimelineClip>();
            doc.captions ??= new List<CaptionSegment>();
            doc.defaultCaptionStyle ??= new CaptionStyle();
            doc.manualCaptions ??= new List<ManualCaption>();
            doc.tapTakes ??= new List<TapTake>();
            doc.captionPlacement ??= new CaptionPlacement();
            doc.captionBackdrop ??= new CaptionBackdrop();
            doc.captionLook ??= new CaptionLook();
            doc.overlays ??= new List<OverlayEffect>();
            doc.captionLook.arabic ??= new StyleOverrides();
            doc.captionLook.translation ??= new StyleOverrides();
        }

        private static void Migrate(ProjectDocument doc)
        {
            if (doc.schemaVersion > ProjectDocument.CurrentSchemaVersion)
                throw new InvalidDataException(
                    $"Project schema {doc.schemaVersion} is newer than supported {ProjectDocument.CurrentSchemaVersion}");

            if (doc.schemaVersion < 2)
            {
                // v2 adds sub-layers. v1 drew one audio row above one caption row: keep that order.
                bool hasAudio = doc.audioClips != null && doc.audioClips.Count > 0;
                if (doc.audioClips != null)
                    foreach (var c in doc.audioClips) if (c != null) c.layerIndex = 0;
                if (doc.captions != null)
                    foreach (var c in doc.captions) if (c != null) c.layerIndex = hasAudio ? 1 : 0;
                doc.NormalizeLayers();
                doc.schemaVersion = 2;
            }
            if (doc.schemaVersion < 3)
            {
                // v3 adds manual captions, placement and backdrop (defaults apply).
                doc.schemaVersion = 3;
            }
            if (doc.schemaVersion < 4)
            {
                // v4 drops the Uthmani Hafs caption script: QPC V2 is the default.
                if (doc.captionScript <= 0) doc.captionScript = ProjectDocument.DefaultCaptionScript;
                doc.schemaVersion = 4;
            }
            doc.schemaVersion = ProjectDocument.CurrentSchemaVersion;
        }
    }
}
