using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Video;

namespace AyahStudio.Media
{
    /// <summary>
    /// Real timeline visuals decoded from the project's own media: image/video thumbnails and audio
    /// peaks. Nothing is faked: a failed decode returns null / no peaks and the caller keeps its plain
    /// block. Work runs one job at a time on the host MonoBehaviour; results are cached per file.
    /// </summary>
    public static class TimelineThumbnails
    {
        public const int ThumbHeight = 96;
        public const int PeaksPerSecond = 100; // 10 ms buckets: caption edges are placed against them
        /// <summary>Longer audio is not decoded for a waveform (it would hold the whole clip in memory).</summary>
        public const double MaxWaveformSeconds = 900.0;
        /// <summary>A video's sound track is streamed by the Android decoder (no whole-clip buffer).</summary>
        public const double MaxVideoWaveformSeconds = 7200.0;

        public sealed class Peaks
        {
            public float[] Values;
            public double Seconds;
        }

        private static readonly Dictionary<string, Texture2D> _thumbs = new Dictionary<string, Texture2D>();
        private static readonly Dictionary<string, Peaks> _peaks = new Dictionary<string, Peaks>();
        private static readonly HashSet<string> _failed = new HashSet<string>();
        private static readonly Queue<IEnumerator> _jobs = new Queue<IEnumerator>();
        private static bool _running;

        public static bool TryGetThumb(string path, double at, out Texture2D tex) =>
            _thumbs.TryGetValue(ThumbKey(path, at), out tex) && tex != null;

        public static bool TryGetPeaks(string path, out Peaks peaks) => _peaks.TryGetValue(path, out peaks);

        private static string ThumbKey(string path, double at) => path + "|" + Math.Round(at, 1).ToString("0.0");

        /// <summary>Loads (or reuses) the thumbnail for an image or the frame of a video at <paramref name="at"/>.</summary>
        public static void RequestThumb(MonoBehaviour host, string path, bool isImage, double at, Action<Texture2D> done)
        {
            if (host == null || string.IsNullOrEmpty(path)) return;
            string key = ThumbKey(path, isImage ? 0 : at);
            if (_thumbs.TryGetValue(key, out var cached) && cached != null) { done?.Invoke(cached); return; }
            if (_failed.Contains(key)) return;
            Enqueue(host, isImage ? ImageJob(path, key, done) : VideoJob(path, at, key, done));
        }

        /// <summary>
        /// Peaks of a file's sound. Audio files decode through Unity; a video's audio track decodes on
        /// Android only (MediaExtractor/MediaCodec in <c>WaveformExtractor</c>); elsewhere video has none.
        /// </summary>
        public static void RequestPeaks(MonoBehaviour host, string path, double assetSeconds, Action<Peaks> done, bool video = false)
        {
            if (host == null || string.IsNullOrEmpty(path)) return;
            if (_peaks.TryGetValue(path, out var cached)) { done?.Invoke(cached); return; }
            string key = "peaks|" + path;
            if (_failed.Contains(key) || assetSeconds > (video ? MaxVideoWaveformSeconds : MaxWaveformSeconds)) return;
            if (video)
            {
#if UNITY_ANDROID && !UNITY_EDITOR
                Enqueue(host, AndroidPeaksJob(path, key, done));
#endif
                return;
            }
            Enqueue(host, PeaksJob(path, key, done));
        }

        private static void Enqueue(MonoBehaviour host, IEnumerator job)
        {
            _jobs.Enqueue(job);
            if (!_running) host.StartCoroutine(Run());
        }

        private static IEnumerator Run()
        {
            _running = true;
            while (_jobs.Count > 0)
            {
                var job = _jobs.Dequeue();
                bool more = true;
                while (more)
                {
                    try { more = job.MoveNext(); }
                    catch (Exception e) { Debug.LogWarning("[AyahThumb] job failed: " + e.Message); more = false; }
                    if (more) yield return job.Current;
                }
            }
            _running = false;
        }

        // ---- images ---------------------------------------------------------------------------

        private static IEnumerator ImageJob(string path, string key, Action<Texture2D> done)
        {
            Texture2D tex = null;
            try
            {
                var full = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                if (ImageConversion.LoadImage(full, File.ReadAllBytes(path), false))
                    tex = Downscale(full, ThumbHeight);
                UnityEngine.Object.Destroy(full);
            }
            catch (Exception e) { Debug.LogWarning("[AyahThumb] image: " + e.Message); }
            yield return null;
            Finish(key, tex, done);
        }

        private static Texture2D Downscale(Texture2D source, int height)
        {
            int h = Mathf.Min(height, source.height);
            int w = Mathf.Max(1, Mathf.RoundToInt(source.width * (h / (float)source.height)));
            var rt = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32);
            var previous = RenderTexture.active;
            Graphics.Blit(source, rt);
            RenderTexture.active = rt;
            var result = new Texture2D(w, h, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
            result.ReadPixels(new Rect(0, 0, w, h), 0, 0);
            result.Apply(false, true);
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(rt);
            return result;
        }

        private static void Finish(string key, Texture2D tex, Action<Texture2D> done)
        {
            if (tex == null) { _failed.Add(key); return; }
            _thumbs[key] = tex;
            done?.Invoke(tex);
        }

        // ---- video frames ---------------------------------------------------------------------

        private static IEnumerator VideoJob(string path, double at, string key, Action<Texture2D> done)
        {
#if UNITY_ANDROID && !UNITY_EDITOR
            Texture2D tex = AndroidFrame(path, at);
            yield return null;
            Finish(key, tex, done);
#else
            Texture2D tex = null;
            var go = new GameObject("AyahStudio ThumbGrab");
            go.hideFlags = HideFlags.HideAndDontSave;
            RenderTexture rt = null;
            try
            {
                var vp = go.AddComponent<VideoPlayer>();
                vp.playOnAwake = false;
                vp.audioOutputMode = VideoAudioOutputMode.None;
                vp.source = VideoSource.Url;
                vp.url = new Uri(path).AbsoluteUri;
                vp.renderMode = VideoRenderMode.RenderTexture;
                vp.skipOnDrop = false;
                vp.sendFrameReadyEvents = true;
                rt = new RenderTexture(ThumbHeight * 2, ThumbHeight, 0, RenderTextureFormat.ARGB32);
                vp.targetTexture = rt;
                bool frame = false, error = false;
                vp.errorReceived += (p, m) => error = true;
                vp.Prepare();
                float deadline = Time.realtimeSinceStartup + 6f;
                while (!vp.isPrepared && !error && Time.realtimeSinceStartup < deadline) yield return null;
                if (vp.isPrepared && !error)
                {
                    // Keep the source aspect: render at the real size, then scale down.
                    int w = (int)vp.width, h = (int)vp.height;
                    if (w > 1 && h > 1)
                    {
                        rt.Release();
                        rt.width = Mathf.Max(2, Mathf.RoundToInt(ThumbHeight * (w / (float)h)));
                        rt.height = ThumbHeight;
                        rt.Create();
                    }
                    double target = Math.Max(0.0, Math.Min(at, Math.Max(0.0, vp.length - 0.1)));
                    vp.time = target;
                    vp.frameReady += (p, n) => frame = true;
                    vp.Play();
                    deadline = Time.realtimeSinceStartup + 4f;
                    while (!frame && !error && Time.realtimeSinceStartup < deadline) yield return null;
                    yield return null;
                    vp.Pause();
                    if (frame)
                    {
                        var previous = RenderTexture.active;
                        RenderTexture.active = rt;
                        tex = new Texture2D(rt.width, rt.height, TextureFormat.RGBA32, false) { wrapMode = TextureWrapMode.Clamp };
                        tex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
                        tex.Apply(false, true);
                        RenderTexture.active = previous;
                    }
                }
            }
            finally
            {
                if (rt != null) { rt.Release(); UnityEngine.Object.Destroy(rt); }
                UnityEngine.Object.Destroy(go);
            }
            Finish(key, tex, done);
#endif
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        private static Texture2D AndroidFrame(string path, double at)
        {
            try
            {
                using (var retriever = new AndroidJavaObject("android.media.MediaMetadataRetriever"))
                {
                    try
                    {
                        retriever.Call("setDataSource", path);
                        using (var bitmap = retriever.Call<AndroidJavaObject>("getFrameAtTime",
                                   (long)(Math.Max(0.0, at) * 1000000.0), 2 /* OPTION_CLOSEST_SYNC */))
                        {
                            if (bitmap == null) return null;
                            int w = bitmap.Call<int>("getWidth"), h = bitmap.Call<int>("getHeight");
                            if (w < 2 || h < 2) return null;
                            int th = Math.Min(ThumbHeight, h);
                            int tw = Math.Max(1, (int)Math.Round(w * (th / (double)h)));
                            using (var bitmapClass = new AndroidJavaClass("android.graphics.Bitmap"))
                            using (var scaled = bitmapClass.CallStatic<AndroidJavaObject>("createScaledBitmap", bitmap, tw, th, true))
                            using (var stream = new AndroidJavaObject("java.io.ByteArrayOutputStream"))
                            using (var formatClass = new AndroidJavaClass("android.graphics.Bitmap$CompressFormat"))
                            using (var jpeg = formatClass.GetStatic<AndroidJavaObject>("JPEG"))
                            {
                                scaled.Call<bool>("compress", jpeg, 80, stream);
                                byte[] bytes = stream.Call<byte[]>("toByteArray");
                                var tex = new Texture2D(2, 2, TextureFormat.RGB24, false) { wrapMode = TextureWrapMode.Clamp };
                                return ImageConversion.LoadImage(tex, bytes, true) ? tex : null;
                            }
                        }
                    }
                    finally { retriever.Call("release"); }
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[AyahThumb] android frame: " + e.Message);
                return null;
            }
        }
#endif

        // ---- audio peaks ----------------------------------------------------------------------

        /// <summary>One line per decoded file so a device log shows the peaks are real (not noise).</summary>
        private static void LogStats(string kind, string path, Peaks peaks)
        {
            var sorted = (float[])peaks.Values.Clone();
            Array.Sort(sorted);
            Debug.Log($"[AyahThumb] peaks {kind} {Path.GetFileName(path)} n={sorted.Length} s={peaks.Seconds:0.0} " +
                      $"max={sorted[sorted.Length - 1]:0.000} p50={sorted[sorted.Length / 2]:0.000} p20={sorted[sorted.Length / 5]:0.000}");
        }

#if UNITY_ANDROID && !UNITY_EDITOR
        /// <summary>
        /// Java decodes on its own thread (<c>WaveformExtractor.start</c>, called here on the main thread so
        /// the app class loader finds the class); this coroutine only polls, so the UI never waits.
        /// </summary>
        private static IEnumerator AndroidPeaksJob(string path, string key, Action<Peaks> done)
        {
            AndroidJavaObject job = null;
            try
            {
                using (var cls = new AndroidJavaClass("com.ayahstudio.decoder.WaveformExtractor"))
                    job = cls.CallStatic<AndroidJavaObject>("start", path, PeaksPerSecond);
            }
            catch (Exception e) { Debug.LogWarning("[AyahThumb] video peaks start: " + e.Message); }
            if (job == null) { _failed.Add(key); yield break; }
            float[] values = null;
            using (job)
            {
                while (true)
                {
                    bool finished = false;
                    try { finished = job.Call<bool>("isDone"); }
                    catch (Exception e) { Debug.LogWarning("[AyahThumb] video peaks poll: " + e.Message); break; }
                    if (finished) break;
                    yield return null;
                }
                try { values = job.Call<float[]>("result"); }
                catch (Exception e) { Debug.LogWarning("[AyahThumb] video peaks result: " + e.Message); }
            }
            if (values == null || values.Length == 0)
            {
                Debug.LogWarning("[AyahThumb] video peaks: no audio decoded from " + Path.GetFileName(path));
                _failed.Add(key);
                yield break;
            }
            var result = new Peaks { Values = values, Seconds = values.Length / (double)PeaksPerSecond };
            LogStats("video", path, result);
            _peaks[path] = result;
            done?.Invoke(result);
        }
#endif

        private static IEnumerator PeaksJob(string path, string key, Action<Peaks> done)
        {
            string url;
            try { url = new Uri(path).AbsoluteUri; }
            catch (Exception) { _failed.Add(key); yield break; }

            AudioClip clip = null;
            using (var request = UnityWebRequestMultimedia.GetAudioClip(
                       url, MediaImportPlanner.AudioTypeFor(Path.GetFileName(path))))
            {
                request.SendWebRequest();
                float deadline = Time.realtimeSinceStartup + 20f;
                while (!request.isDone && Time.realtimeSinceStartup < deadline) yield return null;
                if (request.isDone && request.result == UnityWebRequest.Result.Success)
                    clip = DownloadHandlerAudioClip.GetContent(request);
            }
            if (clip == null || clip.length <= 0f || clip.samples <= 0) { _failed.Add(key); yield break; }

            int channels = Math.Max(1, clip.channels);
            int total = clip.samples;
            int buckets = Math.Max(1, (int)Math.Ceiling(clip.length * PeaksPerSecond));
            var values = new float[buckets];
            double samplesPerBucket = total / (double)buckets;
            const int Chunk = 44100;
            var buffer = new float[Chunk * channels];
            int pos = 0;
            while (pos < total)
            {
                int frames = Math.Min(Chunk, total - pos);
                if (frames * channels != buffer.Length) buffer = new float[frames * channels];
                if (!clip.GetData(buffer, pos)) break;
                for (int f = 0; f < frames; f++)
                {
                    float peak = 0f;
                    for (int c = 0; c < channels; c++) peak = Mathf.Max(peak, Mathf.Abs(buffer[f * channels + c]));
                    int b = Math.Min(buckets - 1, (int)((pos + f) / samplesPerBucket));
                    if (peak > values[b]) values[b] = peak;
                }
                pos += frames;
                yield return null; // one second of audio per frame keeps the UI smooth
            }
            var result = new Peaks { Values = values, Seconds = clip.length };
            LogStats("audio", path, result);
            UnityEngine.Object.Destroy(clip);
            _peaks[path] = result;
            done?.Invoke(result);
        }
    }
}
