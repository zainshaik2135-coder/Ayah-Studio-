using System;
using System.Collections.Generic;
using UnityEngine;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>A look the user saved: caption style, effects, word by word, transitions, place, script and text elements.</summary>
    [Serializable]
    public class LookPreset
    {
        public string id;
        public string name;
        public CaptionLook captionLook = new CaptionLook();
        public List<OverlayEffect> overlays = new List<OverlayEffect>();
        public CaptionPlacement captionPlacement = new CaptionPlacement();
        public int captionScript;
        /// <summary>Surah name, reciter, own text (logos stay with their project: the image lives there).</summary>
        public List<ProjectElement> elements = new List<ProjectElement>();
    }

    [Serializable]
    public class LookPresetList
    {
        public int version = 1;
        public List<LookPreset> presets = new List<LookPreset>();
    }

    /// <summary>
    /// Saving and applying the user's own presets. Pure: the caller reads/writes the file (<see cref="ToJson"/>) and makes
    /// an apply one undo step. Everything is deep-copied, so a preset never shares objects with a project.
    /// </summary>
    public static class LookPresets
    {
        public const int MaxNameLength = 40;

        private static T Copy<T>(T value) => JsonUtility.FromJson<T>(JsonUtility.ToJson(value));

        /// <summary>The project's current look under <paramref name="name"/>.</summary>
        public static LookPreset Capture(ProjectDocument doc, string name)
        {
            var p = new LookPreset
            {
                id = Guid.NewGuid().ToString("N"),
                name = CleanName(name),
                captionLook = Copy(doc.captionLook ?? new CaptionLook()),
                captionPlacement = (doc.captionPlacement ?? new CaptionPlacement()).Clone(),
                captionScript = doc.captionScript,
            };
            if (doc.overlays != null) foreach (var o in doc.overlays) if (o != null) p.overlays.Add(Copy(o));
            if (doc.elements != null)
                foreach (var e in doc.elements)
                    if (e != null && e.kind != ProjectElement.Logo) p.elements.Add(Copy(e));
            return p;
        }

        /// <summary>
        /// Puts the preset's look on the project for every caption (their own values are dropped, as a template does).
        /// Text elements are replaced by the preset's; logos stay.
        /// </summary>
        public static void Apply(ProjectDocument doc, LookPreset p)
        {
            doc.captionLook = Copy(p.captionLook ?? new CaptionLook());
            doc.captionScript = p.captionScript;
            if (doc.manualCaptions != null)
                foreach (var c in doc.manualCaptions)
                {
                    if (c == null) continue;
                    c.arabicStyle = new StyleOverrides();
                    c.translationStyle = new StyleOverrides();
                    c.overlayStyle = new StyleOverrides();
                }
            doc.overlays = new List<OverlayEffect>();
            if (p.overlays != null) foreach (var o in p.overlays) if (o != null) doc.overlays.Add(Copy(o));
            CaptionPlacements.ApplyToAll(doc, p.captionPlacement ?? new CaptionPlacement());
            doc.elements ??= new List<ProjectElement>();
            doc.elements.RemoveAll(e => e == null || e.kind != ProjectElement.Logo);
            if (p.elements != null)
                foreach (var e in p.elements)
                {
                    if (e == null) continue;
                    var copy = Copy(e);
                    copy.id = Guid.NewGuid().ToString("N");
                    doc.elements.Add(copy);
                }
            doc.templateId = string.Empty;
            CaptionStyles.Touch();
            OverlayRules.Touch();
            ElementRules.Changed();
        }

        public static string CleanName(string name)
        {
            name = (name ?? string.Empty).Trim();
            if (name.Length == 0) name = "My look";
            return name.Length > MaxNameLength ? name.Substring(0, MaxNameLength) : name;
        }

        public static string ToJson(LookPresetList list) => JsonUtility.ToJson(list ?? new LookPresetList(), true);

        /// <summary>The saved list; an unreadable file gives null (the caller keeps the file and says so, never overwrites it).</summary>
        public static LookPresetList FromJson(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return new LookPresetList();
            try
            {
                var list = JsonUtility.FromJson<LookPresetList>(json);
                if (list == null) return null;
                list.presets ??= new List<LookPreset>();
                list.presets.RemoveAll(x => x == null);
                return list;
            }
            catch (ArgumentException) { return null; }
        }
    }
}
