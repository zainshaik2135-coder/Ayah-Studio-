using System;
using UnityEngine;

namespace AyahStudio.Projects
{
    /// <summary>
    /// Caption styling. Phase 1 stores a minimal default; Phase 5 expands this into the
    /// full styling system. Kept here so the project document schema is stable.
    /// </summary>
    [Serializable]
    public class CaptionStyle
    {
        public float fontSize = 0.06f;   // canvas-relative fraction of canvas height
        public Color textColor = Color.white;
    }

    /// <summary>
    /// A timed Quran caption. Stores only the reference (surah + ayah range), never a copy
    /// of the Quran text, so dataset corrections propagate to every caption automatically.
    /// Timing is manual in Phase 4; automatic segmentation arrives in Phase 7.
    /// </summary>
    [Serializable]
    public class CaptionSegment
    {
        public string id;
        public int surah;
        public int startAyah;
        public int endAyah;
        public double timelineStart;
        public double timelineEnd;
        /// <summary>Sub-layer row under the media track (0 = first row), shared with audio clips.</summary>
        public int layerIndex;
        public bool hasStyleOverride;
        public CaptionStyle styleOverride;

        public double Duration => Math.Max(0.0, timelineEnd - timelineStart);
    }
}
