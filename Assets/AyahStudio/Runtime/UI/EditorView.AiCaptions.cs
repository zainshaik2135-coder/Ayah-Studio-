using System;
using System.Collections;
using System.IO;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Media;

namespace AyahStudio.UI
{
    /// <summary>
    /// AI Captions: the picked clip's recitation goes through the on-device aligner, its timed words become
    /// ordinary captions (one undo step). Nothing leaves the phone.
    /// </summary>
    public sealed partial class EditorView
    {
        /// <summary>Off for version 1: the models are not on users' phones (kept in AssetSources/models). The code stays.</summary>
        private static readonly bool AiCaptionsReleased = false;
        private bool _aligning;

        void ICaptionHost.StartAiCaptions()
        {
            if (!AiCaptionsReleased)
            {
                UIKit.Notice(Root, "AI Captions", "Coming soon");
                return;
            }
            if (_aligning || _captionView == null || !_captionView.HasMedia) return;
            if (!AndroidAligner.Supported)
            {
                UIKit.Notice(Root, "AI Captions", "Runs on the Android app only.");
                return;
            }
            string missing = AndroidAligner.MissingModel();
            if (!string.IsNullOrEmpty(missing))
            {
                Debug.LogWarning("[AyahDbg] ai captions: model file missing: " + missing);
                UIKit.Notice(Root, "AI model not installed", "The speech model is not on this phone yet.");
                return;
            }
            _captionView.StopFinding();
            ShowAiSheet();
        }

        // ---------------------------------------------------------------- tap captions: which ayah is this?
        private bool _finding;

        bool ICaptionHost.CanFindStart => (AndroidAligner.Supported || PcFinder.Available) && !_aligning && !_finding;

        void ICaptionHost.FindStart(Action<float> progress, Action<FoundStart> done)
        {
            var clip = ResolveActiveClip();
            string path = ((ICaptionHost)this).ActiveMediaPath;
            if (_aligning || _finding || clip == null || string.IsNullOrEmpty(path)) { done(null); return; }
            _finding = true;
            _app.StartCoroutine(FindRoutine(path, clip.sourceIn, clip.sourceOut, progress, done));
        }

        void ICaptionHost.CancelFindStart()
        {
            if (!_finding) return;
            _finding = false;
            if (AndroidAligner.Supported) AndroidAligner.Cancel();
            else PcFinder.Cancel();
        }

        private IEnumerator FindRoutine(string path, double from, double to, Action<float> progress, Action<FoundStart> done)
        {
            string result = Path.Combine(Application.persistentDataPath, "last-tap-find.json");
            string failure = null;
            if (File.Exists(result)) File.Delete(result);
            float started = Time.realtimeSinceStartup;
            if (!AndroidAligner.Supported)
            {
                // Unity Editor on this PC: the same finder in Python (Tools/tap-captions/find_passage.py)
                try { PcFinder.Start(path, from, result); }
                catch (Exception e) { failure = e.Message; }
                while (failure == null && PcFinder.Running)
                {
                    if (!_finding) yield break;
                    yield return null;
                }
                if (failure == null && !File.Exists(result)) failure = "PC finder: " + PcFinder.Error;
            }
            else
            {
                try { if (!AndroidAligner.Find(path, from, to, result)) failure = AndroidAligner.Message; }
                catch (Exception e) { failure = e.Message; }
            }
            while (failure == null && AndroidAligner.Supported)
            {
                if (!_finding) yield break; // cancelled: the engine may already be busy with something else
                var state = AndroidAligner.State;
                if (state == AndroidAligner.Status.Done) break;
                if (state != AndroidAligner.Status.Running) failure = AndroidAligner.Code + " " + AndroidAligner.Message;
                else progress(AndroidAligner.Fraction);
                yield return null;
            }
            if (!_finding) yield break;
            _finding = false;
            FoundStart found = null;
            if (failure == null)
            {
                try { found = JsonUtility.FromJson<FoundStart>(File.ReadAllText(result)); }
                catch (Exception e) { failure = e.Message; }
            }
            Debug.Log($"[AyahDbg] tap captions: find {failure ?? (found.ok ? $"{found.surah}:{found.ayah} word {found.word} at {found.time:0.00}" : "not sure")}"
                + $" in {Time.realtimeSinceStartup - started:0.0} s");
            done(found);
        }

        // ---------------------------------------------------------------- words per caption
        private const string AiWordsPref = "ai.wordsPerCaption";
        private const int AiWordsDefault = 4;
        private static int _longestAyah;

        /// <summary>Words of the longest ayah (2:282): the most a caption can hold.</summary>
        private static int LongestAyah
        {
            get
            {
                if (_longestAyah == 0)
                {
                    _longestAyah = 1;
                    foreach (var surah in QuranText.Repository.Surahs)
                        foreach (var ayah in surah.ayahs) _longestAyah = Mathf.Max(_longestAyah, ayah.wordCount);
                }
                return _longestAyah;
            }
        }

        /// <summary>Words per caption: 1 to the longest ayah, or <see cref="AiCaptions.FullAyah"/>. Remembered on the phone.</summary>
        private static int AiWordsPerCaption
        {
            get => Mathf.Clamp(PlayerPrefs.GetInt(AiWordsPref, AiWordsDefault), AiCaptions.FullAyah, LongestAyah);
            set => PlayerPrefs.SetInt(AiWordsPref, value);
        }

        private static int BarToWords(float p) => SizeBox.BarToWords(p, LongestAyah);
        private static float WordsToBar(int words) => SizeBox.WordsToBar(words, LongestAyah);

        /// <summary>How many words each caption gets (the translation follows the same words), then start.</summary>
        private void ShowAiSheet()
        {
            int existing = _captionView.CaptionCount;
            int words = AiWordsPerCaption, lastCount = words > 0 ? words : AiWordsDefault;
            var modal = new UIKit.Modal(Root, "AI Captions");
            var head = UIKit.Element("AiWordsHead", "st-labels", modal.Content);
            UIKit.Text("Words per caption", "st-label", head);
            var value = UIKit.Text(string.Empty, "st-value", head);
            value.name = "AiWordsValue";
            var row = UIKit.Element("AiWordsRow", "ai-words", modal.Content);
            var slider = new Slider(0f, 1f) { name = "AiWordsBar" };
            slider.AddToClassList("st-slider");
            Button full = null;
            void Show(int count)
            {
                words = count;
                if (count > 0) lastCount = count;
                value.text = count > 0 ? count.ToString() : "Full ayah";
                slider.SetValueWithoutNotify(WordsToBar(lastCount));
                full.EnableInClassList("st-tab-on", count == AiCaptions.FullAyah);
            }
            void Step(int by) => Show(Mathf.Clamp(lastCount + (words > 0 ? by : 0), 1, LongestAyah));
            var less = UIKit.IconButton("One word less", "minus", () => Step(-1));
            less.name = "AiWordsLess";
            less.AddToClassList("mc-sq");
            row.Add(less);
            row.Add(slider);
            var more = UIKit.IconButton("One word more", "plus", () => Step(1));
            more.name = "AiWordsMore";
            more.AddToClassList("mc-sq");
            row.Add(more);
            full = new Button(() => Show(words == AiCaptions.FullAyah ? lastCount : AiCaptions.FullAyah)) { name = "AiFullAyah", text = "Full ayah" };
            full.AddToClassList("st-tab");
            full.AddToClassList("ai-full");
            modal.Content.Add(full);
            slider.RegisterValueChangedCallback(e => Show(BarToWords(e.newValue)));
            Show(words);
            if (existing > 0)
                UIKit.Text(existing == 1 ? "The caption on this media will be replaced." : "The " + existing + " captions on this media will be replaced.",
                    "body muted modal-description", modal.Content);
            modal.Actions.Add(UIKit.Button("Cancel", modal.Close, "secondary"));
            modal.Actions.Add(UIKit.Button(existing > 0 ? "Replace" : "Start", () =>
            {
                AiWordsPerCaption = words;
                modal.Close();
                StartAi();
            }, "primary"));
        }

        // The words heard in a clip: another caption size is cut from them at once, without listening again.
        private string _aiHeardKey;
        private System.Collections.Generic.List<AiWord> _aiHeard;

        private static string HeardKey(string clipId, string path, double from, double to) =>
            clipId + "|" + path + "|" + from.ToString("R") + "|" + to.ToString("R");

        private void StartAi()
        {
            var clip = ResolveActiveClip();
            string path = ((ICaptionHost)this).ActiveMediaPath;
            if (clip != null && _aiHeard != null && _aiHeardKey == HeardKey(clip.id, path, clip.sourceIn, clip.sourceOut))
            {
                PausePlayback();
                _captionView.ApplyAi(_aiHeard, AiWordsPerCaption);
                return;
            }
            RunAi(0);
        }

        /// <summary>surah 0 = recognise it.</summary>
        private void RunAi(int surah)
        {
            var clip = ResolveActiveClip();
            string path = ((ICaptionHost)this).ActiveMediaPath;
            if (_aligning || clip == null || string.IsNullOrEmpty(path)) return;
            PausePlayback();
            _aligning = true;
            _app.StartCoroutine(AiRoutine(clip.id, path, clip.sourceIn, clip.sourceOut, surah));
        }

        private static float AiProgress(string stage, float f)
        {
            f = Mathf.Clamp01(f);
            switch (stage)
            {
                case "Reading audio": return 0.05f * f;
                case "Cleaning audio": return 0.05f + 0.20f * f;
                case "Listening": return 0.25f + 0.60f * f;
                case "Matching": return 0.85f;
                case "Timing letters": return 0.86f + 0.14f * f;
                default: return 0f;
            }
        }

        private IEnumerator AiRoutine(string clipId, string path, double from, double to, int surah)
        {
            var modal = new UIKit.Modal(Root, "AI Captions", locked: true);
            var status = UIKit.Text("Starting", "body modal-description", modal.Content);
            var bar = UIKit.Element("AiBar", "mc-progress-track", modal.Content);
            bar.style.height = 6;
            bar.style.marginTop = 12;
            var fill = UIKit.Element("Fill", "mc-progress-fill", bar);
            bool cancelled = false;
            modal.Actions.Add(UIKit.Button("Cancel", () => cancelled = true, "secondary"));

            int sleep = Screen.sleepTimeout;
            Screen.sleepTimeout = SleepTimeout.NeverSleep;
            string result = Path.Combine(Application.persistentDataPath, "last-ai-captions.json");
            string code = null, message = null;
            try
            {
                int ayahs = surah > 0 ? QuranText.Repository.GetSurah(surah).ayahCount : 0;
                AndroidAligner.Start(path, from, to, surah, 1, ayahs, result);
            }
            catch (Exception e) { code = "error"; message = e.Message; }
            float started = Time.realtimeSinceStartup, shown = 0f;
            while (code == null && !cancelled)
            {
                var state = AndroidAligner.State;
                if (state == AndroidAligner.Status.Done) break;
                if (state != AndroidAligner.Status.Running)
                {
                    code = state == AndroidAligner.Status.Failed ? AndroidAligner.Code : "error";
                    message = AndroidAligner.Message;
                    break;
                }
                string stage = AndroidAligner.Stage;
                shown = Mathf.Max(shown, AiProgress(stage, AndroidAligner.Fraction));
                status.text = stage + "  " + Mathf.FloorToInt(shown * 100f) + "%";
                fill.style.width = Length.Percent(shown * 100f);
                yield return new WaitForSecondsRealtime(0.1f);
            }
            if (cancelled) AndroidAligner.Cancel();
            Screen.sleepTimeout = sleep;
            _aligning = false;
            modal.Close();
            if (cancelled) yield break;

            AiAlignment found = null;
            if (code == null)
            {
                try { found = JsonUtility.FromJson<AiAlignment>(File.ReadAllText(result)); }
                catch (Exception e) { code = "error"; message = e.Message; }
            }
            Debug.Log($"[AyahDbg] ai captions: {(code ?? "ok")} {message} in {Time.realtimeSinceStartup - started:0.0} s"
                + (found == null ? "" : $", words {found.words.Count}, audio {found.audioMs / 1000f:0.0} s, model {found.modelMs / 1000f:0.0} s"));
            // The modal was locked, so the same clip is still open; checked anyway before writing captions.
            if (_captionView == null || !_captionView.HasMedia || _document.activeCaptionMediaId != clipId) yield break;
            if (code == "unknown")
            {
                _captionView.ShowSurahPicker("Which surah is this?", RunAi);
                yield break;
            }
            if (code != null)
            {
                UIKit.Notice(Root, "AI Captions failed", AiFailure(code, message));
                yield break;
            }
            // The silences come from the waveform: nearly always ready by now, else a short wait.
            float until = Time.realtimeSinceStartup + 5f;
            while (!TimelineThumbnails.TryGetPeaks(path, out _) && Time.realtimeSinceStartup < until) yield return null;
            if (_captionView == null || !_captionView.HasMedia || _document.activeCaptionMediaId != clipId) yield break;
            if (!_captionView.ApplyAi(found.words, AiWordsPerCaption))
            {
                UIKit.Notice(Root, "No captions added", "No Quran words were recognised in this media.");
                yield break;
            }
            _aiHeard = found.words;
            _aiHeardKey = HeardKey(clipId, path, from, to);
        }

        private static string AiFailure(string code, string message)
        {
            switch (code)
            {
                case "nomatch": return "No words of this surah were recognised.";
                case "memory": return "The phone ran out of memory. Close other apps and try again.";
                case "silent": return "There is no sound in this part of the media.";
                default: return string.IsNullOrEmpty(message) ? "The alignment stopped." : message;
            }
        }
    }
}
