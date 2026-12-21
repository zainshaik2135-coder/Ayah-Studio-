using System.IO;
using UnityEditor.Android;
using UnityEngine;

/// <summary>
/// Android lint ran on every APK build: it changes nothing in the app, yet it packs the whole 230 MB library a second
/// time for itself (measured: Gradle 110 s with it, 21 s without). Switched off in the generated Gradle project.
/// </summary>
public sealed class GradleBuildSpeed : IPostGenerateGradleAndroidProject
{
    public int callbackOrder => 10;

    public void OnPostGenerateGradleAndroidProject(string unityLibrary)
    {
        SkipLint(Path.Combine(unityLibrary, "build.gradle"));
        SkipLint(Path.Combine(unityLibrary, "..", "launcher", "build.gradle"));
    }

    private static void SkipLint(string gradle)
    {
        string text = File.ReadAllText(gradle);
        if (text.Contains("checkReleaseBuilds")) return;
        string faster = text.Replace("abortOnError false", "abortOnError false\n        checkReleaseBuilds false");
        if (faster == text) Debug.LogWarning("Gradle template changed: lint still runs, the build is slower. " + gradle);
        else File.WriteAllText(gradle, faster);
    }
}
