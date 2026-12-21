using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;

/// <summary>Batch build of the glow test bench: Unity.exe -batchmode -projectPath Tools/glow-sample -executeMethod SampleBuilder.Build -apkPath x.apk</summary>
public static class SampleBuilder
{
    public static void Build()
    {
        string output = "GlowSample.apk";
        var args = Environment.GetCommandLineArgs();
        for (int i = 0; i < args.Length - 1; i++) if (args[i] == "-apkPath") output = args[i + 1];
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output)));

        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        // GlowSample boots itself (RuntimeInitializeOnLoadMethod): the scene can stay empty.
        EditorSceneManager.SaveScene(scene, "Assets/GlowSample/Sample.unity");

        EditorUserBuildSettings.SwitchActiveBuildTarget(NamedBuildTarget.Android, BuildTarget.Android);
        PlayerSettings.companyName = "AyahStudio";
        PlayerSettings.productName = "Glow Sample";
        PlayerSettings.SetApplicationIdentifier(NamedBuildTarget.Android, "com.ayahstudio.glowsample");
        PlayerSettings.SetScriptingBackend(NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
        PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
        PlayerSettings.Android.minSdkVersion = AndroidSdkVersions.AndroidApiLevel26;
        PlayerSettings.defaultInterfaceOrientation = UIOrientation.AutoRotation;
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.Android, false);
        PlayerSettings.SetGraphicsAPIs(BuildTarget.Android, new[] { GraphicsDeviceType.OpenGLES3 });
        // Linear colour like Node Video (URP): glow light adds in linear, so its faint tail shows as a wide haze.
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.SetIl2CppCodeGeneration(NamedBuildTarget.Android, Il2CppCodeGeneration.OptimizeSize);

        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
        {
            scenes = new[] { "Assets/GlowSample/Sample.unity" },
            locationPathName = output,
            target = BuildTarget.Android,
        });
        if (report.summary.result != BuildResult.Succeeded)
        {
            Debug.LogError("Glow sample build failed: " + report.summary.result);
            EditorApplication.Exit(1);
            return;
        }
        Debug.Log("GlowSample APK built: " + output);
        EditorApplication.Exit(0);
    }
}
