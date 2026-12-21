using System;
using System.Collections.Generic;
using UnityEngine;

namespace AyahStudio.Media
{
    /// <summary>
    /// Android import via the Storage Access Framework. Unity 6 cannot receive activity
    /// results in C# (no result callback on UnityPlayer), so a transparent Java proxy
    /// (AyahMediaPicker.aar) opens the picker, copies the content:// stream into the app
    /// cache and answers through UnitySendMessage on AndroidPickerBridge. Cancel is
    /// silent, matching the Windows picker.
    /// </summary>
    public sealed class AndroidFilePicker : IMediaFilePicker
    {
        public bool IsSupported => Application.platform == RuntimePlatform.Android;

        public void Pick(PickFilter filter, Action<PickedFile> onPicked, Action<string> onError)
        {
            if (filter == null) throw new ArgumentNullException(nameof(filter));
            var mimes = new List<string>(filter.MimeTypes());
            if (mimes.Count == 0)
            {
                onError?.Invoke("No file types were requested.");
                return;
            }

            AndroidPickerBridge bridge = null;
            try
            {
                bridge = AndroidPickerBridge.Attach();
                bridge.Begin(onPicked, onError);

                using (var unityPlayer = new AndroidJavaClass("com.unity3d.player.UnityPlayer"))
                using (var activity = unityPlayer.GetStatic<AndroidJavaObject>("currentActivity"))
                using (var intent = new AndroidJavaObject("android.content.Intent"))
                {
                    string package = activity.Call<string>("getPackageName");
                    intent.Call<AndroidJavaObject>("setClassName",
                        package, "com.ayahstudio.picker.MediaPickerProxyActivity");
                    intent.Call<AndroidJavaObject>("putExtra", "mimes", string.Join(",", mimes));
                    intent.Call<AndroidJavaObject>("putExtra", "bridge", AndroidPickerBridge.ObjectName);
                    activity.Call("startActivity", intent);
                }
            }
            catch (Exception error)
            {
                if (bridge != null) bridge.Clear();
                onError?.Invoke("The Android file picker failed to open: " + error.Message);
            }
        }
    }

    /// <summary>
    /// Persistent receiver for the Java proxy's UnitySendMessage result. The GameObject
    /// name and HandleNativePick method name are the native contract - do not rename.
    /// </summary>
    public sealed class AndroidPickerBridge : MonoBehaviour
    {
        public const string ObjectName = "AyahPickerBridge";

        private static AndroidPickerBridge _current;

        private bool _busy;
        private Action<PickedFile> _onPicked;
        private Action<string> _onError;

        public static AndroidPickerBridge Attach()
        {
            if (_current != null) return _current;
            var go = new GameObject(ObjectName);
            _current = go.AddComponent<AndroidPickerBridge>();
            DontDestroyOnLoad(go);
            return _current;
        }

        public void Begin(Action<PickedFile> onPicked, Action<string> onError)
        {
            _busy = true;
            _onPicked = onPicked;
            _onError = onError;
        }

        public void Clear()
        {
            _busy = false;
            _onPicked = null;
            _onError = null;
        }

        // UnitySendMessage lands on the Unity main thread.
        public void HandleNativePick(string payload)
        {
            if (!_busy || payload == null) return; // duplicate or late result: nothing waits on it
            string kind, detail;
            int separator = payload.IndexOf('|');
            if (separator < 0) { kind = payload; detail = string.Empty; }
            else { kind = payload.Substring(0, separator); detail = payload.Substring(separator + 1); }

            Action<PickedFile> picked = _onPicked;
            Action<string> failed = _onError;
            string path = string.Empty;

            switch (kind)
            {
                case "CANCEL":
                    Clear();
                    picked?.Invoke(null); // cancel is not an error, but the caller must complete
                    break;
                case "OK":
                    int pathSeparator = detail.IndexOf('|');
                    if (pathSeparator >= 0) path = detail.Substring(pathSeparator + 1);
                    if (string.IsNullOrEmpty(path))
                    {
                        Clear();
                        failed?.Invoke("The Android picker returned a malformed result.");
                        break;
                    }
                    Clear();
                    picked?.Invoke(PickedFile.FromLocalPath(path));
                    break;
                case "ERR":
                    Clear();
                    failed?.Invoke(string.IsNullOrEmpty(detail) ? "The Android picker failed." : detail);
                    break;
                default:
                    Clear();
                    Debug.LogWarning("AyahStudio: unexpected picker payload: " + payload);
                    break;
            }
        }

        private void OnDestroy()
        {
            if (ReferenceEquals(_current, this)) _current = null;
        }
    }
}
