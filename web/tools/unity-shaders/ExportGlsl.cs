// Compiles the app's effect shaders to GLES3 (= WebGL2) with Unity's own compiler, so the website runs exactly the same maths.
// Run by web/tools/unity-shaders/run.sh in a throwaway project; writes one .glsl per pass (and keyword).
using System;
using System.IO;
using System.Text;
using UnityEditor;
using UnityEditor.Rendering;
using UnityEngine;

public static class ExportGlsl
{
    public static void Run()
    {
        string outDir = Environment.GetEnvironmentVariable("GLSL_OUT");
        Directory.CreateDirectory(outDir);
        int failed = 0;
        foreach (string name in new[] { "AyahVideoFx", "AyahNodeFx", "AyahTextGlow" })
        {
            var shader = AssetDatabase.LoadAssetAtPath<Shader>("Assets/" + name + ".shader");
            var sub = ShaderUtil.GetShaderData(shader).GetSubshader(0);
            for (int p = 0; p < sub.PassCount; p++)
                foreach (string key in name == "AyahTextGlow" ? new[] { "", "TEXT_FX" } : new[] { "" })
                {
                    var keys = key == "" ? new string[0] : new[] { key };
                    var r = sub.GetPass(p).CompileVariant(ShaderType.Vertex, keys, ShaderCompilerPlatform.GLES3x, BuildTarget.Android);
                    if (!r.Success) { failed++; foreach (var m in r.Messages) Debug.LogError(name + " " + p + ": " + m.message); continue; }
                    File.WriteAllText(Path.Combine(outDir, name + "." + p + (key == "" ? "" : "." + key) + ".glsl"), Encoding.UTF8.GetString(r.ShaderData));
                }
        }
        Debug.Log("[ExportGlsl] done, failed " + failed);
        EditorApplication.Exit(failed == 0 ? 0 : 1);
    }
}
