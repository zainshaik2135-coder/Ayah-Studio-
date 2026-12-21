using System;
using System.Runtime.InteropServices;
using UnityEngine;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// Blittable mirror of AyahRequest in Tools/android-native/src/ayah_surface.cpp.
    /// Field order must stay identical (64 bytes, 8-byte aligned).
    /// </summary>
    [StructLayout(LayoutKind.Sequential)]
    internal struct AyahRequest
    {
        public int op;             // 1=ATTACH 2=DRAW 3=DETACH
        public int pad0;
        public long token;         // MediaBridge surface token
        public long targetTexId;   // destination GL texture name (RenderTexture native ptr)
        public int width;
        public int height;
        public int colorMode;
        public int update;         // DRAW: 1=consume new frame, 0=redraw cached image
        public float scaleX;       // DRAW: 1 fills the canvas, <1 letterboxes/pillarboxes
        public float scaleY;
        public long ptsUs;         // S2 prefetch tag (0 in S1)
        public int done;           // render thread writes 1 when processed
        public int status;         // 0 ok, <0 failure, 1 skipped (no cached frame yet)
    }

    /// <summary>
    /// Bindings for libAyahSurface.so plus a small pool of pinned request slots.
    /// The render thread only ever reads a slot between done==0 posting and done==1.
    /// </summary>
    internal static class AyahSurfaceNative
    {
        public const int OpAttach = 1;
        public const int OpDraw = 2;
        public const int OpDetach = 3;
        public const int OpEncAttach = 4;  // export: encoder input Surface -> EGL window surface
        public const int OpEncFrame = 5;   // export: draw an RT into it, stamp pts, swap
        public const int OpEncDetach = 6;
        /// <summary>Event id for the export ops: exactly one request per event, so each frame is drawn with its own picture.</summary>
        public const int EventExport = 1;

        [DllImport("AyahSurface")]
        private static extern IntPtr Ayah_GetRenderEventFunc();

        [DllImport("AyahSurface")]
        private static extern void Ayah_PostRequest(IntPtr request);

        [DllImport("AyahSurface")]
        public static extern void Ayah_SetColorCorrection(int mode);

        public static bool Available { get; private set; }
        public static IntPtr EventFunction { get; private set; }

        private static bool _loaded;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        private static void ResetForDomainReload()
        {
            _loaded = false;
            Available = false;
            EventFunction = IntPtr.Zero;
        }

        public static void EnsureLoaded()
        {
            if (_loaded) return;
            _loaded = true;
            try
            {
                EventFunction = Ayah_GetRenderEventFunc();
                Available = EventFunction != IntPtr.Zero;
                if (!Available)
                    Debug.LogWarning("[AyahSurface] plugin resolved but event function is null");
            }
            catch (Exception error)
            {
                Available = false;
                Debug.LogWarning("[AyahSurface] native plugin unavailable: " + error.Message);
            }
        }

        public static void Post(IntPtr request)
        {
            Ayah_PostRequest(request);
        }
    }

    /// <summary>Ring of unmanaged AyahRequest slots handed to the native plugin.</summary>
    internal sealed class AyahRequestPool : IDisposable
    {
        private readonly int SlotCount;
        private readonly IntPtr[] _slots;
        private bool _disposed;

        /// <param name="slots">Requests that may be in flight at once (4 for playback; export uses more).</param>
        public AyahRequestPool(int slots = 4)
        {
            SlotCount = Math.Max(1, slots);
            _slots = new IntPtr[SlotCount];
            int size = Marshal.SizeOf(typeof(AyahRequest));
            for (int i = 0; i < SlotCount; i++)
            {
                _slots[i] = Marshal.AllocHGlobal(size);
                var initial = new AyahRequest { done = 1 };
                Marshal.StructureToPtr(initial, _slots[i], false);
            }
        }

        /// <summary>A free slot is one the render thread finished (done != 0).</summary>
        public IntPtr Acquire()
        {
            for (int i = 0; i < SlotCount; i++)
            {
                var current = Marshal.PtrToStructure<AyahRequest>(_slots[i]);
                if (current.done != 0) return _slots[i];
            }
            return IntPtr.Zero;
        }

        public bool Post(int op, long token, long targetTexId, int width, int height,
            int update, long ptsUs, float scaleX = 1f, float scaleY = 1f) =>
            PostSlot(op, token, targetTexId, width, height, update, ptsUs, scaleX, scaleY) != IntPtr.Zero;

        /// <summary>Same as <see cref="Post"/>, returning the slot so the caller can wait for its status.</summary>
        public IntPtr PostSlot(int op, long token, long targetTexId, int width, int height,
            int update, long ptsUs, float scaleX = 1f, float scaleY = 1f)
        {
            IntPtr slot = Acquire();
            if (slot == IntPtr.Zero) return IntPtr.Zero;
            var request = new AyahRequest
            {
                op = op,
                token = token,
                targetTexId = targetTexId,
                width = width,
                height = height,
                update = update,
                scaleX = scaleX > 0f ? scaleX : 1f,
                scaleY = scaleY > 0f ? scaleY : 1f,
                ptsUs = ptsUs,
                done = 0,
                status = 0,
            };
            Marshal.StructureToPtr(request, slot, true);
            AyahSurfaceNative.Post(slot);
            return slot;
        }

        /// <summary>(done, status) of a posted slot.</summary>
        public static (bool done, int status) Read(IntPtr slot)
        {
            var r = Marshal.PtrToStructure<AyahRequest>(slot);
            return (r.done != 0, r.status);
        }

        /// <summary>True when the render thread finished every posted request.</summary>
        public bool Idle
        {
            get
            {
                for (int i = 0; i < SlotCount; i++)
                    if (_slots[i] != IntPtr.Zero && Marshal.PtrToStructure<AyahRequest>(_slots[i]).done == 0) return false;
                return true;
            }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            for (int i = 0; i < SlotCount; i++)
            {
                if (_slots[i] == IntPtr.Zero) continue;
                // The render thread may still hold a queued pointer on app teardown;
                // free only slots it has finished with and leak the rest (process exit).
                var current = Marshal.PtrToStructure<AyahRequest>(_slots[i]);
                if (current.done != 0)
                {
                    Marshal.FreeHGlobal(_slots[i]);
                    _slots[i] = IntPtr.Zero;
                }
            }
        }
    }
}
