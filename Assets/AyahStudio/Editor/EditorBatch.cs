using UnityEditor;
using UnityEditor.SceneManagement;

namespace AyahStudio.EditorSetup
{
    /// <summary>
    /// Batch entry points used by the build/verification scripts. These only open the existing
    /// Main scene and toggle Play mode - they never create or overwrite a project or scene.
    /// </summary>
    public static class EditorBatch
    {
        public const string MainScenePath = "Assets/Scenes/Main.unity";

        public static void OpenMainScene()
        {
            if (EditorApplication.isPlaying)
            {
                UnityEngine.Debug.Log("[Batch] Already in Play mode.");
                return;
            }
            EditorSceneManager.OpenScene(MainScenePath, OpenSceneMode.Single);
            UnityEngine.Debug.Log("[Batch] Opened " + MainScenePath);
        }

        public static void OpenMainSceneAndPlay()
        {
            OpenMainScene();
            EditorApplication.EnterPlaymode();
            UnityEngine.Debug.Log("[Batch] Entering Play mode.");
        }
    }
}
