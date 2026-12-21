using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using AyahStudio.UI;

namespace AyahStudio.EditorSetup
{
    public static class Phase1SceneBuilder
    {
        private const string ScenePath = "Assets/Scenes/Main.unity";

        [InitializeOnLoadMethod]
        private static void AutoCreate()
        {
            EditorApplication.delayCall += () =>
            {
                if (!File.Exists(ScenePath)) CreateScene();
            };
        }

        [MenuItem("AyahStudio/Create Phase 1 Scene")]
        public static void CreateScene()
        {
            Directory.CreateDirectory("Assets/Scenes");
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var root = new GameObject("AppRoot");
            root.AddComponent<AppRoot>();
            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            AssetDatabase.Refresh();
            Debug.Log("[AyahStudio] Created bootstrap scene at " + ScenePath);
        }
    }
}
