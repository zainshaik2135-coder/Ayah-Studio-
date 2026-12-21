using System.IO;
using System.Text;

namespace AyahStudio.Projects
{
    /// <summary>
    /// Writes files atomically: write a temp file, keep a .bak of the previous version,
    /// then replace. Prevents corruption if the app is killed mid-write.
    /// </summary>
    public static class AtomicFileWriter
    {
        public static void WriteAllText(string path, string content)
        {
            string dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);

            string tmp = path + ".tmp";
            File.WriteAllText(tmp, content, new UTF8Encoding(false));

            if (File.Exists(path))
            {
                string bak = path + ".bak";
                File.Replace(tmp, path, bak, ignoreMetadataErrors: true);
            }
            else
            {
                File.Move(tmp, path);
            }
        }
    }
}
