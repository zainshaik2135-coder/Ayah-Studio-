using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

namespace AyahStudio.Quran
{
    /// <summary>
    /// The mushaf page fonts of QPC V1/V2 (604 each, ~270 MB): not in the app. A page is downloaded when a caption
    /// first needs it and then stays on the phone. Page 1 ships with the app. Page fonts reuse the same code points,
    /// so a wrong file would show WRONG WORDS: a download counts only when its SHA-256 matches the bundled list, and
    /// a page that is not here is drawn from the Hafs text instead (<see cref="ScriptText"/>).
    /// In the Unity Editor the fonts are read from AssetSources/page-fonts, nothing is downloaded.
    /// </summary>
    public static class PageFonts
    {
        /// <summary>Where the folders qpc-v1 and qpc-v2 are hosted (https, ends with /). Empty = no downloads.</summary>
        public const string PublishedUrl = "";

        public const string ListResource = "fonts/page-fonts";
        private const int Parallel = 4, TimeoutSeconds = 20;
        private const double RetrySeconds = 15;

        private sealed class Entry { public int Size; public string Hash; }

        private static Dictionary<string, Entry> _list;
        private static readonly HashSet<string> Here = new HashSet<string>();
        private static readonly List<string> Queue = new List<string>();
        private static readonly HashSet<string> Running = new HashSet<string>();
        private static readonly HashSet<string> Failed = new HashSet<string>();
        private static string _root, _url;
        private static double _retryAt;
        private static bool _arrived;

        /// <summary>Grows when pages arrived: whatever shows captions draws them again.</summary>
        public static int Version { get; private set; }
        public static bool Busy => Queue.Count > 0 || Running.Count > 0;
        /// <summary>A wanted page could not be fetched (tried again by itself).</summary>
        public static bool AnyFailed => Failed.Count > 0;

        private static string Root => _root ??= Application.isEditor
            ? Path.GetFullPath(Path.Combine(Application.dataPath, "..", "AssetSources", "page-fonts"))
            : Path.Combine(Application.persistentDataPath, "AyahStudio", "page-fonts");
        private static string Url => _url ??= PublishedUrl;

        /// <summary>Tests: another folder and address (null, null = the real ones).</summary>
        public static void Use(string root, string url)
        {
            _root = root; _url = url; _retryAt = 0; _arrived = false;
            Here.Clear(); Queue.Clear(); Running.Clear(); Failed.Clear();
        }

        /// <summary>True when this page has its own font file (Hafs and IndoPak never do; page 1 is in the app).</summary>
        public static bool IsPaged(CaptionScript script, int page) =>
            page > 1 && (script == CaptionScript.QpcV1 || script == CaptionScript.QpcV2);

        private static string Key(CaptionScript script, int page) =>
            (script == CaptionScript.QpcV1 ? "qpc-v1/p" : "qpc-v2/p") + page.ToString(CultureInfo.InvariantCulture);

        public static string PathOf(CaptionScript script, int page) => PathOf(Key(script, page));
        private static string PathOf(string key) => Path.Combine(Root, key.Replace('/', Path.DirectorySeparatorChar) + ".ttf");

        /// <summary>True when the page can be drawn now.</summary>
        public static bool Ready(CaptionScript script, int page) => !IsPaged(script, page) || IsHere(Key(script, page));

        private static bool IsHere(string key)
        {
            if (Here.Contains(key)) return true;
            var file = new FileInfo(PathOf(key));
            if (!file.Exists || !List.TryGetValue(key, out var entry) || file.Length != entry.Size) return false;
            Here.Add(key);
            return true;
        }

        /// <summary>Asks for a page; it arrives later (<see cref="Version"/>). Asking again costs nothing.</summary>
        public static void Want(CaptionScript script, int page)
        {
            if (Ready(script, page)) return;
            string key = Key(script, page);
            if (Failed.Contains(key) || Running.Contains(key) || Queue.Contains(key)) return;
            Queue.Add(key);
        }

        /// <summary>Tries the failed pages again now.</summary>
        public static void Retry()
        {
            foreach (string key in Failed) if (!Queue.Contains(key)) Queue.Add(key);
            Failed.Clear();
        }

        /// <summary>Main thread, every frame.</summary>
        public static void Tick(double now)
        {
            if (Failed.Count > 0 && !Busy)
            {
                if (_retryAt <= 0) _retryAt = now + RetrySeconds;
                else if (now >= _retryAt) { _retryAt = 0; Retry(); }
            }
            while (Queue.Count > 0 && Running.Count < Parallel)
            {
                string key = Queue[0];
                Queue.RemoveAt(0);
                Fetch(key);
            }
            if (_arrived && !Busy) { _arrived = false; Version++; } // one redraw for the whole batch
        }

        private static void Fetch(string key)
        {
            if (string.IsNullOrEmpty(Url) || !List.ContainsKey(key)) { Fail(key, "no address or not in the list"); return; }
            Running.Add(key);
            string root = Root;
            var request = UnityWebRequest.Get(Url + key + ".ttf");
            request.timeout = TimeoutSeconds;
            request.SendWebRequest().completed += _ =>
            {
                try
                {
                    if (root != Root || !Running.Remove(key)) return; // the folder was changed meanwhile
                    if (request.result != UnityWebRequest.Result.Success)
                    {
                        Fail(key, request.error);
                        // No connection: the rest would only wait for the same time-out.
                        if (request.result == UnityWebRequest.Result.ConnectionError)
                        {
                            foreach (string other in Queue) Failed.Add(other);
                            Queue.Clear();
                        }
                        return;
                    }
                    if (!Store(key, request.downloadHandler.data)) { Fail(key, "file is not the expected one"); return; }
                    _arrived = true;
                }
                catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) { Fail(key, e.Message); }
                finally { request.Dispose(); }
            };
        }

        private static void Fail(string key, string why)
        {
            Failed.Add(key);
            Debug.LogWarning("[AyahDbg] page font " + key + " not downloaded: " + why);
        }

        /// <summary>Keeps the file only when it is exactly the listed one.</summary>
        private static bool Store(string key, byte[] data)
        {
            if (data == null || !List.TryGetValue(key, out var entry) || data.Length != entry.Size || Hash(data) != entry.Hash) return false;
            string path = PathOf(key), temp = path + ".part";
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.WriteAllBytes(temp, data);
            if (File.Exists(path)) File.Delete(path);
            File.Move(temp, path);
            Here.Add(key);
            return true;
        }

        private static string Hash(byte[] data)
        {
            using var sha = SHA256.Create();
            var text = new StringBuilder(64);
            foreach (byte b in sha.ComputeHash(data)) text.Append(b.ToString("x2"));
            return text.ToString();
        }

        private static Dictionary<string, Entry> List
        {
            get
            {
                if (_list != null) return _list;
                _list = new Dictionary<string, Entry>(1208);
                var asset = Resources.Load<TextAsset>(ListResource);
                if (asset == null) { Debug.LogError("[Quran] Page font list missing from build"); return _list; }
                foreach (string line in asset.text.Split('\n'))
                {
                    var parts = line.Trim().Split(' ');
                    if (parts.Length == 3) _list[parts[0]] = new Entry { Size = int.Parse(parts[1], CultureInfo.InvariantCulture), Hash = parts[2] };
                }
                return _list;
            }
        }
    }
}
