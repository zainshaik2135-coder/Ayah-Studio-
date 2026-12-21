using NUnit.Framework;
using UnityEngine;
using UnityEngine.Rendering;
using AyahStudio.Editor;

namespace AyahStudio.Tests
{
    public class ExportTests
    {
        [TestCase(30.0, 30.0)]
        [TestCase(29.969, 30000.0 / 1001)]
        [TestCase(25.0, 25.0)]
        [TestCase(120.0, 60.0)]
        [TestCase(15.0, 30.0)]
        [TestCase(0.0, 0.0)]
        public void Rate_FollowsTheVideo(double measured, double expected) =>
            Assert.AreEqual(expected, ExportFrameRate.For(measured), 1e-9);

        [Test]
        public void Choices_HoldTheVideosOwnRateOnce()
        {
            CollectionAssert.AreEqual(new[] { 24.0, 25.0, 30.0, 60.0 }, ExportFrameRate.Choices(25));
            CollectionAssert.AreEqual(new[] { 24.0, 30.0, 60.0 }, ExportFrameRate.Choices(30));
        }

        /// <summary>The decoder hands over the top row first; exports once came out upside down.</summary>
        [Test]
        public void VideoPass_KeepsTheTopOnTop()
        {
            if (SystemInfo.graphicsDeviceType == GraphicsDeviceType.Null) Assert.Ignore("needs a GPU");
            var material = new Material(Resources.Load<Shader>("AyahExport"));
            const int n = 8;
            var y = new Texture2D(n, n, TextureFormat.R8, false, true);
            var uv = new Texture2D(n / 2, n / 2, TextureFormat.RG16, false, true);
            var luma = new byte[n * n];
            for (int i = 0; i < luma.Length; i++) luma[i] = (byte)(i < luma.Length / 2 ? 235 : 16); // white half first = on top
            var chroma = new byte[n * n / 2];
            for (int i = 0; i < chroma.Length; i++) chroma[i] = 128;
            y.SetPixelData(luma, 0); y.Apply(false);
            uv.SetPixelData(chroma, 0); uv.Apply(false);
            material.SetTexture("_YTex", y); material.SetTexture("_UVTex", uv);
            material.SetVector("_Rect", new Vector4(0, 0, 1, 1));
            material.SetFloat("_Bt709", 1f);
            var target = RenderTexture.GetTemporary(n, n, 0, RenderTextureFormat.ARGB32);
            Graphics.Blit(Texture2D.blackTexture, target, material, 0);
            var previous = RenderTexture.active;
            RenderTexture.active = target;
            var read = new Texture2D(n, n, TextureFormat.RGBA32, false);
            read.ReadPixels(new Rect(0, 0, n, n), 0, 0);
            RenderTexture.active = previous;
            RenderTexture.ReleaseTemporary(target);
            Color32 top = read.GetPixel(4, n - 1), bottom = read.GetPixel(4, 0); // GetPixel counts from the bottom
            foreach (var o in new Object[] { material, y, uv, read }) Object.DestroyImmediate(o);
            Assert.Greater(top.r, 240);
            Assert.Less(bottom.r, 15);
        }
    }
}
