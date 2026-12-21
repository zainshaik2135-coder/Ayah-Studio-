package com.ayahstudio.decoder;

import android.util.Log;
import java.nio.ByteBuffer;

/**
 * Our FFmpeg (LGPL build, Tools/ffmpeg) through libAyahMedia.so: opens any container and decodes any
 * codec FFmpeg knows. Every caller keeps a MediaCodec path for when the library is missing.
 */
public final class AyahMedia {
    private static final String TAG = "AyahMedia";
    private static final boolean LOADED;

    static {
        boolean ok = false;
        try {
            System.loadLibrary("avutil");
            System.loadLibrary("swresample");
            System.loadLibrary("avcodec");
            System.loadLibrary("avformat");
            System.loadLibrary("AyahMedia");
            ok = true;
            Log.i(TAG, "FFmpeg " + version());
        } catch (Throwable e) {
            Log.w(TAG, "FFmpeg not available", e);
        }
        LOADED = ok;
    }

    private AyahMedia() { }

    public static boolean available() { return LOADED; }

    /** "durationUs|hasVideo|hasAudio|width|height|rotation|videoCodec|audioCodec|container", or null. */
    public static native String probe(String path);
    /** Adds [srcIn, srcOut) of the file's sound into a 48 kHz stereo float mix (direct buffer). 0 ok, 1 no sound, &lt;0 error. */
    public static native int mixAudio(String path, long srcInUs, long srcOutUs, long timelineStartUs, ByteBuffer mix, float gain);
    /** Whole sound into a 48 kHz stereo PCM16 WAV. Duration us, &lt;0 error. */
    public static native long toWav(String path, String wavOut);
    public static native float progress();
    public static native void cancel();
    public static native void resetCancel();
    public static native String error();
    public static native String version();

    // MP4 muxer with the index at the front (export). kind 0 = H.264, 1 = AAC.
    public static native long muxOpen(String path);
    public static native int muxAddTrack(long mux, int kind, int width, int height, int rate, int channels,
                                         ByteBuffer csd0, int n0, ByteBuffer csd1, int n1, long bitRate);
    public static native boolean muxStart(long mux);
    public static native boolean muxWrite(long mux, int track, ByteBuffer data, int offset, int size, long ptsUs, boolean key);
    public static native boolean muxClose(long mux, boolean finish);

    /** The export mix file (interleaved float32) -> AAC-LC packets in our own file (format: ExportAudioMix). */
    public static native boolean aacEncode(String mixPath, long frames, int rate, int channels, int bitRate, String outPath);
}
