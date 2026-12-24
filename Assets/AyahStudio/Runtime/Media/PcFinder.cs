using System.Diagnostics;
using System.IO;
using UnityEngine;

namespace AyahStudio.Media
{
    /// <summary>
    /// Unity Editor only: finds which ayah a recitation starts with by running the PC finder
    /// (Tools/tap-captions/find_passage.py, the same Tajweed-v2 search the phone's StartFinder ports).
    /// Needs python (numpy, onnxruntime) and ffmpeg on PATH. Writes the phone's result JSON.
    /// </summary>
    public static class PcFinder
    {
#if UNITY_EDITOR_WIN
        private static Process _process;
        private static string _error = string.Empty;

        private static string Script => Path.GetFullPath(Path.Combine(Application.dataPath, "..", "Tools", "tap-captions", "find_passage.py"));

        public static bool Available => File.Exists(Script);
        public static bool Running => _process != null && !_process.HasExited;
        public static string Error => _error;

        public static void Start(string mediaPath, double from, string resultPath)
        {
            Cancel();
            _error = string.Empty;
            var info = new ProcessStartInfo("python")
            {
                Arguments = $"\"{Script}\" \"{mediaPath}\" {from.ToString(System.Globalization.CultureInfo.InvariantCulture)} --json \"{resultPath}\"",
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                RedirectStandardOutput = true
            };
            var p = new Process { StartInfo = info, EnableRaisingEvents = true };
            p.ErrorDataReceived += (_, e) => { if (!string.IsNullOrEmpty(e.Data)) _error = e.Data; };
            p.OutputDataReceived += (_, e) => { };
            p.Start();
            p.BeginErrorReadLine();
            p.BeginOutputReadLine();
            _process = p;
            UnityEngine.Debug.Log($"[AyahDbg] tap captions: PC finder started on {Path.GetFileName(mediaPath)} from {from:0.0} s");
        }

        public static void Cancel()
        {
            if (_process == null) return;
            try { if (!_process.HasExited) _process.Kill(); } catch { }
            _process.Dispose();
            _process = null;
        }
#else
        public static bool Available => false;
        public static bool Running => false;
        public static string Error => "not available";
        public static void Start(string mediaPath, double from, string resultPath) { }
        public static void Cancel() { }
#endif
    }
}
