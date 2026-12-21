using System;
using System.Collections.Generic;
using AyahStudio.Core;

namespace AyahStudio.Projects
{
    [Serializable]
    public class ProjectIndexEntry
    {
        public string id;
        public string name;
        public AspectRatio aspectRatio;
        public long updatedAtUnixMs;
    }

    /// <summary>Lightweight index for fast recent-project listing without reading documents.</summary>
    [Serializable]
    public class ProjectIndex
    {
        public int schemaVersion = 1;
        public List<ProjectIndexEntry> projects = new List<ProjectIndexEntry>();
    }
}
