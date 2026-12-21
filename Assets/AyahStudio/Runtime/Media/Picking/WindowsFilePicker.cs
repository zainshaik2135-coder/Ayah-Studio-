using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using UnityEngine;

namespace AyahStudio.Media
{
    /// <summary>
    /// Native Windows open dialog. Inside the Editor the managed panel is used directly;
    /// in Windows player builds the Win32 dialog runs on its own STA thread and the result
    /// is marshalled back through PickerPump.
    /// </summary>
    public sealed class WindowsFilePicker : IMediaFilePicker
    {
        public bool IsSupported =>
            Application.isEditor || Application.platform == RuntimePlatform.WindowsPlayer;

        public void Pick(PickFilter filter, Action<PickedFile> onPicked, Action<string> onError)
        {
            if (filter == null) throw new ArgumentNullException(nameof(filter));
            var extensions = new List<string>(filter.Extensions());
            if (extensions.Count == 0)
            {
                onError?.Invoke("No file types were requested.");
                return;
            }

#if UNITY_EDITOR
            string editorPath = UnityEditor.EditorUtility.OpenFilePanelWithFilters(
                "Import media", "",
                new[] { "Media files", string.Join(";", extensions), "All files", "*" });
            Deliver(editorPath, onPicked, onError);
#else
            string joined = string.Join(",", extensions);
            var thread = new Thread(() =>
            {
                string picked = null;
                string error = null;
                try { picked = ShowDialog(joined); }
                catch (Exception failure) { error = failure.Message; }
                PickerPump.Post(() =>
                {
                    if (error != null) onError?.Invoke(error);
                    else Deliver(picked, onPicked, onError);
                });
            });
            thread.SetApartmentState(ApartmentState.STA);
            thread.IsBackground = true;
            thread.Start();
#endif
        }

        private static void Deliver(string path, Action<PickedFile> onPicked, Action<string> onError)
        {
            if (string.IsNullOrEmpty(path))
            {
                onPicked?.Invoke(null); // user cancelled - not an error, but must complete the caller
                return;
            }
            onPicked?.Invoke(PickedFile.FromLocalPath(path));
        }

#if !UNITY_EDITOR
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct OPENFILENAME
        {
            public int lStructSize;
            public IntPtr hwndOwner;
            public IntPtr hInstance;
            public string lpstrFilter;
            public string lpstrCustomFilter;
            public int nMaxCustFilter;
            public int nFilterIndex;
            public IntPtr lpstrFile;
            public int nMaxFile;
            public IntPtr lpstrFileTitle;
            public int nMaxFileTitle;
            public string lpstrInitialDir;
            public string lpstrTitle;
            public int Flags;
            public short nFileOffset;
            public short nFileExtension;
            public string lpstrDefExt;
            public IntPtr lCustData;
            public IntPtr lpfnHook;
            public IntPtr lpTemplateName;
            public IntPtr pvReserved;
            public int dwReserved;
            public int FlagsEx;
        }

        [DllImport("comdlg32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool GetOpenFileNameW(ref OPENFILENAME ofn);

        private const int OfnExplorer = 0x00000080;
        private const int OfnFileMustExist = 0x00001000;
        private const int OfnPathMustExist = 0x00000800;
        private const int OfnNoChangedir = 0x00000008;
        private const int OfnHideReadonly = 0x00000004;
        private const int ERROR_CANCELLED = 1223;

        private static string ShowDialog(string commaSeparatedExtensions)
        {
            var filter = new StringBuilder();
            filter.Append("Media files").Append('\0')
                  .Append('*').Append('.').Append(string.Join(";*.", commaSeparatedExtensions.Split(','))).Append('\0')
                  .Append("All files").Append('\0').Append("*.*").Append('\0').Append('\0');

            const int bufferSize = 4096;
            IntPtr fileBuffer = Marshal.StringToHGlobalUni(new string('\0', bufferSize));
            try
            {
                var ofn = new OPENFILENAME
                {
                    lStructSize = Marshal.SizeOf(typeof(OPENFILENAME)),
                    hwndOwner = IntPtr.Zero,
                    lpstrFilter = filter.ToString(),
                    lpstrFile = fileBuffer,
                    nMaxFile = bufferSize,
                    lpstrTitle = "Import media",
                    Flags = OfnExplorer | OfnFileMustExist | OfnPathMustExist | OfnNoChangedir | OfnHideReadonly
                };

                if (GetOpenFileNameW(ref ofn))
                    return Marshal.PtrToStringUni(fileBuffer);

                if (Marshal.GetLastWin32Error() == ERROR_CANCELLED) return null;
                throw new InvalidOperationException("The file dialog could not be opened.");
            }
            finally
            {
                Marshal.FreeHGlobal(fileBuffer);
            }
        }
#endif
    }
}
