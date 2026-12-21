using System;
using System.Collections;
using System.IO;
using System.Linq;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;
using UnityEngine.UIElements;
using AyahStudio.Projects;
using AyahStudio.Quran;
using AyahStudio.UI;

namespace AyahStudio.Tests.PlayMode
{
    /// <summary>Mushaf page fonts: downloaded per page, checked, and never drawn as wrong words.</summary>
    public sealed class PageFontTests
    {
        private string _phone, _host;
        private static string Source => Path.GetFullPath(Path.Combine(Application.dataPath, "..", "AssetSources", "page-fonts"));

        [SetUp]
        public void SetUp()
        {
            string temp = Path.Combine(Path.GetTempPath(), "AyahPageFonts-" + Guid.NewGuid().ToString("N"));
            _phone = Path.Combine(temp, "phone");
            _host = Path.Combine(temp, "host");
            Directory.CreateDirectory(Path.Combine(_host, "qpc-v2"));
        }

        [TearDown]
        public void TearDown()
        {
            PageFonts.Use(null, null);
            Directory.Delete(Path.GetDirectoryName(_phone), true);
        }

        private static string Address(string folder) => new Uri(folder + Path.DirectorySeparatorChar).AbsoluteUri;

        private static ManualCaption Kursi => new ManualCaption
            { kind = ManualCaptionKind.Words, surah = 2, ayah = 255, startWord = 0, endWord = 49 };

        private static IEnumerator Settle()
        {
            float end = Time.realtimeSinceStartup + 15f;
            do { PageFonts.Tick(0); yield return null; }
            while (PageFonts.Busy && Time.realtimeSinceStartup < end);
            PageFonts.Tick(0);
            Assert.IsFalse(PageFonts.Busy, "the downloads ended");
        }

        [UnityTest]
        public IEnumerator MissingPage_ShowsTheSameWordsInHafs_ThenArrives()
        {
            File.Copy(Path.Combine(Source, "qpc-v2", "p42.ttf"), Path.Combine(_host, "qpc-v2", "p42.ttf"));
            PageFonts.Use(_phone, Address(_host));
            int before = PageFonts.Version;
            var script = QuranText.Script(CaptionScript.QpcV2);
            var hafs = QuranText.Script(CaptionScript.Hafs).Runs(Kursi);

            var missing = script.Runs(Kursi);
            CollectionAssert.AreEqual(hafs.Select(r => r.Text), missing.Select(r => r.Text), "the verified words");
            Assert.IsTrue(missing.All(r => r.Page == -1), "all in the Hafs font");
            Assert.IsFalse(script.FontsReady(Kursi));

            yield return Settle();
            Assert.IsFalse(PageFonts.AnyFailed);
            Assert.AreEqual(before + 1, PageFonts.Version, "one redraw");
            Assert.IsTrue(script.FontsReady(Kursi));
            Assert.IsTrue(script.Runs(Kursi).All(r => r.Page == 42), "now the mushaf page");

            PageFonts.Use(_phone, ""); // later, without internet
            Assert.IsTrue(script.FontsReady(Kursi), "it stays on the phone");
        }

        [UnityTest]
        public IEnumerator WrongFile_IsRefused()
        {
            File.Copy(Path.Combine(Source, "qpc-v2", "p43.ttf"), Path.Combine(_host, "qpc-v2", "p42.ttf")); // another page
            PageFonts.Use(_phone, Address(_host));
            PageFonts.Want(CaptionScript.QpcV2, 42);
            yield return Settle();
            Assert.IsTrue(PageFonts.AnyFailed);
            Assert.IsFalse(PageFonts.Ready(CaptionScript.QpcV2, 42));
            Assert.IsFalse(File.Exists(PageFonts.PathOf(CaptionScript.QpcV2, 42)));
        }

        [Test]
        public void EveryPage_IsInTheList_AndPage1InTheApp()
        {
            foreach (var script in new[] { CaptionScript.QpcV1, CaptionScript.QpcV2 })
            {
                for (int page = 1; page <= 604; page++) Assert.IsTrue(PageFonts.Ready(script, page), script + " " + page);
                Assert.IsNotNull(Resources.Load<Font>(QuranText.FontResource(script, 1)));
            }
        }

        /// <summary>A font read from a file must give the same picture as the same font built into the app.</summary>
        [UnityTest]
        public IEnumerator FontFromFile_DrawsLikeTheBuiltInOne()
        {
            var run = QuranText.Script(CaptionScript.QpcV2).TileGlyph(1, 1, 1);
            Color32[] builtIn = null, fromFile = null, other = null;
            yield return Draw(run.Text, Resources.Load<Font>(QuranText.FontResource(CaptionScript.QpcV2, 1)), p => builtIn = p);
            yield return Draw(run.Text, new Font(PageFonts.PathOf(CaptionScript.QpcV2, 1)), p => fromFile = p);
            yield return Draw(run.Text, QuranText.FontFor(CaptionScript.QpcV2, 42), p => other = p);
            Assert.Greater(builtIn.Count(c => c.r > 128), 200, "something was drawn");
            int different = builtIn.Where((c, i) => Math.Abs(c.r - fromFile[i].r) > 2).Count();
            Assert.AreEqual(0, different, "the same picture");
            Assert.Greater(builtIn.Where((c, i) => Math.Abs(c.r - other[i].r) > 64).Count(), 200, "another page's font draws another word");
        }

        private static IEnumerator Draw(string text, Font font, Action<Color32[]> done)
        {
            var target = new RenderTexture(256, 256, 24);
            var settings = UnityEngine.Object.Instantiate(Resources.Load<PanelSettings>("AyahPanelSettings"));
            settings.targetTexture = target;
            settings.scaleMode = PanelScaleMode.ConstantPixelSize;
            settings.clearColor = true;
            settings.colorClearValue = Color.black;
            var holder = new GameObject("FontPicture");
            var document = holder.AddComponent<UIDocument>();
            document.panelSettings = settings;
            var label = new Label(text) { enableRichText = false };
            label.style.unityFontDefinition = FontDefinition.FromFont(font);
            label.style.unityTextGenerator = TextGeneratorType.Advanced;
            label.style.fontSize = 72;
            label.style.color = Color.white;
            document.rootVisualElement.Add(label);
            for (int i = 0; i < 6; i++) yield return null;
            var active = RenderTexture.active;
            RenderTexture.active = target;
            var picture = new Texture2D(256, 256, TextureFormat.RGBA32, false);
            picture.ReadPixels(new Rect(0, 0, 256, 256), 0, 0);
            RenderTexture.active = active;
            done(picture.GetPixels32());
            UnityEngine.Object.Destroy(picture);
            UnityEngine.Object.Destroy(holder);
            UnityEngine.Object.Destroy(settings);
            target.Release();
        }
    }
}
