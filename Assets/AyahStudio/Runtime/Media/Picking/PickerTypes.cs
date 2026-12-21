using System;
using System.Collections.Generic;
using System.IO;

namespace AyahStudio.Media
{
    /// <summary>
    /// A file chosen by a platform picker. The copy is abstracted because a Windows path
    /// is read directly while an Android content:// URI must be streamed by the picker.
    /// </summary>
    public sealed class PickedFile
    {
        public string DisplayName;
        public Func<string, string> CopyTo; // destination path -> null on success, error message on failure

        public static PickedFile FromLocalPath(string absolutePath)
        {
            return new PickedFile
            {
                DisplayName = Path.GetFileName(absolutePath),
                CopyTo = destination =>
                {
                    try
                    {
                        File.Copy(absolutePath, destination, false);
                        return null;
                    }
                    catch (Exception error)
                    {
                        return error.Message;
                    }
                }
            };
        }
    }

    public sealed class PickFilter
    {
        public bool AllowVideo;
        public bool AllowAudio;
        public bool AllowImage;

        public IEnumerable<string> Extensions()
        {
            if (AllowVideo) foreach (var e in MediaImportPlanner.KnownVideoExtensions) yield return e;
            if (AllowAudio) foreach (var e in MediaImportPlanner.KnownAudioExtensions) yield return e;
            if (AllowImage) foreach (var e in MediaImportPlanner.KnownImageExtensions) yield return e;
        }

        /// <summary>Content-picker MIME groups (Android SAF, iOS document picker).
        /// Kind still comes from the extension, never from these filters.</summary>
        public IEnumerable<string> MimeTypes()
        {
            if (AllowVideo) yield return "video/*";
            if (AllowAudio) yield return "audio/*";
            if (AllowImage) yield return "image/*";
        }
    }

    public interface IMediaFilePicker
    {
        bool IsSupported { get; }

        /// <summary>onPicked receives null when the user cancelled - callers must always
        /// complete their busy state through this callback, so cancel is delivered too.</summary>
        void Pick(PickFilter filter, Action<PickedFile> onPicked, Action<string> onError);
    }

    /// <summary>
    /// Pickers that run native dialogs on other threads post their completion here;
    /// the main-thread pump (driven by TimelinePlayer.Update) executes it.
    /// </summary>
    public static class PickerPump
    {
        private static readonly Queue<Action> _queue = new Queue<Action>();
        private static readonly object _gate = new object();

        public static void Post(Action work)
        {
            lock (_gate) _queue.Enqueue(work);
        }

        public static void Drain()
        {
            while (true)
            {
                Action work = null;
                lock (_gate)
                    if (_queue.Count > 0) work = _queue.Dequeue();
                if (work == null) break;
                work();
            }
        }
    }
}
