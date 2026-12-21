using System;
using UnityEngine;

namespace AyahStudio.Media
{
    /// <summary>
    /// Resolves the platform picker. Windows uses the native open dialog (the Editor's panel
    /// when running inside Unity); Android uses the SAF Java proxy (AyahMediaPicker.aar).
    /// iOS and everything else report the honest unsupported state until their picker lands.
    /// </summary>
    public static class MediaPickers
    {
        public static IMediaFilePicker CreateForCurrentPlatform()
        {
            switch (Application.platform)
            {
                case RuntimePlatform.WindowsPlayer:
                case RuntimePlatform.WindowsEditor:
                    return new WindowsFilePicker();
                case RuntimePlatform.Android:
                    return new AndroidFilePicker();
                default:
                    return new UnsupportedFilePicker();
            }
        }
    }

    public sealed class UnsupportedFilePicker : IMediaFilePicker
    {
        public bool IsSupported => false;

        public void Pick(PickFilter filter, Action<PickedFile> onPicked, Action<string> onError)
        {
            onError?.Invoke("Media import isn't available on this platform yet.");
        }
    }
}
