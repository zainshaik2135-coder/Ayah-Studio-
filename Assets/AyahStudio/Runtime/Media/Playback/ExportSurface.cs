using System;
using UnityEngine;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// Export fast path: the hardware encoder's input Surface, drawn into on Unity's render thread (native
    /// plugin ops 4-6). Each finished frame goes from its RenderTexture straight into the encoder: no GPU
    /// readback, no CPU colour conversion, no copies. Posting never waits for the GPU; at most a few frames
    /// are in flight (the request pool), which is the back-pressure.
    /// </summary>
    public sealed class ExportSurface : IDisposable
    {
        private readonly AyahRequestPool _pool = new AyahRequestPool(8); // frames in flight
        private readonly int _width, _height;
        private long _token;
        private bool _attached;

        public string Failure { get; private set; }

        public ExportSurface(int width, int height)
        {
            _width = width;
            _height = height;
        }

        /// <summary>Starts attaching the encoder Surface (token from Java). Poll <see cref="AttachDone"/>.</summary>
        public bool BeginAttach(long token)
        {
            AyahSurfaceNative.EnsureLoaded();
            if (!AyahSurfaceNative.Available || token == 0) { Failure = "native plugin unavailable"; return false; }
            _token = token;
            _attachSlot = _pool.PostSlot(AyahSurfaceNative.OpEncAttach, token, 0, _width, _height, 0, 0);
            if (_attachSlot == IntPtr.Zero) { Failure = "no request slot"; return false; }
            GL.IssuePluginEvent(AyahSurfaceNative.EventFunction, AyahSurfaceNative.EventExport);
            return true;
        }

        private IntPtr _attachSlot;

        /// <summary>null while pending; true attached; false failed (see <see cref="Failure"/>).</summary>
        public bool? AttachDone
        {
            get
            {
                if (_attachSlot == IntPtr.Zero) return false;
                var (done, status) = AyahRequestPool.Read(_attachSlot);
                if (!done) return null;
                _attached = status == 0;
                if (!_attached) Failure = "encoder surface attach failed (" + status + ")";
                return _attached;
            }
        }

        /// <summary>
        /// Queues one frame: <paramref name="texture"/>'s GL name (cache it: reading it stalls the render
        /// thread) drawn into the encoder with presentation time <paramref name="ptsUs"/>. False when every
        /// slot is still in flight: yield a frame and retry.
        /// </summary>
        public bool TryFrame(IntPtr texture, long ptsUs, bool flipY)
        {
            if (!_attached) return false;
            IntPtr slot = _pool.PostSlot(AyahSurfaceNative.OpEncFrame, _token, texture.ToInt64(), _width, _height, 0, ptsUs,
                1f, flipY ? -1f : 1f);
            if (slot == IntPtr.Zero) return false;
            GL.IssuePluginEvent(AyahSurfaceNative.EventFunction, AyahSurfaceNative.EventExport);
            return true;
        }

        /// <summary>True when the render thread has handled every queued frame.</summary>
        public bool Idle => _pool.Idle;

        /// <summary>Releases the EGL surface on the render thread (the encoder must still be alive).</summary>
        public void Detach()
        {
            if (!_attached) return;
            _attached = false;
            if (_pool.PostSlot(AyahSurfaceNative.OpEncDetach, _token, 0, 0, 0, 0, 0) != IntPtr.Zero)
                GL.IssuePluginEvent(AyahSurfaceNative.EventFunction, AyahSurfaceNative.EventExport);
        }

        public void Dispose()
        {
            Detach();
            _pool.Dispose();
        }
    }
}
