using UnityEngine;

namespace AyahStudio.Media
{
    /// <summary>
    /// The on-device Quran aligner (Tools/aligner-unity, AlignerBridge.kt): Nano speech model, audio clean-up and MFA
    /// letter timing in a separate process. Android only. One job at a time; poll <see cref="State"/>.
    /// </summary>
    public static class AndroidAligner
    {
        public enum Status { Idle, Running, Done, Failed }

#if UNITY_ANDROID && !UNITY_EDITOR
        public static bool Supported => true;
        private static AndroidJavaClass _bridge;
        private static AndroidJavaClass Bridge => _bridge ??= new AndroidJavaClass("com.ayahstudio.aligner.unity.AlignerBridge");

        private static AndroidJavaObject Activity()
        {
            using (var player = new AndroidJavaClass("com.unity3d.player.UnityPlayer"))
                return player.GetStatic<AndroidJavaObject>("currentActivity");
        }

        /// <summary>First model file missing on the phone, or empty.</summary>
        public static string MissingModel()
        {
            using (var activity = Activity()) return Bridge.CallStatic<string>("missingModel", activity);
        }

        /// <summary>surah 0 = find the ayahs from the recitation. Times are media seconds.</summary>
        public static bool Start(string mediaPath, double from, double to, int surah, int fromAyah, int toAyah, string resultPath)
        {
            using (var activity = Activity())
                return Bridge.CallStatic<bool>("start", activity, mediaPath, (long)(from * 1000), (long)(to * 1000),
                    surah, fromAyah, toAyah, resultPath);
        }

        /// <summary>Which ayah and word the recitation starts with (Tajweed-v2, in the app): writes <paramref name="resultPath"/>.</summary>
        public static bool Find(string mediaPath, double from, double to, string resultPath)
        {
            using (var activity = Activity())
                return Bridge.CallStatic<bool>("find", activity, mediaPath, (long)(from * 1000), (long)(to * 1000), resultPath);
        }

        public static Status State
        {
            get
            {
                switch (Bridge.CallStatic<string>("state"))
                {
                    case "running": return Status.Running;
                    case "done": return Status.Done;
                    case "failed": return Status.Failed;
                    default: return Status.Idle;
                }
            }
        }

        public static string Stage => Bridge.CallStatic<string>("stage");
        public static float Fraction => Bridge.CallStatic<float>("fraction");
        /// <summary>unknown (surah not recognised), nomatch, silent, memory or error.</summary>
        public static string Code => Bridge.CallStatic<string>("code");
        public static string Message => Bridge.CallStatic<string>("message");
        public static void Cancel() => Bridge.CallStatic("cancel");
#else
        public static bool Supported => false;
        public static string MissingModel() => string.Empty;
        public static bool Start(string mediaPath, double from, double to, int surah, int fromAyah, int toAyah, string resultPath) => false;
        public static bool Find(string mediaPath, double from, double to, string resultPath) => false;
        public static Status State => Status.Idle;
        public static string Stage => string.Empty;
        public static float Fraction => 0f;
        public static string Code => string.Empty;
        public static string Message => string.Empty;
        public static void Cancel() { }
#endif
    }
}
