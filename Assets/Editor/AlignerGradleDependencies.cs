using System.IO;
using UnityEditor.Android;

/// <summary>
/// Libraries AyahAligner.aar (AI Captions) needs at run time: ONNX Runtime and the Kotlin standard library it was
/// compiled with. ONNX Runtime ships Microsoft usage telemetry: its starter and permission are removed here (the app
/// manifest outranks library ones), and the build stops if that is not possible. Gradle takes them from Maven (cached after the first build). Versions: Tools/aligner-unity.
/// </summary>
public sealed class AlignerGradleDependencies : IPostGenerateGradleAndroidProject
{
    private const string Marker = "// AyahAligner";
    public int callbackOrder => 0;

    public void OnPostGenerateGradleAndroidProject(string unityLibrary)
    {
        RemoveTelemetry(Path.Combine(unityLibrary, "..", "launcher", "src", "main", "AndroidManifest.xml"));
        string gradle = Path.Combine(unityLibrary, "build.gradle");
        string text = File.ReadAllText(gradle);
        if (text.Contains(Marker)) return;
        File.WriteAllText(gradle, text + "\n" + Marker + "\ndependencies {\n"
            + "    implementation 'com.microsoft.onnxruntime:onnxruntime-android:1.32.0'\n"
            + "    implementation 'org.jetbrains.kotlin:kotlin-stdlib:2.2.10'\n}\n");
    }

    private static void RemoveTelemetry(string manifest)
    {
        string text = File.ReadAllText(manifest);
        if (text.Contains("TelemetryInitializer")) return;
        int app = text.IndexOf("<application", System.StringComparison.Ordinal);
        int end = app < 0 ? -1 : text.IndexOf('>', app);
        if (end < 0 || !text.Contains("xmlns:tools"))
            throw new UnityEditor.Build.BuildFailedException("Launcher manifest changed: ONNX Runtime telemetry could not be removed.");
        const string provider = "<provider android:name=\"ai.onnxruntime.TelemetryInitializer\" "
            + "android:authorities=\"removed\" tools:node=\"remove\" />";
        text = text[end - 1] == '/'
            ? text.Substring(0, end - 1) + ">" + provider + "</application>" + text.Substring(end + 1)
            : text.Insert(end + 1, provider);
        text = text.Insert(app, "<uses-permission android:name=\"android.permission.ACCESS_NETWORK_STATE\" tools:node=\"remove\" />\n  ");
        File.WriteAllText(manifest, text);
    }
}
