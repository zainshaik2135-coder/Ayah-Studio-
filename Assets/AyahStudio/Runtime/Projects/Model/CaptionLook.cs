using System;
using System.Collections.Generic;

namespace AyahStudio.Projects
{
    /// <summary>The two text blocks a Quran caption draws: the Arabic words and their translation.</summary>
    public enum CaptionTarget { Arabic = 0, Translation = 1 }

    /// <summary>One style setting written by the user: a schema key and its invariant-culture value.</summary>
    [Serializable]
    public class StyleValue
    {
        public string key;
        public string value;
    }

    /// <summary>
    /// Style settings that differ from the level below (schema default, then project, then caption).
    /// A list, not a dictionary: JsonUtility. Only keys the user really set are stored.
    /// </summary>
    [Serializable]
    public class StyleOverrides
    {
        public List<StyleValue> values = new List<StyleValue>();

        public bool IsEmpty => values == null || values.Count == 0;

        public bool TryGet(string key, out string value)
        {
            if (values != null)
                for (int i = 0; i < values.Count; i++)
                    if (values[i] != null && values[i].key == key) { value = values[i].value; return true; }
            value = null;
            return false;
        }

        public void Set(string key, string value)
        {
            values ??= new List<StyleValue>();
            for (int i = 0; i < values.Count; i++)
                if (values[i] != null && values[i].key == key) { values[i].value = value; return; }
            values.Add(new StyleValue { key = key, value = value });
        }

        public bool Remove(string key)
        {
            if (values == null) return false;
            return values.RemoveAll(v => v == null || v.key == key) > 0;
        }

        public StyleOverrides Clone()
        {
            var copy = new StyleOverrides();
            if (values != null)
                foreach (var v in values)
                    if (v != null) copy.values.Add(new StyleValue { key = v.key, value = v.value });
            return copy;
        }
    }

    /// <summary>Project-wide caption look and translation choice (the "All captions" level).</summary>
    [Serializable]
    public class CaptionLook
    {
        public StyleOverrides arabic = new StyleOverrides();
        public StyleOverrides translation = new StyleOverrides();
        /// <summary>Bundled translation shown under the Arabic (quran.com resource id); 0 = none.</summary>
        public int translationId;

        public StyleOverrides For(CaptionTarget target) =>
            target == CaptionTarget.Arabic ? (arabic ??= new StyleOverrides()) : (translation ??= new StyleOverrides());

        public CaptionLook Clone() => new CaptionLook
        {
            arabic = (arabic ?? new StyleOverrides()).Clone(),
            translation = (translation ?? new StyleOverrides()).Clone(),
            translationId = translationId
        };
    }
}
