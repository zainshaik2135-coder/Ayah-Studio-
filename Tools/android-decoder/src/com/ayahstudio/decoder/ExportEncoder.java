package com.ayahstudio.decoder;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaFormat;
import android.media.MediaMuxer;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Log;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;

/**
 * Export: H.264 (hardware MediaCodec) + the finished AAC mix, muxed into one MP4. Unity hands in each
 * finished frame as three tight planes (Y, U, V; I420, converted on the GPU). Frames are written as
 * they come, with the sound up to their time; the muxer starts once the format and the sound are known.
 */
public final class ExportEncoder {
    private static final String TAG = "AyahExport";

    private MediaCodec codec;
    private Mux muxer;
    private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    private ExportAudioMix audio;
    private int width, height, videoTrack = -1;
    private boolean started;
    private long lastPts = -1;
    private String error = "";
    private String path;
    // Surface mode: Unity's render thread draws each finished frame into the codec's input Surface (no CPU
    // copy); a drain thread moves encoded output into the muxer meanwhile.
    private android.view.Surface inputSurface;
    private long surfaceToken;
    private Thread drainer;
    private volatile boolean draining;
    private final Object codecLock = new Object();
    private volatile int frames;
    private volatile boolean finishing; // a cancelled file is closed without its index (and deleted)

    /**
     * The file writer: our FFmpeg's MP4 muxer with the index at the front ("faststart": the video starts at
     * once in players and messengers), else Android's MediaMuxer (index at the end).
     */
    static abstract class Mux {
        abstract int addTrack(MediaFormat f);
        abstract void start();
        abstract void write(int track, ByteBuffer data, MediaCodec.BufferInfo info);
        abstract void close(boolean finish);

        static Mux open(String path) throws java.io.IOException {
            if (AyahMedia.available()) {
                long h = AyahMedia.muxOpen(path);
                if (h != 0) { Log.i(TAG, "muxer: FFmpeg mp4 +faststart"); return new FfMux(h); }
                Log.w(TAG, "FFmpeg muxer refused (" + AyahMedia.error() + "): MediaMuxer");
            }
            return new AndroidMux(path);
        }
    }

    static final class AndroidMux extends Mux {
        private final MediaMuxer m;
        AndroidMux(String path) throws java.io.IOException { m = new MediaMuxer(path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4); }
        int addTrack(MediaFormat f) { return m.addTrack(f); }
        void start() { m.start(); }
        void write(int t, ByteBuffer d, MediaCodec.BufferInfo i) { m.writeSampleData(t, d, i); }
        void close(boolean finish) { try { if (finish) m.stop(); } finally { m.release(); } }
    }

    static final class FfMux extends Mux {
        private long h;
        private ByteBuffer scratch = ByteBuffer.allocateDirect(1 << 16);
        FfMux(long handle) { h = handle; }

        private static ByteBuffer direct(ByteBuffer b) {
            if (b == null) return null;
            ByteBuffer src = b.duplicate();
            src.position(0);
            ByteBuffer d = ByteBuffer.allocateDirect(src.remaining());
            d.put(src);
            d.flip();
            return d;
        }

        int addTrack(MediaFormat f) {
            String mime = f.getString(MediaFormat.KEY_MIME);
            boolean audio = mime != null && mime.startsWith("audio/");
            ByteBuffer c0 = direct(f.containsKey("csd-0") ? f.getByteBuffer("csd-0") : null);
            ByteBuffer c1 = direct(f.containsKey("csd-1") ? f.getByteBuffer("csd-1") : null);
            int t = AyahMedia.muxAddTrack(h, audio ? 1 : 0,
                audio ? 0 : f.getInteger(MediaFormat.KEY_WIDTH), audio ? 0 : f.getInteger(MediaFormat.KEY_HEIGHT),
                audio ? f.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 0, audio ? f.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 0,
                c0, c0 == null ? 0 : c0.remaining(), c1, c1 == null ? 0 : c1.remaining(),
                f.containsKey(MediaFormat.KEY_BIT_RATE) ? f.getInteger(MediaFormat.KEY_BIT_RATE) : 0);
            if (t < 0) throw new IllegalStateException("mux track: " + AyahMedia.error());
            return t;
        }

        void start() { if (!AyahMedia.muxStart(h)) throw new IllegalStateException("mux start: " + AyahMedia.error()); }

        void write(int t, ByteBuffer d, MediaCodec.BufferInfo i) {
            ByteBuffer buf = d;
            int offset = d.position();
            if (!d.isDirect()) {
                if (scratch.capacity() < i.size) scratch = ByteBuffer.allocateDirect(i.size + (1 << 16));
                scratch.clear();
                ByteBuffer src = d.duplicate();
                src.limit(src.position() + i.size);
                scratch.put(src);
                buf = scratch;
                offset = 0;
            }
            boolean key = (i.flags & MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0;
            if (!AyahMedia.muxWrite(h, t, buf, offset, i.size, i.presentationTimeUs, key))
                throw new IllegalStateException("mux write: " + AyahMedia.error());
        }

        void close(boolean finish) {
            long handle = h;
            h = 0;
            if (handle != 0 && !AyahMedia.muxClose(handle, finish) && finish)
                throw new IllegalStateException("mux close: " + AyahMedia.error());
        }
    }

    public String error() { return error; }
    public long surfaceToken() { return surfaceToken; }
    public int encodedFrames() { return frames; }

    /**
     * Starts the encoder with a Surface input (the fast path). Returns the token the native plugin resolves
     * the Surface by, or 0 when this phone's encoder refuses (then use {@link #start}).
     */
    public long startSurface(String outputPath, int w, int h, int fps, int bitRate, ExportAudioMix mix) {
        try {
            path = outputPath;
            width = w; height = h;
            audio = mix != null && mix.willMix() ? mix : null;
            MediaFormat f = videoFormat(w, h, fps, bitRate);
            f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            configureFast(f, w, h, fps);
            inputSurface = codec.createInputSurface();
            codec.start();
            muxer = Mux.open(outputPath);
            surfaceToken = MediaBridge.registerEncoderSurface(inputSurface);
            draining = true;
            drainer = new Thread(new Runnable() {
                @Override public void run() {
                    try {
                        while (draining) synchronized (codecLock) { if (codec != null) drainSome(10000); }
                    } catch (Throwable e) {
                        error = String.valueOf(e);
                        Log.w(TAG, "drain failed", e);
                    }
                }
            }, "AyahExportDrain");
            drainer.start();
            Log.i(TAG, "encoder surface mode " + w + "x" + h + " " + fps + " fps " + bitRate + " bps");
            return surfaceToken;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "surface encoder start failed", e);
            release();
            return 0;
        }
    }

    /** Surface mode: ends the stream after Unity's last frame was swapped in, then closes the file. */
    public boolean finishSurface() {
        finishing = true;
        try {
            draining = false;
            if (drainer != null) drainer.join(5000);
            synchronized (codecLock) {
                codec.signalEndOfInputStream();
                drain(true);
                tryStartMuxer(true); // the sound may still be mixing
                if (started) writeSound(Long.MAX_VALUE);
            }
            boolean ok = started && frames > 0;
            Log.i(TAG, "encoder surface finished: " + frames + " frames");
            release();
            return ok;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "finish failed", e);
            release();
            return false;
        }
    }

    /**
     * Full clock + High profile. Measured on the STK at 1080p: 53 fps without the operating rate, 102 with it and
     * the same output byte count; High profile = 12% smaller at the same quality. Refused: the plain format.
     */
    private void configureFast(MediaFormat f, int w, int h, int fps) throws java.io.IOException {
        codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
        boolean big = (long) w * h * fps > 1920L * 1088 * 30;
        f.setInteger(MediaFormat.KEY_PRIORITY, 1);
        f.setInteger(MediaFormat.KEY_OPERATING_RATE, 240);
        f.setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileHigh);
        f.setInteger(MediaFormat.KEY_LEVEL, big ? MediaCodecInfo.CodecProfileLevel.AVCLevel42 : MediaCodecInfo.CodecProfileLevel.AVCLevel41);
        try {
            codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        } catch (Exception e) {
            Log.w(TAG, "fast encoder setup refused, plain one used: " + e);
            codec.release();
            MediaFormat plain = videoFormat(w, h, fps, f.getInteger(MediaFormat.KEY_BIT_RATE));
            plain.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
            codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
            codec.configure(plain, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
        }
    }

    private static MediaFormat videoFormat(int w, int h, int fps, int bitRate) {
        MediaFormat f = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h);
        f.setInteger(MediaFormat.KEY_BIT_RATE, bitRate);
        f.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
        f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
        // No B-frames: decode order = presentation order (the muxer writes dts = pts).
        if (Build.VERSION.SDK_INT >= 29) f.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
        if (Build.VERSION.SDK_INT >= 24) {
            // HD is BT.709 (what players assume); the encoder converts the RGB surface with these.
            f.setInteger(MediaFormat.KEY_COLOR_STANDARD, MediaFormat.COLOR_STANDARD_BT709);
            f.setInteger(MediaFormat.KEY_COLOR_RANGE, MediaFormat.COLOR_RANGE_LIMITED);
            f.setInteger(MediaFormat.KEY_COLOR_TRANSFER, MediaFormat.COLOR_TRANSFER_SDR_VIDEO);
        }
        return f;
    }

    public boolean start(String outputPath, int w, int h, int fps, int bitRate, ExportAudioMix mix) {
        try {
            path = outputPath;
            width = w; height = h;
            audio = mix != null && mix.willMix() ? mix : null;
            MediaFormat f = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, w, h);
            f.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
            f.setInteger(MediaFormat.KEY_BIT_RATE, bitRate);
            f.setInteger(MediaFormat.KEY_FRAME_RATE, fps);
            f.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1);
            if (Build.VERSION.SDK_INT >= 29) f.setInteger(MediaFormat.KEY_MAX_B_FRAMES, 0);
            codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC);
            codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();
            muxer = Mux.open(outputPath);
            return true;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "encoder start failed", e);
            release();
            return false;
        }
    }

    /** One finished frame, tight NV12 (Y plane, interleaved UV plane). False on an encoder failure. */
    public boolean encode(ByteBuffer y, ByteBuffer uv, long ptsUs) {
        try {
            int index = -1;
            for (int tries = 0; index < 0 && tries < 500; tries++) {
                index = codec.dequeueInputBuffer(2000);
                if (index < 0) drain(false);
            }
            if (index < 0) { error = "encoder stalled"; return false; }
            Image image = codec.getInputImage(index);
            int size = width * height * 3 / 2;
            if (image != null) {
                Image.Plane[] p = image.getPlanes();
                rows(y, p[0].getBuffer(), p[0].getRowStride(), width, height);
                if (p[1].getPixelStride() == 2 && p[2].getPixelStride() == 2 && nv12Input()) {
                    rows(uv, p[1].getBuffer(), p[1].getRowStride(), width, height / 2);
                    ByteBuffer v = p[2].getBuffer();
                    int last = (height / 2 - 1) * p[2].getRowStride() + (width / 2 - 1) * 2;
                    if (last < v.limit()) v.put(last, uv.get(width * (height / 2) - 1));
                } else {
                    ByteBuffer u = p[1].getBuffer(), v = p[2].getBuffer();
                    int us = p[1].getPixelStride(), vs = p[2].getPixelStride();
                    for (int yy = 0; yy < height / 2; yy++)
                        for (int x = 0; x < width / 2; x++) {
                            u.put(yy * p[1].getRowStride() + x * us, uv.get(yy * width + 2 * x));
                            v.put(yy * p[2].getRowStride() + x * vs, uv.get(yy * width + 2 * x + 1));
                        }
                }
            } else {
                ByteBuffer in = codec.getInputBuffer(index);
                in.clear();
                y.clear(); uv.clear();
                in.put(y); in.put(uv); // the codec asked for NV12 (it said so in its log on this phone)
                size = in.position();
            }
            codec.queueInputBuffer(index, 0, size, ptsUs, 0);
            lastPts = ptsUs;
            drain(false);
            return true;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "encode failed", e);
            return false;
        }
    }

    private int nv12;

    private boolean nv12Input() {
        if (nv12 == 0) {
            MediaFormat f = codec.getInputFormat();
            int color = f.containsKey(MediaFormat.KEY_COLOR_FORMAT) ? f.getInteger(MediaFormat.KEY_COLOR_FORMAT) : 0;
            nv12 = color == MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Planar ? -1 : 1;
        }
        return nv12 > 0;
    }

    private byte[] row = new byte[8192];

    /** Tight rows of {@code w} bytes into a plane with its own stride (its buffer may end short on the last row). */
    private void rows(ByteBuffer src, ByteBuffer dst, int stride, int w, int h) {
        if (row.length < w) row = new byte[w];
        for (int yy = 0; yy < h; yy++) {
            int at = yy * stride, n = Math.min(w, dst.limit() - at);
            if (n <= 0) break;
            src.position(yy * w);
            src.get(row, 0, n);
            dst.position(at);
            dst.put(row, 0, n);
        }
    }

    /** One output wait (drain thread): writes whatever the encoder has ready. */
    private void drainSome(long timeoutUs) {
        int index = codec.dequeueOutputBuffer(info, timeoutUs);
        if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { startMuxer(codec.getOutputFormat()); return; }
        if (index < 0) return;
        write(index);
    }

    private void write(int index) {
        ByteBuffer out = codec.getOutputBuffer(index);
        if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) info.size = 0;
        if (info.size > 0 && out != null) {
            out.position(info.offset);
            out.limit(info.offset + info.size);
            tryStartMuxer(false);
            if (started) writeVideo(out, info);
            else {
                // The sound is still being mixed (it runs alongside the frames): keep the video in memory
                // until the muxer can start. Past the cap, wait for the mix instead of growing.
                if (pendingBytes + info.size > PENDING_CAP) { tryStartMuxer(true); writeVideo(out, info); }
                else {
                    ExportAudioMix.Sample p = new ExportAudioMix.Sample();
                    p.data = new byte[info.size];
                    out.get(p.data);
                    p.pts = info.presentationTimeUs;
                    p.flags = info.flags;
                    pending.add(p);
                    pendingBytes += info.size;
                }
            }
            frames++;
        }
        codec.releaseOutputBuffer(index, false);
    }

    private static final long PENDING_CAP = 96L << 20;
    private final java.util.ArrayList<ExportAudioMix.Sample> pending = new java.util.ArrayList<>();
    private long pendingBytes;
    private MediaFormat videoOutFormat;

    private void drain(boolean end) {
        int idle = 0;
        while (true) {
            int index = codec.dequeueOutputBuffer(info, end ? 10000 : 0);
            if (index == MediaCodec.INFO_TRY_AGAIN_LATER) {
                if (!end || ++idle > 300) return;
                continue;
            }
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { startMuxer(codec.getOutputFormat()); continue; }
            if (index < 0) continue;
            boolean eos = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
            write(index);
            if (eos) return;
        }
    }

    private void startMuxer(MediaFormat videoFormat) {
        videoOutFormat = videoFormat;
        tryStartMuxer(false);
    }

    /**
     * Starts the muxer once the video format is known AND the sound mix is finished (it runs on its own
     * thread while the frames render): then the video kept meanwhile goes in. {@code wait}: block
     * until the mix ends (the memory cap, or the end of the file).
     */
    private void tryStartMuxer(boolean wait) {
        if (started || videoOutFormat == null) return;
        if (audio != null && !audio.done()) {
            if (!wait) return;
            while (!audio.done()) { try { Thread.sleep(10); } catch (InterruptedException e) { return; } }
        }
        videoTrack = muxer.addTrack(videoOutFormat);
        boolean withAudio = audio != null && audio.hasAudio() && (audio.error() == null || audio.error().isEmpty());
        audioTrack = withAudio ? muxer.addTrack(audio.format) : -1;
        muxer.start();
        started = true;
        MediaCodec.BufferInfo v = new MediaCodec.BufferInfo();
        for (ExportAudioMix.Sample p : pending) {
            v.set(0, p.data.length, p.pts, p.flags);
            writeVideo(ByteBuffer.wrap(p.data), v);
        }
        pending.clear();
        pendingBytes = 0;
        Log.i(TAG, "muxer started" + (audioTrack >= 0 ? " with sound" : " without sound"));
    }

    private int audioTrack = -1, audioNext;

    /**
     * Sound and video lie side by side in the file. The whole sound used to come first: a player then has to
     * read two far-apart places at once, which stutters.
     */
    private void writeVideo(ByteBuffer data, MediaCodec.BufferInfo i) {
        writeSound(i.presentationTimeUs);
        muxer.write(videoTrack, data, i);
    }

    private void writeSound(long untilUs) {
        if (audioTrack < 0) return;
        MediaCodec.BufferInfo a = new MediaCodec.BufferInfo();
        while (audioNext < audio.encoded.size()) {
            ExportAudioMix.Sample s = audio.encoded.get(audioNext);
            if (s.pts > untilUs) return;
            a.set(0, s.data.length, s.pts, s.flags);
            muxer.write(audioTrack, ByteBuffer.wrap(s.data), a);
            audioNext++;
        }
    }

    /** Ends the stream and closes the file. False when nothing could be written. */
    public boolean finish() {
        finishing = true;
        try {
            int index = codec.dequeueInputBuffer(500000);
            if (index >= 0) codec.queueInputBuffer(index, 0, 0, lastPts + 1, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            drain(true);
            tryStartMuxer(true);
            if (started) writeSound(Long.MAX_VALUE);
            boolean ok = started;
            release();
            return ok;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "finish failed", e);
            release();
            return false;
        }
    }

    public void cancel() {
        draining = false;
        try { if (drainer != null) drainer.join(2000); } catch (InterruptedException ignored) { }
        release();
        if (path != null) new File(path).delete();
    }

    private void release() {
        MediaBridge.unregisterEncoderSurface(surfaceToken);
        surfaceToken = 0;
        try { if (codec != null) { codec.stop(); codec.release(); } } catch (Exception ignored) { }
        try { if (inputSurface != null) inputSurface.release(); } catch (Exception ignored) { }
        inputSurface = null;
        try { if (muxer != null) muxer.close(started && finishing); } catch (Exception ignored) { }
        codec = null;
        muxer = null;
        started = false;
    }

    /**
     * Copies the finished file into the phone's gallery (Movies/AyahStudio). Android 10+: MediaStore, no
     * permission. Older Android: returns "" and the file stays where it is (the caller says where).
     */
    public static String saveToGallery(Activity activity, String file, String displayName) {
        if (Build.VERSION.SDK_INT < 29) return "";
        ContentResolver resolver = activity.getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Video.Media.DISPLAY_NAME, displayName);
        values.put(MediaStore.Video.Media.MIME_TYPE, "video/mp4");
        values.put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/AyahStudio");
        values.put(MediaStore.Video.Media.IS_PENDING, 1);
        // Gallery apps sort by these: without them a new export can land far down the album.
        long now = System.currentTimeMillis();
        values.put(MediaStore.Video.Media.DATE_TAKEN, now);
        values.put(MediaStore.Video.Media.DATE_ADDED, now / 1000);
        values.put(MediaStore.Video.Media.DATE_MODIFIED, now / 1000);
        Uri uri = null;
        try {
            uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) return "";
            try (InputStream in = new FileInputStream(file); OutputStream out = resolver.openOutputStream(uri)) {
                byte[] buf = new byte[1 << 20];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            values.clear();
            values.put(MediaStore.Video.Media.IS_PENDING, 0);
            resolver.update(uri, values, null, null);
            return Environment.DIRECTORY_MOVIES + "/AyahStudio/" + displayName;
        } catch (Exception e) {
            Log.w(TAG, "gallery save failed", e);
            if (uri != null) try { resolver.delete(uri, null, null); } catch (Exception ignored) { }
            return "";
        }
    }
}
