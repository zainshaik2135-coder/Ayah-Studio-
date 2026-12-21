using System;
using System.Collections;
using System.IO;
using UnityEngine;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Media
{
    public sealed class ImportResult
    {
        public bool Success;
        public string ErrorTitle;
        public string ErrorMessage;
        public MediaAsset Asset;

        internal static ImportResult Failure(string title, string message)
        {
            return new ImportResult { Success = false, ErrorTitle = title, ErrorMessage = message };
        }
    }

    /// <summary>
    /// Copy -> probe -> register. A failed probe deletes the copied file, so a rejected
    /// pick leaves no trace in the project. Duration always comes from the prober.
    /// <see cref="Import"/> guarantees the completion callback fires exactly once even
    /// if an unexpected exception escapes, so callers can never stick in "importing" state.
    /// </summary>
    public static class MediaImportService
    {
        /// <param name="status">Optional: short progress text while a playback copy is made ("Preparing audio 42%").</param>
        public static IEnumerator Import(MonoBehaviour host, ProjectDocument doc, ProjectRepository repo,
            PickedFile picked, ClipLane lane, Action<ImportResult> done, Action<string> status = null)
        {
            bool completed = false;
            var inner = ImportInner(host, doc, repo, picked, lane, status, result =>
            {
                completed = true;
                done(result);
            });
            // MoveNext sits inside the catch (yield cannot), so an exception thrown by
            // any step below still completes the caller exactly once.
            while (true)
            {
                bool stepped;
                try { stepped = inner.MoveNext(); }
                catch (Exception error)
                {
                    if (!completed)
                        done(ImportResult.Failure("Import failed",
                            $"The import stopped unexpectedly: {error.Message}"));
                    yield break;
                }
                if (!stepped) break;
                yield return inner.Current;
            }
        }

        private static IEnumerator ImportInner(MonoBehaviour host, ProjectDocument doc, ProjectRepository repo,
            PickedFile picked, ClipLane lane, Action<string> status, Action<ImportResult> done)
        {
            string name = picked != null ? picked.DisplayName : null;

            if (doc?.metadata == null || repo == null || picked == null || string.IsNullOrEmpty(name))
            {
                done(ImportResult.Failure("Import failed", "The selected file could not be read."));
                yield break;
            }

            var kind = MediaImportPlanner.KindForExtension(name);
            if (kind == null)
            {
                done(ImportResult.Failure("Unsupported file",
                    $"{name} isn't a video, audio or image file this app can use."));
                yield break;
            }

            if (!MediaImportPlanner.LaneAccepts(lane, kind.Value))
            {
                done(ImportResult.Failure("Wrong lane", kind.Value == MediaKind.Audio
                    ? "Audio files belong on the audio lane."
                    : "Video and image files belong on the video lane."));
                yield break;
            }

            string storedName;
            string destination;
            try
            {
                string assetId = Guid.NewGuid().ToString("N");
                storedName = MediaImportPlanner.BuildStoredFileName(assetId, MediaImportPlanner.ExtensionOf(name));
                destination = MediaImportPlanner.SafeCombine(repo.GetMediaDirectory(doc.metadata.id), storedName);
            }
            catch (Exception error)
            {
                done(ImportResult.Failure("Import failed",
                    $"The file name could not be stored safely: {error.Message}"));
                yield break;
            }

            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(destination));
            }
            catch (Exception error)
            {
                done(ImportResult.Failure("Import failed",
                    $"The project media folder could not be created: {error.Message}"));
                yield break;
            }

            string copyError = picked.CopyTo(destination);
            if (copyError != null)
            {
                TryDelete(destination);
                done(ImportResult.Failure("Copy failed",
                    $"{name} could not be copied into the project: {copyError}"));
                yield break;
            }

            ProbeOutcome outcome = ProbeOutcome.Timeout;
            double duration = 0;
            int pixelWidth = 0;
            int pixelHeight = 0;
            yield return MediaProber.ProbeSized(host, destination, kind.Value, (result, seconds, w, h) =>
            {
                outcome = result;
                duration = seconds;
                pixelWidth = w;
                pixelHeight = h;
            });

            if (outcome != ProbeOutcome.Ok)
            {
                TryDelete(destination);
                string reason = outcome switch
                {
                    ProbeOutcome.Undecodable => $"{name} could not be decoded by this device. The file may be corrupt or use an unsupported codec.",
                    ProbeOutcome.Timeout => $"{name} took too long to analyze and was rejected. Try a shorter or simpler file.",
                    _ => $"{name} disappeared during import. Nothing was added to the project."
                };
                done(ImportResult.Failure(outcome == ProbeOutcome.Timeout ? "Probing timed out" : "Undecodable file", reason));
                yield break;
            }

            // Audio Unity cannot read itself: the phone decodes it once into a WAV playback copy.
            string playbackName = null;
            if (kind.Value == MediaKind.Audio && Application.platform == RuntimePlatform.Android
                && !MediaImportPlanner.UnityReadsAudio(name))
            {
                playbackName = MediaImportPlanner.PlaybackCopyName(storedName);
                string copyPath = Path.Combine(Path.GetDirectoryName(destination), playbackName);
                string failure = null;
                yield return MakeAudioCopy(destination, copyPath, status, error => failure = error);
                if (failure != null)
                {
                    TryDelete(destination);
                    TryDelete(copyPath);
                    done(ImportResult.Failure("Undecodable file",
                        $"{name} could not be decoded by this device ({failure}). Nothing was added to the project."));
                    yield break;
                }
            }

            long size = 0;
            try { size = new FileInfo(destination).Length; } catch (Exception) { }

            var asset = new MediaAsset
            {
                id = Path.GetFileNameWithoutExtension(storedName),
                fileName = storedName,
                playbackFileName = playbackName,
                kind = kind.Value,
                durationSeconds = duration,
                fileSizeBytes = size,
                pixelWidth = pixelWidth,
                pixelHeight = pixelHeight
            };

            // The caller owns document mutation so it can push exactly one undo snapshot.
            done(new ImportResult { Success = true, Asset = asset });
        }

        /// <summary>Runs the Java <c>AudioProxy</c> (MediaCodec decode to 48 kHz stereo WAV) and reports real progress.</summary>
        private static IEnumerator MakeAudioCopy(string source, string copyPath, Action<string> status, Action<string> failed)
        {
            AndroidJavaObject proxy;
            try
            {
                proxy = new AndroidJavaObject("com.ayahstudio.decoder.AudioProxy");
                proxy.Call("start", source, copyPath);
            }
            catch (Exception error)
            {
                failed(error.Message);
                yield break;
            }
            float started = Time.realtimeSinceStartup;
            using (proxy)
            {
                while (!proxy.Call<bool>("isDone"))
                {
                    status?.Invoke($"Preparing audio {Mathf.RoundToInt(proxy.Call<float>("progress") * 100f)}%");
                    yield return null;
                }
                string error = proxy.Call<string>("error");
                Debug.Log($"[AyahDbg] audio copy {Path.GetFileName(source)}: {(string.IsNullOrEmpty(error) ? "ok" : error)} " +
                          $"in {Time.realtimeSinceStartup - started:0.0} s");
                if (!string.IsNullOrEmpty(error) || !File.Exists(copyPath)) failed(string.IsNullOrEmpty(error) ? "no output" : error);
            }
        }

        private static void TryDelete(string path)
        {
            try { if (File.Exists(path)) File.Delete(path); } catch (Exception) { }
        }
    }
}
