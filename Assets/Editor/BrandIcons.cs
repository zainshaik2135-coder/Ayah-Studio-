using System.Linq;
using UnityEditor;
using UnityEditor.Android;
using UnityEditor.Build;
using UnityEngine;

/// <summary>
/// Puts the Ayah Studio mark (AssetSources/brand/AyahStudio-mark.svg, drawn to PNG) on the app:
/// launcher icons (adaptive, round, legacy) on the app's own background colour.
/// Runs before every APK build; also Tools > Ayah Studio > Apply app icon.
/// </summary>
public static class BrandIcons
{
    private const string Folder = "Assets/AyahStudio/UI/Brand/";

    [MenuItem("Tools/Ayah Studio/Apply app icon")]
    public static void Apply()
    {
        Load("AyahMark");
        Texture2D full = Load("IconFull"), round = Load("IconRound");
        Texture2D back = Load("IconBackground"), front = Load("IconForeground");
        PlayerSettings.SetIcons(NamedBuildTarget.Unknown, new[] { full }, IconKind.Any);
        // Third adaptive layer, where this Unity has one: the one-colour icon of Android 13 themes.
        Set(AndroidPlatformIconKind.Adaptive, back, front, front);
        Set(AndroidPlatformIconKind.Round, round);
        Set(AndroidPlatformIconKind.Legacy, full);
        PlayerSettings.SplashScreen.backgroundColor = new Color32(0x0D, 0x0D, 0x0F, 0xFF);
        AssetDatabase.SaveAssets();
        Debug.Log("Ayah Studio icons applied.");
    }

    private static void Set(PlatformIconKind kind, params Texture2D[] layers)
    {
        var icons = PlayerSettings.GetPlatformIcons(NamedBuildTarget.Android, kind);
        foreach (var icon in icons) icon.SetTextures(layers.Take(icon.maxLayerCount).ToArray());
        PlayerSettings.SetPlatformIcons(NamedBuildTarget.Android, kind, icons);
    }

    private static Texture2D Load(string name)
    {
        string path = Folder + name + ".png";
        var importer = AssetImporter.GetAtPath(path) as TextureImporter;
        if (importer == null) throw new BuildFailedException("Brand image missing: " + path);
        if (importer.npotScale != TextureImporterNPOTScale.None || !importer.alphaIsTransparency ||
            importer.textureCompression != TextureImporterCompression.Uncompressed || importer.wrapMode != TextureWrapMode.Clamp)
        {
            importer.npotScale = TextureImporterNPOTScale.None;
            importer.alphaIsTransparency = true;
            importer.mipmapEnabled = true; // drawn far smaller than it is
            importer.textureCompression = TextureImporterCompression.Uncompressed;
            importer.wrapMode = TextureWrapMode.Clamp;
            importer.SaveAndReimport();
        }
        return AssetDatabase.LoadAssetAtPath<Texture2D>(path);
    }
}
