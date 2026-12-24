using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using Unity.Collections;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Media.Playback;
using AyahStudio.Media;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// Local MP4 export (Android). Same shape as Node Video's exporter: an OFFLINE frame loop, never the
    /// playback clock. Each output frame: the video frame at exactly that time (decoded forward, frame by
    /// frame), the captions through <see cref="CaptionLayer"/> (the same path the glowing preview uses), then
    /// RGB to YUV on the GPU, read back and handed to the hardware H.264 encoder. The sound is mixed and
    /// encoded first (all video sound + audio clips at 48 kHz). The finished MP4 goes to Movies/AyahStudio.
    /// </summary>
    public sealed partial class EditorView
    {
        private bool _exporting;
        private bool _exportCancel;
        private CaptionLayer _exportLayer;

        private static readonly int[] ExportEdges = { 720, 1080 };
        private static int _exportEdge = 1080;
        private static double _exportRate = 30;
        private static string _exportFor; // the project and video the choices were made for
        private static double _videoRate; // that video's own frame rate (0 = none)

        /// <summary>The export starts out like the project's video: its frame rate and its size.</summary>
        private void ExportDefaults()
        {
            MediaAsset video = null;
            foreach (var clip in _document.videoClips)
                if (_document.FindMedia(clip.mediaAssetId) is { kind: MediaKind.Video } asset) { video = asset; break; }
            string key = _document.metadata.id + ":" + video?.id;
            if (key == _exportFor) return;
            _exportFor = key;
            _videoRate = 0;
            _exportRate = 30;
            _exportEdge = 1080;
            string path = MediaFile(video);
            if (path == null) return;
            if (video.HasPixelSize && Math.Min(video.pixelWidth, video.pixelHeight) <= 720) _exportEdge = 720;
            using (var decoder = new AndroidJavaClass("com.ayahstudio.decoder.ExportVideoDecoder"))
                _videoRate = ExportFrameRate.For(decoder.CallStatic<double>("frameRate", path));
            if (_videoRate > 0) _exportRate = _videoRate;
        }

        private void ShowExportSheet()
        {
            if (_exporting) return;
            double duration = TimelineLayout.ProjectDuration(_document);
            if (duration <= 0.05)
            {
                UIKit.Notice(Root, "Nothing to export", "Add a video, image or audio clip first. No video was exported.");
                return;
            }
            if (Application.platform != RuntimePlatform.Android)
            {
                UIKit.Notice(Root, "Export runs on Android", "MP4 export uses the phone's video encoder. No video was exported.");
                return;
            }
            PausePlayback();
            ExportDefaults();
            var modal = new UIKit.Modal(Root, "Export video");
            var summary = UIKit.Text(string.Empty, "body muted modal-description", modal.Content);
            void Refresh(VisualElement rows)
            {
                _document.metadata.aspectRatio.VideoDimensions(_exportEdge, out int w, out int h);
                summary.text = $"{w} x {h}, {ExportFrameRate.Name(_exportRate)} fps, {TimeFormat.Clock(duration)}";
                foreach (var b in rows.Query<Button>().ToList())
                    b.EnableInClassList("st-seg-on", b.userData is int edge ? edge == _exportEdge : b.userData is double rate && rate == _exportRate);
            }
            var rows = UIKit.Element("ExportOptions", "st-body", modal.Content);
            UIKit.Text("Resolution", "st-label", rows);
            var edges = UIKit.Element("ExportEdge", "st-seg st-options", rows);
            foreach (int e in ExportEdges)
            {
                int pick = e;
                var b = new Button(() => { _exportEdge = pick; Refresh(rows); }) { text = e + "p", userData = e };
                b.AddToClassList("st-seg-btn");
                edges.Add(b);
            }
            UIKit.Text("Frame rate", "st-label", rows);
            var rates = UIKit.Element("ExportRate", "st-seg st-options", rows);
            foreach (double r in ExportFrameRate.Choices(_videoRate))
            {
                double pick = r;
                var b = new Button(() => { _exportRate = pick; Refresh(rows); }) { text = ExportFrameRate.Name(r) + " fps", userData = r };
                b.AddToClassList("st-seg-btn");
                rates.Add(b);
            }
            Refresh(rows);
            modal.Actions.Add(UIKit.Button("Cancel", modal.Close, "secondary"));
            modal.Actions.Add(UIKit.Button("Export", () => { modal.Close(); StartExport(_exportEdge, _exportRate); }, "primary"));
        }

        private void StartExport(int edge, double fps)
        {
            if (_exporting) return;
            _exporting = true;
            _exportCancel = false;
            PausePlayback();
            _app.StartCoroutine(ExportRoutine(edge, fps));
        }

        // ---------------------------------------------------------------- the frame loop
        private IEnumerator ExportRoutine(int edge, double fps)
        {
            // Locked: no close button, no back; the app underneath is disabled until the export ends.
            var modal = new UIKit.Modal(Root, "Exporting", locked: true);
            var status = UIKit.Text("Preparing", "body modal-description", modal.Content);
            var bar = UIKit.Element("ExportBar", "mc-progress-track", modal.Content);
            bar.style.height = 6;
            bar.style.marginTop = 12;
            var fill = UIKit.Element("Fill", "mc-progress-fill", bar);
            Button cancelButton = null;
            cancelButton = UIKit.Button("Cancel", () =>
            {
                _exportCancel = true;
                cancelButton.text = "Cancelling";
                cancelButton.SetEnabled(false);
            }, "secondary");
            modal.Actions.Add(cancelButton);
            // Closing the modal (also our own Close below) is NOT a cancel: only the Cancel button cancels.
            // A detach used to set the cancel flag, so every finished export said "Export cancelled".
            bool closed = false;
            modal.Content.RegisterCallback<DetachFromPanelEvent>(_ => closed = true);
            void Progress(string text, float f)
            {
                status.text = text;
                fill.style.width = Length.Percent(Mathf.Clamp01(f) * 100f);
            }

            string failure = null;
            yield return WaitForPageFonts(() => _exportCancel, why => failure = why);
            if (failure != null || _exportCancel)
            {
                _exporting = false;
                if (!closed) modal.Close();
                if (failure != null) UIKit.Notice(Root, "Export not started", failure);
                else UIKit.Notice(Root, "Export cancelled", "No video was saved.");
                yield break;
            }

            var job = new ExportJob(this, edge, fps);
            IEnumerator run = job.Run(Progress, () => _exportCancel);
            while (true)
            {
                bool more;
                try { more = run.MoveNext(); }
                catch (Exception e)
                {
                    failure = e.Message;
                    Debug.LogError("[AyahDbg] export failed: " + e);
                    break;
                }
                if (!more) break;
                yield return run.Current;
            }
            failure ??= job.Failure;
            bool saved = failure == null && job.SavedTo != null;
            bool cancelled = !saved && failure == null && _exportCancel;
            job.Dispose();
            _exporting = false;
            if (!closed) modal.Close();
            if (saved) UIKit.Notice(Root, "Video exported", job.SavedTo);
            else if (cancelled) UIKit.Notice(Root, "Export cancelled", "No video was saved.");
            else UIKit.Notice(Root, "Export failed", (failure ?? "The export stopped.") + " No video was saved.");
        }

        /// <summary>One export run: owns every native object, texture and buffer it makes.</summary>
        private sealed class ExportJob : IDisposable
        {
            private readonly EditorView _view;
            private readonly ProjectDocument _doc;
            private readonly double _fps;
            private int Rate => (int)Math.Round(_fps); // what the encoder is told
            private readonly int _w, _h;
            private readonly double _duration;
            private Material _mat;
            private RenderTexture _base, _out, _packY, _packUV;
            private NativeArray<byte> _y, _uv;
            private IntPtr _yBuf, _uvBuf;
            private AndroidJavaObject _encoder, _mix;
            private ExportSurface _surface;

            /// <summary>Cancel/failure: the EGL surface goes first (render thread), then the encoder and its file.</summary>
            private IEnumerator StopEncoder()
            {
                if (_surface != null)
                {
                    _surface.Detach();
                    for (int k = 0; k < 60 && !_surface.Idle; k++) yield return null;
                }
                _encoder?.Call("cancel");
                _mix?.Call("cancel");
            }
            private readonly Dictionary<string, Decoder> _decoders = new Dictionary<string, Decoder>();
            private readonly Dictionary<string, Texture2D> _images = new Dictionary<string, Texture2D>();
            private readonly OverlayProcessor _effects = new OverlayProcessor();
            private readonly ElementLayer _elements = new ElementLayer();
            private string _path;
            public string Failure { get; private set; }
            public string SavedTo { get; private set; }

            public ExportJob(EditorView view, int edge, double fps)
            {
                _view = view;
                _doc = view._document;
                _fps = fps;
                _doc.metadata.aspectRatio.VideoDimensions(edge, out _w, out _h);
                TimelineLayout.LayoutVideo(_doc.videoClips);
                _duration = TimelineLayout.ProjectDuration(_doc);
            }

            public IEnumerator Run(Action<string, float> progress, Func<bool> cancelled)
            {
                var shader = Resources.Load<Shader>("AyahExport");
                if (shader == null || !shader.isSupported) { Failure = "The export shader is not supported on this phone."; yield break; }
                _mat = new Material(shader);
                _view._exportLayer ??= new CaptionLayer();
                var layer = _view._exportLayer;
                if (!layer.Supported) { Failure = "The caption shader is not supported on this phone."; yield break; }

                // 1. Sound: every sounding clip, mixed and encoded before the first frame.
                _mix = new AndroidJavaObject("com.ayahstudio.decoder.ExportAudioMix");
                int segments = AddAudio();
                if (segments > 0)
                {
                    // Mixes on its own threads WHILE the frames render; the encoder's muxer waits for it.
                    _mix.Call("start", Us(_duration), Application.temporaryCachePath);
                }
                float mixStarted = Time.realtimeSinceStartup;
                bool mixLogged = segments == 0;
                bool MixFailed()
                {
                    if (segments == 0 || !_mix.Call<bool>("done")) return false;
                    if (!mixLogged)
                    {
                        mixLogged = true;
                        Debug.Log($"[AyahDbg] export sound mixed in {Time.realtimeSinceStartup - mixStarted:0.0} s ({segments} clips)");
                    }
                    string audioError = _mix.Call<string>("error");
                    if (string.IsNullOrEmpty(audioError)) return false;
                    Failure = "The sound could not be mixed (" + audioError + ").";
                    return true;
                }

                // 2. Encoder. Fast path: the encoder's input Surface, drawn into on the render thread (no
                // readback). Fallback: GPU NV12 pack + readback + byte buffers (the first export path).
                string folder = Path.Combine(Application.persistentDataPath, "Exports");
                Directory.CreateDirectory(folder);
                string name = FileName();
                _path = Path.Combine(folder, name);
                int bitRate = Mathf.Clamp((int)(_w * (long)_h * _fps * 0.2), 8000000, 24000000);
                _encoder = new AndroidJavaObject("com.ayahstudio.decoder.ExportEncoder");
                long token = _encoder.Call<long>("startSurface", _path, _w, _h, Rate, bitRate, _mix);
                if (token != 0)
                {
                    _surface = new ExportSurface(_w, _h);
                    if (_surface.BeginAttach(token))
                        while (_surface.AttachDone == null) yield return null;
                    if (_surface.AttachDone != true)
                    {
                        Debug.LogWarning("[AyahDbg] export surface path refused: " + _surface.Failure);
                        _surface.Dispose();
                        _surface = null;
                        _encoder.Call("cancel");
                        _encoder.Dispose();
                        _encoder = new AndroidJavaObject("com.ayahstudio.decoder.ExportEncoder");
                    }
                }
                bool fast = _surface != null;
                Debug.Log("[AyahDbg] export path=" + (fast ? "surface" : "readback") + " " + _w + "x" + _h + " " + ExportFrameRate.Name(_fps) + " fps");
                if (!fast && !_encoder.Call<bool>("start", _path, _w, _h, Rate, bitRate, _mix))
                {
                    Failure = "The phone's video encoder could not start (" + _encoder.Call<string>("error") + ").";
                    yield break;
                }
                _base = Rt(_w, _h); _out = Rt(_w, _h);
                IntPtr outTex = IntPtr.Zero;
                IntPtr encode = IntPtr.Zero;
                if (fast) outTex = _out.GetNativeTexturePtr(); // once: reading it waits for the render thread
                else
                {
                    _packY = Rt(_w / 4, _h); _packUV = Rt(_w / 4, _h / 2);
                    _y = new NativeArray<byte>(_w * _h, Allocator.Persistent);
                    _uv = new NativeArray<byte>(_w * _h / 2, Allocator.Persistent);
                    _yBuf = Direct(_y); _uvBuf = Direct(_uv);
                    encode = AndroidJNIHelper.GetMethodID(_encoder.GetRawClass(), "encode",
                        "(Ljava/nio/ByteBuffer;Ljava/nio/ByteBuffer;J)Z");
                }
                var canvas = _view._captionOverlay.Canvas;
                Vector2 logical = canvas.width > 1f ? canvas.size
                    : (Vector2)EditorSplitLayout.FitPreview(360f, 640f, Aspect);
                layer.Prepare(_view._app.Panel, _w, _h, logical);
                layer.KeepStillText();
                bool elements = ElementRules.Any(_doc) && _elements.Prepare(_view._app.Panel, _w, _h, logical, _view.MediaFile);
                string elementKey = null;
                _mat.SetVector("_Size", new Vector4(_w, _h, 0, 0));

                // 3. Frames.
                int frames = Math.Max(1, (int)Math.Ceiling(_duration * _fps - 1e-6));
                ResolveSources(frames);
                bool effects = _effects.Active(_doc), effectsMove = _effects.Moves(_doc);
                RenderTexture picture = null; // the frame with its video effects
                string shownKey = null;
                ManualCaption shown = null;
                TextLook look = null;
                string key = null;
                int drawn = 0, reused = 0, poses = 0, waits = 0;
                float started = Time.realtimeSinceStartup;
                // One progress model for the whole export: frames that reached the encoder (the render runs ahead
                // of it on the fast path), the sound mix, then the last frames, the file and the gallery.
                int Encoded(int rendered) => fast ? _encoder.Call<int>("encodedFrames") : rendered;
                float Sound() => segments == 0 || _mix.Call<bool>("done") ? 1f : Mathf.Clamp01(_mix.Call<float>("progress"));
                void Report(int rendered, string stage)
                {
                    int encoded = Encoded(rendered);
                    float sound = Sound();
                    float overall = 0.85f * Mathf.Clamp01(encoded / (float)frames) + 0.10f * sound; // 0..0.95
                    float spent = Time.realtimeSinceStartup - started;
                    string left = overall > 0.02f ? ", about " + TimeFormat.Clock(spent / overall - spent) + " left" : string.Empty;
                    string soundText = sound < 1f ? ", sound " + Mathf.RoundToInt(sound * 100f) + "%" : string.Empty;
                    progress($"{stage} {encoded} of {frames}{soundText}{left}", overall);
                }
                // Before EVERY wait in the frame loop, on its own clock: the loop's time slice starts again at each wait
                // for the encoder, so a report tied to the slice never came and the bar stood at 0 until the end.
                float reported = -1f;
                void Live(int rendered)
                {
                    float now = Time.realtimeSinceStartup;
                    if (now - reported < 0.1f) return;
                    reported = now;
                    Report(rendered, "Frame");
                }
                double baseMs = 0, composeMs = 0, encodeMs = 0;
                var watch = new System.Diagnostics.Stopwatch();
                // Several frames per screen frame (Node renders as fast as it can, never at the screen's pace):
                // the loop only gives the screen a turn every ~50 ms, when a new caption must be laid out, or
                // (fast path) when every frame slot is still on its way to the encoder.
                float slice = Time.realtimeSinceStartup;
                for (int i = 0; i < frames; i++)
                {
                    if (cancelled()) { yield return StopEncoder(); yield break; }
                    double t = i / _fps;
                    long pts = (long)Math.Round(t * 1000000.0);
                    watch.Restart();
                    bool sameBase = DrawBase(i) && !effectsMove;
                    if (!sameBase || picture == null) picture = effects ? _effects.Process(_base, _doc, t) : _base;
                    if (elements)
                    {
                        string ek = _elements.Set(_doc, t);
                        if (ek != elementKey)
                        {
                            // The hidden panel lays the elements out and paints them over the next frames.
                            elementKey = ek;
                            sameBase = false;
                            Live(i);
                            yield return null;
                            yield return null;
                            slice = Time.realtimeSinceStartup;
                        }
                    }
                    var under = elements ? _elements.Over(picture) : picture;
                    baseMs += watch.Elapsed.TotalMilliseconds;
                    var caption = _view.ActiveCaptionAt(t);
                    if (i == 0 || caption != shown) // nothing can be edited while the export runs
                    {
                        shown = caption;
                        look = TextLook.For(_doc, caption); // a caption may have its own effects ("This one")
                        key = layer.SetCaption(_doc, caption, Aspect, look);
                    }
                    bool moved = layer.SetMotion(_view.MotionAt(caption, t));
                    if (key != shownKey)
                    {
                        // The hidden panel lays the new caption out and paints it over the next frames.
                        shownKey = key;
                        Live(i);
                        yield return null;
                        yield return null;
                        yield return null;
                        layer.Settled();
                        slice = Time.realtimeSinceStartup;
                    }
                    else if (moved)
                    {
                        // A transition's next pose: transforms only, painted by the next screen frame.
                        poses++;
                        Live(i);
                        yield return null;
                        slice = Time.realtimeSinceStartup;
                    }
                    watch.Restart();
                    // Same picture, same text: the last frame is this frame.
                    if (i > 0 && sameBase && layer.Still && !(look.Moves && key != "none")) reused++;
                    else { layer.Compose(look, under, new Vector4(0f, 0f, 1f, 1f), Color.black, _out, t); drawn++; }
                    composeMs += watch.Elapsed.TotalMilliseconds;
                    watch.Restart();
                    if (fast)
                    {
                        while (!_surface.TryFrame(outTex, pts, false))
                        {
                            if (cancelled()) { yield return StopEncoder(); yield break; }
                            Live(i);
                            waits++;
                            yield return null; // every slot in flight: let the render thread catch up
                            slice = Time.realtimeSinceStartup;
                        }
                        string drainError = _encoder.Call<string>("error");
                        if (!string.IsNullOrEmpty(drainError))
                        {
                            Failure = "The video encoder stopped (" + drainError + ").";
                            yield return StopEncoder();
                            yield break;
                        }
                    }
                    else
                    {
                        Graphics.Blit(_out, _packY, _mat, 2);
                        Graphics.Blit(_out, _packUV, _mat, 3);
                        Read(_packY, ref _y); Read(_packUV, ref _uv);
                        bool ok = AndroidJNI.CallBooleanMethod(_encoder.GetRawObject(), encode, new[]
                        {
                            new jvalue { l = _yBuf }, new jvalue { l = _uvBuf }, new jvalue { j = pts }
                        });
                        if (!ok)
                        {
                            Failure = "The video encoder stopped (" + _encoder.Call<string>("error") + ").";
                            _encoder.Call("cancel");
                            yield break;
                        }
                    }
                    encodeMs += watch.Elapsed.TotalMilliseconds;
                    if (i % 30 == 0 && MixFailed()) { yield return StopEncoder(); yield break; }
                    if ((i + 1) % 300 == 0)
                        Debug.Log($"[AyahDbg] export timing @{i + 1}: base {baseMs / (i + 1):0.0} ms, compose {composeMs / (i + 1):0.0} ms, " +
                                  $"encode {encodeMs / (i + 1):0.0} ms per frame, drawn {drawn}, unchanged {reused}, {(i + 1) / Math.Max(0.01f, Time.realtimeSinceStartup - started):0.0} fps");
                    if (Time.realtimeSinceStartup - slice < 0.05f && i + 1 < frames) continue;
                    Live(i + 1);
                    yield return null;
                    slice = Time.realtimeSinceStartup;
                }

                // 4. Close the file and put it in the gallery (after the sound, if it is still mixing).
                while (segments > 0 && !_mix.Call<bool>("done"))
                {
                    if (cancelled()) { yield return StopEncoder(); yield break; }
                    Report(frames, "Finishing sound");
                    yield return null;
                }
                if (MixFailed()) { yield return StopEncoder(); yield break; }
                bool finished;
                if (fast)
                {
                    while (!_surface.Idle) { Report(frames, "Encoding last frames"); yield return null; } // every frame is in the encoder
                    _surface.Detach();
                    while (!_surface.Idle) { Report(frames, "Finishing video"); yield return null; } // EGL surface gone before the codec's Surface
                    Report(frames, "Finishing video");
                    finished = _encoder.Call<bool>("finishSurface");
                }
                else
                {
                    Report(frames, "Finishing video");
                    finished = _encoder.Call<bool>("finish");
                }
                int written = fast ? _encoder.Call<int>("encodedFrames") : frames;
                if (written != frames) Debug.LogWarning($"[AyahDbg] export: {written} of {frames} frames in the file");
                progress("Saving to gallery", 0.97f);
                yield return null;
                if (!finished)
                {
                    Failure = "The video file could not be finished (" + _encoder.Call<string>("error") + ").";
                    _encoder.Call("cancel");
                    yield break;
                }
                using (var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer"))
                using (var activity = player.GetStatic<AndroidJavaObject>("currentActivity"))
                using (var encoderClass = new AndroidJavaClass("com.ayahstudio.decoder.ExportEncoder"))
                {
                    string gallery = encoderClass.CallStatic<string>("saveToGallery", activity, _path, name);
                    if (!string.IsNullOrEmpty(gallery))
                    {
                        File.Delete(_path);
                        SavedTo = "Saved to " + Path.GetDirectoryName(gallery)?.Replace('\\', '/') + " in your gallery.";
                    }
                    else SavedTo = "Saved to " + _path + ". It could not be added to the gallery.";
                }
                float took = Time.realtimeSinceStartup - started;
                string report = $"{name}: {_w}x{_h} {ExportFrameRate.Name(_fps)} fps, {(fast ? "surface" : "readback")}, {_duration:0.0} s of video in {took:0.0} s " +
                    $"({frames / Math.Max(0.01f, took):0.0} fps), {written} of {frames} frames, drawn {drawn}, unchanged {reused}, text poses {poses}, glow builds {layer.Builds}, encoder waits {waits}, " +
                    $"per frame: base {baseMs / frames:0.0} ms, compose {composeMs / frames:0.0} ms, encode {encodeMs / frames:0.0} ms";
                Debug.Log("[AyahDbg] export done: " + SavedTo + " " + report);
                // The phone's log keeps only a few minutes: the last export's numbers stay readable here.
                try { File.WriteAllText(Path.Combine(Application.persistentDataPath, "last-export.txt"), report); }
                catch (Exception e) { Debug.LogWarning("[AyahDbg] export report not written: " + e.Message); }
            }

            private float Aspect => _doc.metadata.aspectRatio.WidthOverHeight();

            private string FileName()
            {
                string baseName = string.IsNullOrWhiteSpace(_doc.metadata.name) ? "AyahStudio" : _doc.metadata.name;
                foreach (char c in Path.GetInvalidFileNameChars()) baseName = baseName.Replace(c, '_');
                return baseName.Trim() + " " + DateTime.Now.ToString("yyyyMMdd-HHmmss") + ".mp4";
            }

            private static long Us(double seconds) => (long)Math.Round(seconds * 1000000.0);

            private int AddAudio()
            {
                int count = 0;
                void Add(TimelineClip clip, bool needsVideo)
                {
                    var asset = clip == null ? null : _doc.FindMedia(clip.mediaAssetId);
                    if (asset == null || asset.kind == MediaKind.Image || (needsVideo && asset.kind != MediaKind.Video)) return;
                    string path = _view.MediaFile(asset);
                    if (path == null || clip.Duration <= 0 || clip.Gain <= 0f) return; // muted: nothing to mix
                    _mix.Call("add", path, Us(clip.sourceIn), Us(clip.sourceOut), Us(clip.timelineStart), clip.Gain);
                    count++;
                }
                foreach (var clip in _doc.videoClips) Add(clip, true);
                foreach (var clip in _doc.audioClips) Add(clip, false);
                return count;
            }

            // ---- the picture under the captions ----
            /// <summary>What lies under the captions in one frame. A video that cannot be decoded shows the colour.</summary>
            private struct Source
            {
                public MediaKind Kind;
                public string Path; // null: only the colour
                public long TimeUs; // video
                public Color Colour;

                public bool Same(Source o) => Kind == o.Kind && Path == o.Path && Colour == o.Colour;
            }

            private Source[] _sources;
            private readonly Dictionary<string, string> _files = new Dictionary<string, string>();
            private Source _baseSource;
            private bool _baseVideo; // the base shows a decoded picture, not its fallback colour

            /// <summary>Every frame's picture, known before the first one: the decoders work ahead from this list.</summary>
            private void ResolveSources(int frames)
            {
                _sources = new Source[frames];
                for (int i = 0; i < frames; i++) _sources[i] = Resolve(i / _fps);
            }

            private string FileOf(string assetId)
            {
                if (string.IsNullOrEmpty(assetId)) return null;
                if (_files.TryGetValue(assetId, out string path)) return path;
                var asset = _doc.FindMedia(assetId);
                return _files[assetId] = asset != null ? _view.MediaFile(asset) : null;
            }

            private Source Resolve(double t)
            {
                var slot = PlaybackSchedule.ResolveVideo(_doc, t);
                string path = slot.HasMedia ? FileOf(slot.MediaAssetId) : null;
                if (path != null && (slot.Kind == MediaKind.Image || slot.Kind == MediaKind.Video))
                    return new Source { Kind = slot.Kind, Path = path, TimeUs = Us(slot.SourceTime), Colour = Color.black };
                if (slot.HasMedia || _doc.videoClips.Count > 0 || !_view.AudioCaptioning(out var captioned))
                    return new Source { Colour = Color.black };
                var b = _doc.captionBackdrop ?? new CaptionBackdrop();
                Color colour = new Color32(b.colour.r, b.colour.g, b.colour.b, 255);
                bool picture = b.kind == CaptionBackdropKind.Image, video = b.kind == CaptionBackdropKind.Video;
                path = picture || video ? FileOf(b.mediaAssetId) : null;
                if (path == null) return new Source { Colour = colour };
                if (picture) return new Source { Kind = MediaKind.Image, Path = path, Colour = Color.black };
                // The backdrop video loops, timed from the captioned media (as the preview plays it).
                var asset = _doc.FindMedia(b.mediaAssetId);
                var map = new CaptionClipMap(captioned);
                double local = Math.Max(0.0, map.ToMedia(t) - map.SourceIn);
                double length = asset.durationSeconds > 0.1 ? asset.durationSeconds : 1.0;
                return new Source { Kind = MediaKind.Video, Path = path, TimeUs = Us(local % length), Colour = colour };
            }

            /// <summary>Draws frame <paramref name="i"/>'s picture. True = it is the one already there.</summary>
            private bool DrawBase(int i)
            {
                var source = _sources[i];
                bool same = i > 0 && source.Same(_baseSource);
                _baseSource = source;
                if (source.Path != null && source.Kind == MediaKind.Video)
                {
                    int got = Video(source.Path, i, same && _baseVideo);
                    if (got >= 0) { _baseVideo = true; return got == 0; }
                    same &= !_baseVideo;
                }
                _baseVideo = false;
                if (same) return true;
                if (source.Path != null && source.Kind == MediaKind.Image) Picture(Image(source.Path), Color.black);
                else Fill(source.Colour);
                return false;
            }

            private void Fill(Color colour)
            {
                var previous = RenderTexture.active;
                RenderTexture.active = _base;
                GL.Clear(false, true, colour);
                RenderTexture.active = previous;
            }

            private void Picture(Texture2D picture, Color back)
            {
                if (picture == null) { Fill(back); return; }
                _mat.SetVector("_Rect", Fit(picture.width, picture.height));
                _mat.SetVector("_BackColor", back);
                Graphics.Blit(picture, _base, _mat, 1);
            }

            /// <summary>Whole picture inside the canvas, centred (never cropped or stretched, as in the preview).</summary>
            private Vector4 Fit(float pw, float ph)
            {
                if (pw <= 0f || ph <= 0f) return new Vector4(0, 0, 1, 1);
                float pictureAspect = pw / ph, canvasAspect = _w / (float)_h;
                float rw = 1f, rh = 1f;
                if (pictureAspect > canvasAspect) rh = canvasAspect / pictureAspect;
                else rw = pictureAspect / canvasAspect;
                return new Vector4((1f - rw) * 0.5f, (1f - rh) * 0.5f, rw, rh);
            }

            private Texture2D Image(string path)
            {
                if (_images.TryGetValue(path, out var cached)) return cached;
                Texture2D texture = null;
                try
                {
                    texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                    if (!texture.LoadImage(File.ReadAllBytes(path))) { UnityEngine.Object.Destroy(texture); texture = null; }
                }
                catch (Exception e) { Debug.LogWarning("[AyahDbg] export image failed: " + e.Message); }
                _images[path] = texture;
                return texture;
            }

            private sealed class Decoder
            {
                public AndroidJavaObject Java;
                public int W, H, Rotation;
                public Texture2D Y, UV;
                public bool Failed;
                public int Standard; // the file's own colour tag: 709, 601 or 0 (none)
                public bool FullRange;
            }

            /// <summary>1 = a new picture was drawn, 0 = the one already there (<paramref name="there"/>) stays, -1 = none.</summary>
            private int Video(string path, int frame, bool there)
            {
                if (!_decoders.TryGetValue(path, out var d))
                {
                    if (_decoders.Count >= 2) CloseDecoders(); // a cut to another file: one main + one backdrop at most
                    d = new Decoder { Java = new AndroidJavaObject("com.ayahstudio.decoder.ExportVideoDecoder") };
                    d.Failed = !d.Java.Call<bool>("open", path);
                    _decoders[path] = d;
                    if (d.Failed) Debug.LogWarning("[AyahDbg] export decoder failed: " + d.Java.Call<string>("error"));
                    else
                    {
                        // It decodes ahead on its own thread: every time this file shows from here to the end.
                        var times = new List<long>();
                        for (int i = frame; i < _sources.Length; i++)
                            if (_sources[i].Kind == MediaKind.Video && _sources[i].Path == path) times.Add(_sources[i].TimeUs);
                        d.Java.Call("start", times.ToArray(), (long)(500000.0 / _fps));
                        d.Rotation = d.Java.Call<int>("rotation");
                        d.Standard = d.Java.Call<int>("colourStandard");
                        d.FullRange = d.Java.Call<bool>("fullRange");
                    }
                }
                if (d.Failed) return -1;
                int got = d.Java.Call<int>("next");
                if (got < 0 || (got == 0 && d.Y == null)) return -1;
                if (got == 0 && there) return 0;
                if (got == 1) Upload(d);
                int w = d.W, h = d.H;
                bool turned = d.Rotation == 90 || d.Rotation == 270;
                _mat.SetTexture("_YTex", d.Y); _mat.SetTexture("_UVTex", d.UV);
                _mat.SetFloat("_Rot", d.Rotation);
                // As the phone's own player (the preview) does: the file's tag, else by size.
                _mat.SetFloat("_Bt709", d.Standard == 709 || (d.Standard == 0 && Math.Min(w, h) >= 720) ? 1f : 0f);
                _mat.SetFloat("_FullRange", d.FullRange ? 1f : 0f);
                _mat.SetVector("_Rect", turned ? Fit(h, w) : Fit(w, h));
                Graphics.Blit(Texture2D.blackTexture, _base, _mat, 0);
                return 1;
            }

            /// <summary>The decoder's own buffer straight into the two textures.</summary>
            private static void Upload(Decoder d)
            {
                int w = d.Java.Call<int>("currentWidth"), h = d.Java.Call<int>("currentHeight");
                if (w != d.W || h != d.H || d.Y == null)
                {
                    Free(d);
                    d.W = w; d.H = h;
                    d.Y = Plane(w, h, TextureFormat.R8); d.UV = Plane(w / 2, h / 2, TextureFormat.RG16);
                }
                var current = AndroidJNIHelper.GetMethodID(d.Java.GetRawClass(), "current", "()Ljava/nio/ByteBuffer;");
                IntPtr buffer = AndroidJNI.CallObjectMethod(d.Java.GetRawObject(), current, Array.Empty<jvalue>());
                var data = AndroidJNI.GetDirectByteBuffer(buffer);
                d.Y.SetPixelData(data, 0, 0); d.Y.Apply(false, false);
                d.UV.SetPixelData(data, 0, w * h); d.UV.Apply(false, false);
                AndroidJNI.DeleteLocalRef(buffer);
            }

            private static Texture2D Plane(int w, int h, TextureFormat format) =>
                new Texture2D(w, h, format, false, true) { filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };

            private static void Free(Decoder d)
            {
                if (d.Y != null) { UnityEngine.Object.Destroy(d.Y); UnityEngine.Object.Destroy(d.UV); }
                d.Y = d.UV = null;
            }

            private void CloseDecoders()
            {
                foreach (var d in _decoders.Values)
                {
                    try { d.Java.Call("close"); } catch (Exception) { }
                    d.Java.Dispose();
                    Free(d);
                }
                _decoders.Clear();
            }

            // ---- GPU / JNI helpers ----
            private static RenderTexture Rt(int w, int h)
            {
                var rt = new RenderTexture(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.Default)
                    { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp };
                rt.Create();
                return rt;
            }

            private Texture2D _readTex;

            /// <summary>The packed plane's bytes, rows top first (the pack pass wrote them in that order).</summary>
            private void Read(RenderTexture rt, ref NativeArray<byte> into)
            {
                if (SystemInfo.supportsAsyncGPUReadback)
                {
                    var request = AsyncGPUReadback.RequestIntoNativeArray(ref into, rt, 0, TextureFormat.RGBA32);
                    request.WaitForCompletion();
                    if (!request.hasError) return;
                }
                if (_readTex == null || _readTex.width != rt.width || _readTex.height != rt.height)
                {
                    if (_readTex != null) UnityEngine.Object.Destroy(_readTex);
                    _readTex = new Texture2D(rt.width, rt.height, TextureFormat.RGBA32, false, true);
                }
                var previous = RenderTexture.active;
                RenderTexture.active = rt;
                _readTex.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0, false);
                RenderTexture.active = previous;
                NativeArray<byte>.Copy(_readTex.GetPixelData<byte>(0), into, into.Length);
            }

            private static IntPtr Direct(NativeArray<byte> array)
            {
                IntPtr local = AndroidJNI.NewDirectByteBuffer(array);
                IntPtr global = AndroidJNI.NewGlobalRef(local);
                AndroidJNI.DeleteLocalRef(local);
                return global;
            }

            public void Dispose()
            {
                CloseDecoders();
                _surface?.Dispose();
                _surface = null;
                foreach (var image in _images.Values) if (image != null) UnityEngine.Object.Destroy(image);
                _images.Clear();
                foreach (var rt in new[] { _base, _out, _packY, _packUV }) if (rt != null) UnityEngine.Object.Destroy(rt);
                if (_readTex != null) UnityEngine.Object.Destroy(_readTex);
                foreach (var buf in new[] { _yBuf, _uvBuf }) if (buf != IntPtr.Zero) AndroidJNI.DeleteGlobalRef(buf);
                if (_y.IsCreated) _y.Dispose();
                if (_uv.IsCreated) _uv.Dispose();
                _encoder?.Dispose();
                try { _mix?.Call("cancel"); } catch (Exception) { } // a failure mid-mix stops its threads too
                _mix?.Dispose();
                if (_mat != null) UnityEngine.Object.Destroy(_mat);
                _effects.Dispose();
                _elements.Dispose();
                _view._exportLayer?.Dispose();
                _view._exportLayer = null;
            }
        }

        /// <summary>A media asset's file, or null when it is missing.</summary>
        private string MediaFile(MediaAsset asset)
        {
            return asset == null ? null : _app.Repository.MediaPath(_document.metadata.id, asset);
        }
    }
}
