using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine.SceneManagement;

namespace AyahStudio.EditorTools
{
    /// <summary>
    /// The Editor always opens the app: Play starts from Main.unity whatever scene is open,
    /// and an untitled scene at load is swapped for Main.
    /// </summary>
    [InitializeOnLoad]
    internal static class OpenMainScene
    {
        private const string MainPath = "Assets/Scenes/Main.unity";

        static OpenMainScene()
        {
            if (UnityEngine.Application.isBatchMode) return; // tests and APK builds pick their own scenes
            var main = AssetDatabase.LoadAssetAtPath<SceneAsset>(MainPath);
            if (main == null) return;
            EditorSceneManager.playModeStartScene = main;
            EditorApplication.delayCall += () =>
            {
                if (EditorApplication.isPlayingOrWillChangePlaymode) return;
                if (string.IsNullOrEmpty(SceneManager.GetActiveScene().path))
                    EditorSceneManager.OpenScene(MainPath);
            };
        }
    }
}
