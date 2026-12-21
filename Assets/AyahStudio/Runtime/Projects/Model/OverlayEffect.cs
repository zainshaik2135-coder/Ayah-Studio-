using System;
using System.Collections.Generic;

namespace AyahStudio.Projects
{
    /// <summary>
    /// One picture overlay on the project (e.g. "glow"): a GPU effect drawn over the video. Only the
    /// settings the user changed are stored (<see cref="values"/>, same key/value form as caption styles);
    /// the rest come from the overlay type's defaults. A new overlay type needs no model change.
    /// </summary>
    [Serializable]
    public class OverlayEffect
    {
        /// <summary>Overlay type id from the catalog (e.g. "glow").</summary>
        public string type;
        public bool enabled = true;
        public StyleOverrides values = new StyleOverrides();

        public OverlayEffect Clone() => new OverlayEffect
        {
            type = type, enabled = enabled, values = (values ?? new StyleOverrides()).Clone()
        };
    }
}
