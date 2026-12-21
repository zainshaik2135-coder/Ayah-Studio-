using System;
using System.Collections;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.Video;
using AyahStudio.Projects;

namespace AyahStudio.Media
{
    public enum ProbeOutcome { Ok, MissingFile, Undecodable, Timeout }

    /// <summary>
    /// Reads the real duration from the decoded file - never from the extension. Anything
    /// that fails to decode or never answers within the timeout is rejected here so no
    /// import can hang or silently produce a zero-length clip.
    /// </summary>
    public static class MediaProber
    {
        public const double DefaultTimeoutSeconds = 10.0;

        public static IEnumerator Probe(MonoBehaviour host, string absolutePath, MediaKind kind,
            Action<ProbeOutcome, double> done, double timeoutSeconds = DefaultTimeoutSeconds)
        {
            yield return ProbeSized(host, absolutePath, kind,
                (outcome, seconds, _, _) => done(outcome, seconds), timeoutSeconds);
        }

        /// <summary>
        /// Same probe, plus the decoded pixel dimensions. The canvas ratio is derived from
        /// these, so a video's real shape drives the preview instead of a user choice.
        /// Width/height are 0 when they are not applicable (audio) or unknown.
        /// </summary>
        public static IEnumerator ProbeSized(MonoBehaviour host, string absolutePath, MediaKind kind,
            Action<ProbeOutcome, double, int, int> done, double timeoutSeconds = DefaultTimeoutSeconds)
        {
            if (kind == MediaKind.Image)
            {
                ProbeImage(absolutePath, done);
                yield break;
            }

            if (string.IsNullOrEmpty(absolutePath) || !File.Exists(absolutePath))
            {
                done(ProbeOutcome.MissingFile, 0, 0, 0);
                yield break;
            }

            // VideoPlayer decodes container video, not audio-only files - an mp3 pick
            // would log "cannot play url" and be rejected. GetAudioClip reads the local
            // file (file:// URI, no network involved).
            // Android: the phone's extractor reads every container it supports (m4a, flac, opus, amr...), and
            // says whether a decoder exists. Unity's loader knows only mp3/ogg/wav/aiff.
            if (kind == MediaKind.Audio && Application.platform == RuntimePlatform.Android)
            {
                long us = -2;
                try
                {
                    using (var proxy = new AndroidJavaClass("com.ayahstudio.decoder.AudioProxy"))
                        us = proxy.CallStatic<long>("probeAudioUs", absolutePath);
                }
                catch (Exception error) { Debug.LogWarning($"[MediaProber] audio probe unavailable: {error.Message}"); }
                Debug.Log($"[AyahDbg] audio probe {Path.GetFileName(absolutePath)}: {us} us");
                done(us > 0 ? ProbeOutcome.Ok : us == -1 ? ProbeOutcome.MissingFile : ProbeOutcome.Undecodable,
                    us > 0 ? us / 1_000_000.0 : 0, 0, 0);
                yield break;
            }

            if (kind == MediaKind.Audio)
            {
                yield return ProbeAudio(absolutePath,
                    (outcome, seconds) => done(outcome, seconds, 0, 0), timeoutSeconds);
                yield break;
            }

            // Android: probe through the decoder AAR's MediaExtractor. A second
            // VideoPlayer here competes with the transport's hardware codec and was the
            // source of import/playback deadlocks on device. The extractor is synchronous,
            // so it also hands back the coded size in the same call.
            if (Application.platform == RuntimePlatform.Android)
            {
                long durationUs = -2;
                int width = 0;
                int height = 0;
                try
                {
                    using (var bridge = new AndroidJavaClass("com.ayahstudio.decoder.MediaBridge"))
                    {
                        // One synchronous extractor pass returns duration plus coded size
                        // packed as (width << 32) | height; the low 32 bits carry the
                        // duration error codes this used to return (-1 missing, -2 unusable).
                        long packed = bridge.CallStatic<long>("probeMedia", absolutePath);
                        if (packed > 0)
                        {
                            durationUs = packed & 0xFFFFFFFFL;
                            width = (int)((packed >> 32) & 0xFFFF);
                            height = (int)((packed >> 48) & 0xFFFF);
                        }
                        else durationUs = packed;
                    }
                }
                catch (Exception error)
                {
                    Debug.LogWarning($"[MediaProber] native probe unavailable: {error.Message}");
                }
                done(durationUs > 0 ? ProbeOutcome.Ok : durationUs == -1 ? ProbeOutcome.MissingFile : ProbeOutcome.Undecodable,
                    durationUs > 0 ? durationUs / 1_000_000.0 : 0, width, height);
                yield break;
            }

            var video = host.gameObject.AddComponent<VideoPlayer>();
            video.playOnAwake = false;
            video.isLooping = false;
            video.renderMode = VideoRenderMode.APIOnly;
            video.audioOutputMode = VideoAudioOutputMode.None;

            bool finished = false;
            bool failed = false;
            double length = 0;
            int videoWidth = 0;
            int videoHeight = 0;
            video.errorReceived += (source, message) => { failed = true; finished = true; };
            video.prepareCompleted += source =>
            {
                length = source.length;
                // The prepared player reports the real frame size; this is what the
                // canvas ratio is derived from on desktop.
                videoWidth = (int)source.width;
                videoHeight = (int)source.height;
                finished = true;
            };

            try
            {
                video.url = new Uri(absolutePath).AbsoluteUri;
            }
            catch (Exception)
            {
                UnityEngine.Object.Destroy(video);
                done(ProbeOutcome.Undecodable, 0, 0, 0);
                yield break;
            }

            video.Prepare();
            float deadline = Time.realtimeSinceStartup + (float)timeoutSeconds;
            while (!finished && Time.realtimeSinceStartup < deadline)
                yield return null;

            // Stop before Destroy: Android releases the native MediaCodec asynchronously,
            // and destroying a prepared player without stopping it leaks the decoder slot,
            // starving every later Prepare in the app until restart.
            video.Stop();
            UnityEngine.Object.Destroy(video);

            if (!finished) { done(ProbeOutcome.Timeout, 0, 0, 0); yield break; }
            if (failed || length <= 0.0) { done(ProbeOutcome.Undecodable, 0, 0, 0); yield break; }
            done(ProbeOutcome.Ok, length, videoWidth, videoHeight);
        }

        private static IEnumerator ProbeAudio(string absolutePath, Action<ProbeOutcome, double> done,
            double timeoutSeconds)
        {
            string url;
            try
            {
                url = new Uri(absolutePath).AbsoluteUri;
            }
            catch (Exception)
            {
                done(ProbeOutcome.Undecodable, 0);
                yield break;
            }

            var request = UnityWebRequestMultimedia.GetAudioClip(
                url, MediaImportPlanner.AudioTypeFor(Path.GetFileName(absolutePath)));
            request.SendWebRequest();

            float deadline = Time.realtimeSinceStartup + (float)timeoutSeconds;
            while (!request.isDone && Time.realtimeSinceStartup < deadline)
                yield return null;

            if (!request.isDone)
            {
                request.Abort();
                request.Dispose();
                done(ProbeOutcome.Timeout, 0);
                yield break;
            }

            AudioClip clip = null;
            ProbeOutcome outcome = ProbeOutcome.Undecodable;
            if (request.result == UnityWebRequest.Result.Success)
            {
                clip = DownloadHandlerAudioClip.GetContent(request);
                if (clip != null && clip.length > 0.0)
                {
                    outcome = ProbeOutcome.Ok;
                }
            }
            request.Dispose();

            double length = outcome == ProbeOutcome.Ok ? clip.length : 0;
            if (clip != null) UnityEngine.Object.Destroy(clip);
            done(outcome, length);
        }

        private static void ProbeImage(string absolutePath, Action<ProbeOutcome, double, int, int> done)
        {
            if (string.IsNullOrEmpty(absolutePath) || !File.Exists(absolutePath))
            {
                done(ProbeOutcome.MissingFile, 0, 0, 0);
                return;
            }

            Texture2D texture = null;
            try
            {
                byte[] bytes = File.ReadAllBytes(absolutePath);
                texture = new Texture2D(2, 2);
                bool decoded = texture.LoadImage(bytes);
                if (decoded && texture.width > 1 && texture.height > 1)
                    done(ProbeOutcome.Ok, MediaImportPlanner.ImageDefaultSeconds,
                        texture.width, texture.height);
                else
                    done(ProbeOutcome.Undecodable, 0, 0, 0);
            }
            catch (Exception)
            {
                done(ProbeOutcome.Undecodable, 0, 0, 0);
            }
            finally
            {
                if (texture != null) UnityEngine.Object.Destroy(texture);
            }
        }
    }
}
