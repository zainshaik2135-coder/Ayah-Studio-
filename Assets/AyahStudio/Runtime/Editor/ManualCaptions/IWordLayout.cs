namespace AyahStudio.Editor
{
    /// <summary>
    /// Word structure of the active Quran script. Each tile covers one or more canonical (Hafs)
    /// word indices; for Hafs every tile is one word. Implemented by the Quran layer.
    /// </summary>
    public interface IWordLayout
    {
        int AyahCount(int surah);
        /// <summary>Tiles of an ayah, each a contiguous ascending list of canonical word indices.</summary>
        int[][] Tiles(int surah, int ayah);
    }
}
