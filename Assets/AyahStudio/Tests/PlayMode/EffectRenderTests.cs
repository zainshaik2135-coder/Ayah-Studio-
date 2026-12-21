using System.Collections.Generic;
using System.Collections;
using System.IO;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Projects;

namespace AyahStudio.Tests.PlayMode
{
    /// <summary>The video effects on the GPU. Each also leaves its picture in UiTestArtifacts/effects.</summary>
    public class EffectRenderTests
    {
        private const int W = 360, H = 640;

        private static Color32[] Read(RenderTexture rt, string save = null)
        {
            var previous = RenderTexture.active;
            RenderTexture.active = rt;
            var read = new Texture2D(rt.width, rt.height, TextureFormat.RGBA32, false);
            read.ReadPixels(new Rect(0, 0, rt.width, rt.height), 0, 0);
            RenderTexture.active = previous;
            if (save != null)
            {
                string folder = Path.Combine(Path.GetDirectoryName(Application.dataPath), "UiTestArtifacts", "effects");
                Directory.CreateDirectory(folder);
                File.WriteAllBytes(Path.Combine(folder, save + ".png"), read.EncodeToPNG());
            }
            var pixels = read.GetPixels32();
            Object.Destroy(read);
            return pixels;
        }

        private static int Different(Color32[] a, Color32[] b)
        {
            int n = 0;
            for (int i = 0; i < a.Length; i++)
                if (Mathf.Abs(a[i].r - b[i].r) + Mathf.Abs(a[i].g - b[i].g) + Mathf.Abs(a[i].b - b[i].b) > 6) n++;
            return n;
        }

        // Alone on the picture: changes it, gives the same picture for the same time again, and moves only if it says so.
        [UnityTest]
        public IEnumerator EveryVideoEffect_Draws_AndOnlyTheTimeDecidesHow()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a GPU");
            var gpu = new OverlayProcessor();
            var source = new RenderTexture(W, H, 0, RenderTextureFormat.ARGB32);
            source.Create();
            gpu.DrawSamplePicture(source);
            var plain = Read(source, "0-source");
            Assert.AreSame(source, gpu.Process(source, new ProjectDocument(), 1), "nothing on: untouched");
            var neutral = new List<string>();
            foreach (var def in OverlayCatalog.In(EffectSection.Video))
            {
                Assert.IsTrue(gpu.Knows(def.Type), "a renderer for " + def.Type);
                var doc = new ProjectDocument();
                OverlayRules.SetEnabled(doc, def.Type, true);
                Assert.IsTrue(gpu.Active(doc), def.Type);
                Assert.AreEqual(def.Moves, gpu.Moves(doc), def.Type);
                Color32[] At(double t, string save = null) => Read(gpu.Process(source, doc, t), save);
                int changed = 0;
                Color32[] first = At(2.0, def.Type);
                // A glitch comes and goes: look through a few seconds (from the start: a fade in shows only there).
                for (double t = 0.1; t < 9.0 && changed < 200; t += 0.1) changed = Different(plain, At(t, def.Type));
                if (changed < 200) neutral.Add(def.Type);
                Assert.AreEqual(0, Different(first, At(2.0)), def.Type + ": the same time, the same picture");
                if (!def.Moves) Assert.AreEqual(0, Different(first, At(5.0)), def.Type + " stands still");
                yield return null;
            }
            // Node's own defaults leave these as they are (every correction at 0, every channel from itself).
            CollectionAssert.AreEquivalent(new[] { "nvBasicCorrection", "nvShiftChannels" }, neutral, "these do not change the picture: " + string.Join(", ", neutral));
            gpu.Dispose();
            Object.Destroy(source);
        }

        /// <summary>The glitches at fixed settings and times: pictures for Tools/effects/node-fx/compare_node.py.</summary>
        [UnityTest]
        public IEnumerator Glitches_LeaveTheirPictures_ForTheComparison()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a GPU");
            var gpu = new OverlayProcessor();
            var source = new RenderTexture(W, H, 0, RenderTextureFormat.ARGB32);
            source.Create();
            gpu.DrawSamplePicture(source);
            Read(source, "glitch-source");
            var cases = new (string name, string type, string[] values)[]
            {
                ("block", "nvGlitchBlock", new string[0]),
                ("block-strong", "nvGlitchBlock", new[] { "strength", "0.6", "rgb_shift", "0.5", "noise", "0.5" }),
                ("jump", "nvGlitchJump", new string[0]),
                ("jump-across", "nvGlitchJump", new[] { "amount", "0.4", "direction", "Horizontal" }),
                ("line", "nvGlitchLine", new string[0]),
                ("line-colour", "nvGlitchLine", new[] { "amount", "0.8", "offset", "-0.7", "rgb_shift", "1" }),
                ("line-vertical", "nvGlitchLine", new[] { "amount", "0.8", "direction", "Vertical" }),
                ("prism", "nvGlitchPrism", new string[0]),
                ("prism-strong", "nvGlitchPrism", new[] { "amplitude", "1", "direction", "30" }),
                ("wave", "nvGlitchWave", new string[0]),
                ("wave-grain", "nvGlitchWave", new[] { "type", "1" }),
                ("wave-vertical", "nvGlitchWave", new[] { "strength_x", "0.2", "strength_y", "0.8", "direction", "Vertical", "scale", "3" }),
                ("wind", "nvGlitchWind", new string[0]),
                ("wind-strong", "nvGlitchWind", new[] { "scale", "1", "samples", "20" }),
            };
            foreach (var (name, type, values) in cases)
            {
                var doc = new ProjectDocument();
                OverlayRules.SetEnabled(doc, type, true);
                for (int i = 0; i < values.Length; i += 2) Assert.IsTrue(OverlayRules.Write(doc, type, values[i], values[i + 1]), name + " " + values[i]);
                for (int k = 0; k < 4; k++) Read(gpu.Process(source, doc, GlitchTimes[k]), "glitch-" + name + "-" + k);
                OverlayRules.Write(doc, type, OverlayCatalog.OnVideo, "Off");
                Assert.IsFalse(gpu.Active(doc), name + ": meant for the captions only");
                yield return null;
            }
            gpu.Dispose();
            Object.Destroy(source);
        }
        private static readonly double[] GlitchTimes = { 0.5, 1.7, 2.9, 4.1 }; // whole 30ths

        [UnityTest]
        public IEnumerator Particles_FallDown_AndBlurKeepsThePictureUpright()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a GPU");
            var gpu = new OverlayProcessor();
            var source = new RenderTexture(W, H, 0, RenderTextureFormat.ARGB32);
            source.Create();
            var black = new ProjectDocument();
            OverlayRules.SetEnabled(black, OverlayCatalog.Snow, true);
            OverlayRules.Write(black, OverlayCatalog.Snow, OverlayCatalog.Amount, "20");
            gpu.Fit(null, Color.black, source);
            var a = Read(gpu.Process(source, black, 3.00));
            var b = Read(gpu.Process(source, black, 3.05));
            // Which vertical shift puts the second picture on the first (pixel rows run bottom to top)?
            long Match(int shift)
            {
                long sum = 0;
                for (int y = 20; y < H - 20; y++)
                    for (int x = 0; x < W; x++) sum += a[y * W + x].g * b[(y + shift) * W + x].g;
                return sum;
            }
            long down = 0, up = 0;
            for (int s = 1; s <= 6; s++) { down += Match(-s); up += Match(s); }
            Assert.Greater(down, up, "snow falls");

            gpu.DrawSamplePicture(source); // sky over dark hills
            var blur = new ProjectDocument();
            OverlayRules.SetEnabled(blur, OverlayCatalog.Blur, true);
            var plain = Read(source);
            var soft = Read(gpu.Process(source, blur, 0));
            int low = 40 * W + W / 2, high = (H - 60) * W + W / 4;
            Assert.AreEqual(plain[low].b, soft[low].b, 12);
            Assert.AreEqual(plain[high].b, soft[high].b, 12);
            gpu.Dispose();
            Object.Destroy(source);
            yield return null;
        }
    }
}
