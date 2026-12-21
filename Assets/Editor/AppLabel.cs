using System.IO;
using System.Text.RegularExpressions;
using UnityEditor.Android;
using UnityEditor.Build;

/// <summary>
/// The name under the app icon. Only the Android label changes: Unity derives the package id and the Editor's data
/// folder from the product name, so renaming the product would install a second, empty app next to the user's own.
/// </summary>
public sealed class AppLabel : IPostGenerateGradleAndroidProject
{
    private const string Name = "Ayah Studio";
    public int callbackOrder => 0;

    public void OnPostGenerateGradleAndroidProject(string unityLibrary)
    {
        bool done = false;
        foreach (string module in new[] { unityLibrary, Path.Combine(unityLibrary, "..", "launcher") })
        {
            string res = Path.Combine(module, "src", "main", "res");
            if (!Directory.Exists(res)) continue;
            foreach (string file in Directory.GetFiles(res, "strings.xml", SearchOption.AllDirectories))
            {
                string text = File.ReadAllText(file);
                string named = Regex.Replace(text, "(<string name=\"app_name\"[^>]*>)[^<]*(</string>)", "${1}" + Name + "${2}");
                if (!named.Contains(">" + Name + "</string>")) continue;
                done = true;
                if (named != text) File.WriteAllText(file, named);
            }
        }
        if (!done) throw new BuildFailedException("app_name not found: the app label could not be set.");
    }
}
