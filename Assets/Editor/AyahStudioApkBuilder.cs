using System;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;
using UnityEngine.Rendering;

/// <summary>
/// Batchmode entry point for building the Android APK:
/// Unity.exe -batchmode -projectPath ... -executeMethod AyahStudioApkBuilder.BuildApk [-apkPath file.apk]
/// Not part of any asmdef: it compiles into Assembly-CSharp-Editor only.
/// </summary>
public static class AyahStudioApkBuilder
{
    public static void BuildApk()
    {
        string[] args = Environment.GetCommandLineArgs();
        string output = null;
        for (int i = 0; i < args.Length - 1; i++)
            if (args[i] == "-apkPath") output = args[i + 1];
        if (string.IsNullOrEmpty(output))
            output = Path.Combine(Directory.GetCurrentDirectory(),
                "Builds", "AyahStudio-" + DateTime.Now.ToString("yyyyMMdd-HHmm") + ".apk");
        Directory.CreateDirectory(Path.GetDirectoryName(output));

        if (EditorUserBuildSettings.activeBuildTarget != BuildTarget.Android &&
            !EditorUserBuildSettings.SwitchActiveBuildTarget(NamedBuildTarget.Android, BuildTarget.Android))
        {
            Debug.LogError("The Android build target could not be activated.");
            EditorApplication.Exit(1);
            return;
        }

        var scenes = EditorBuildSettings.scenes
            .Where(scene => scene.enabled)
            .Select(scene => scene.path)
            .ToArray();
        if (scenes.Length == 0)
        {
            Debug.LogError("No enabled scenes in Build Settings.");
            EditorApplication.Exit(1);
            return;
        }

        // The surface video plugin attaches SurfaceTextures on the GLES render thread;
        // Vulkan (Unity's Android default) has no GL context to attach to.
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
        PlayerSettings.SetGraphicsAPIs(BuildTarget.Android,
            new[] { GraphicsDeviceType.OpenGLES3 });
        Debug.Log("Android graphics APIs forced to OpenGLES3 only.");

        // Build speed: "Faster (smaller) builds" shares generic code, so IL2CPP emits and
        // compiles far less C++ (the slowest build step). Release C++ config is kept so device
        // playback/UI timing stays representative.
        PlayerSettings.SetIl2CppCodeGeneration(NamedBuildTarget.Android, Il2CppCodeGeneration.OptimizeSize);
        PlayerSettings.SetIl2CppCompilerConfiguration(NamedBuildTarget.Android, Il2CppCompilerConfiguration.Release);

        // Mushaf page fonts are downloaded after install (PageFonts).
        PlayerSettings.Android.forceInternetPermission = true;
        if (string.IsNullOrEmpty(AyahStudio.Quran.PageFonts.PublishedUrl))
        {
            Debug.LogError("Build failed: PageFonts.PublishedUrl is empty, the app could not download its Quran fonts.");
            EditorApplication.Exit(4);
            return;
        }

        EnableAdvancedText();
        BrandIcons.Apply();

        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
        {
            scenes = scenes,
            locationPathName = output,
            target = BuildTarget.Android,
            options = BuildOptions.None
        });

        if (report.summary.result != BuildResult.Succeeded)
        {
            // Build details (gradle/IL2CPP output) are already in the -logFile.
            Debug.LogError($"Android build failed: {report.summary.result}, " +
                $"{report.summary.totalErrors} errors, {report.summary.totalWarnings} warnings.");
            EditorApplication.Exit((int)report.summary.result + 1);
            return;
        }
        Debug.Log("AyahStudio APK built: " + output);
        EditorApplication.Exit(0);
    }

    /// <summary>
    /// Arabic captions need UI Toolkit's Advanced Text (HarfBuzz shaping + ICU data in the build).
    /// Without it letters render isolated and in the wrong order. Unity 6.0 keeps the switch on an
    /// internal settings class (Project Settings > UI Toolkit > Enable Advanced Text), so it is set
    /// by reflection; the build fails loudly if it cannot be enabled.
    /// </summary>
    public static void EnableAdvancedText()
    {
        Type type = null;
        foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            if (!assembly.GetName().Name.StartsWith("UnityEditor")) continue;
            try { type = assembly.GetTypes().FirstOrDefault(t => t.Name == "UIToolkitProjectSettings"); }
            catch (System.Reflection.ReflectionTypeLoadException) { }
            if (type != null) break;
        }
        var property = type?.GetProperty("enableAdvancedText",
            System.Reflection.BindingFlags.Static | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic);
        if (property == null)
        {
            Debug.LogError("UI Toolkit Advanced Text setting not found: Arabic captions would not shape.");
            EditorApplication.Exit(3);
            return;
        }
        if (!(bool)property.GetValue(null)) property.SetValue(null, true);
        Debug.Log("UI Toolkit Advanced Text enabled: " + property.GetValue(null));
    }
}
