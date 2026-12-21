using NUnit.Framework;
using UnityEngine;
using UnityEngine.Rendering;

namespace AyahStudio.Tests
{
    /// <summary>The last glow pass (preview and export share it), run on the GPU over a fading glow.</summary>
    public class TextGlowShaderTests
    {
        private static Color32[] Composite(Color tint)
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a GPU");
            var shader = Resources.Load<Shader>("AyahTextGlow");
            Assert.IsTrue(shader != null && shader.isSupported);
            var material = new Material(shader);
            const int n = 256;
            var light = new Texture2D(n, 1, TextureFormat.RGBAFloat, false, true) { wrapMode = TextureWrapMode.Clamp };
            for (int x = 0; x < n; x++)
            {
                float v = x / (n - 1f);
                var c = tint.linear * (v * v);
                light.SetPixel(x, 0, new Color(c.r, c.g, c.b, v * v));
            }
            light.Apply(false);
            material.SetVector("_BaseRect", new Vector4(2f, 2f, 1f, 1f));
            material.SetTexture("_BaseTex", Texture2D.blackTexture);
            var clear = new Texture2D(1, 1, TextureFormat.RGBA32, false);
            clear.SetPixel(0, 0, Color.clear);
            clear.Apply(false);
            material.SetTexture("_TextTex", clear);
            material.SetTexture("_PlainTex", clear);
            material.SetVector("_BackColor", Color.black);
            material.SetVector("_Texel", new Vector4(1f / n, 1f));
            material.SetFloat("_Spread", 0.5f);
            material.SetFloat("_Intensity", 1f);
            var target = RenderTexture.GetTemporary(n, 1, 0, RenderTextureFormat.ARGB32);
            Graphics.Blit(light, target, material, 4);
            var previous = RenderTexture.active;
            RenderTexture.active = target;
            var read = new Texture2D(n, 1, TextureFormat.RGBA32, false);
            read.ReadPixels(new Rect(0, 0, n, 1), 0, 0);
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            var pixels = read.GetPixels32();
            foreach (var o in new Object[] { material, light, clear, read }) Object.DestroyImmediate(o);
            return pixels;
        }

        [Test]
        public void AlmostWhiteGlow_FadesWithoutColouredRings()
        {
            // The glow colour of the export that showed pink and olive rings.
            var pixels = Composite(new Color32(0xF8, 0xF5, 0xF5, 255));
            Assert.Greater(pixels[255].g, 200, "the glow is there");
            foreach (var p in pixels) Assert.IsTrue(p.r == p.g && p.g == p.b, p.ToString());
        }

        [Test]
        public void ColouredGlow_KeepsItsColour()
        {
            var pixels = Composite(new Color32(0xFF, 0xD9, 0x73, 255));
            Assert.AreEqual(0xFF, pixels[255].r, 4);
            Assert.AreEqual(0xD9, pixels[255].g, 4);
            Assert.AreEqual(0x73, pixels[255].b, 4);
        }

        /// <summary>Export keeps the finished text layer while a caption stands still: not one value may change.</summary>
        [Test]
        public void KeptLayer_GivesExactlyTheSamePicture()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a GPU");
            if (!SystemInfo.SupportsRenderTextureFormat(RenderTextureFormat.ARGBFloat)) Assert.Ignore("nothing is kept here");
            const int w = 640, h = 360;
            var material = new Material(Resources.Load<Shader>("AyahTextGlow"));
            var random = new System.Random(7);
            Texture2D Noise(int tw, int th, TextureFormat format, bool premultiplied, float gain)
            {
                var t = new Texture2D(tw, th, format, false, true) { wrapMode = TextureWrapMode.Clamp };
                var px = new Color[tw * th];
                for (int i = 0; i < px.Length; i++)
                {
                    float a = random.Next(3) == 0 ? 0f : (float)random.NextDouble(), k = premultiplied ? a * gain : 1f;
                    px[i] = new Color((float)random.NextDouble() * k, (float)random.NextDouble() * k, (float)random.NextDouble() * k, a);
                }
                t.SetPixels(px);
                t.Apply(false);
                return t;
            }
            Texture2D video = Noise(w, h, TextureFormat.RGBA32, false, 1f), text = Noise(w, h, TextureFormat.RGBAHalf, true, 1f);
            Texture2D plain = Noise(w, h, TextureFormat.RGBAHalf, true, 1f), light = Noise(w / 2, h / 2, TextureFormat.RGBAHalf, true, 2f);
            material.SetVector("_BaseRect", new Vector4(0f, 0f, 1f, 1f));
            material.SetTexture("_BaseTex", video);
            material.SetTexture("_TextTex", text);
            material.SetTexture("_PlainTex", plain);
            material.SetVector("_BackColor", Color.black);
            material.SetVector("_Texel", new Vector4(2f / w, 2f / h));
            material.SetFloat("_Spread", 0.83f);
            material.SetFloat("_Intensity", 0.6f);
            Color32[] Read(RenderTexture rt)
            {
                var previous = RenderTexture.active;
                RenderTexture.active = rt;
                var read = new Texture2D(w, h, TextureFormat.RGBA32, false);
                read.ReadPixels(new Rect(0, 0, w, h), 0, 0);
                RenderTexture.active = previous;
                var pixels = read.GetPixels32();
                Object.DestroyImmediate(read);
                return pixels;
            }
            var target = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32);
            var layer = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGBFloat, RenderTextureReadWrite.Linear);
            layer.filterMode = FilterMode.Point;
            Graphics.Blit(light, target, material, 4);
            var direct = Read(target);
            Graphics.Blit(light, layer, material, 5);
            material.SetTexture("_LayerTex", layer);
            Graphics.Blit(Texture2D.blackTexture, target, material, 6);
            var kept = Read(target);
            RenderTexture.ReleaseTemporary(target);
            RenderTexture.ReleaseTemporary(layer);
            foreach (var o in new Object[] { material, video, text, plain, light }) Object.DestroyImmediate(o);
            int different = 0;
            for (int i = 0; i < direct.Length; i++) if (!direct[i].Equals(kept[i])) different++;
            Assert.AreEqual(0, different, "pixels that differ");
        }
    }
}
