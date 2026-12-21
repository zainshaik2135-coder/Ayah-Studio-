package com.ayahstudio.decoder;

import android.graphics.Rect;
import android.media.Image;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Export: decodes one video file frame by frame (no clock, no surface) into a tight NV12 buffer
 * (Y w*h, then interleaved UV (w/2)*(h/2) pairs) that Unity uploads as an R8 and an RG16 texture. Called from the
 * Unity main thread: {@link #start} takes the times of every frame the export will ask for, a thread decodes
 * them ahead into a few buffers, {@link #next} hands them out in that order. {@link #frameAt} decodes forward
 * to the frame that covers a time and only seeks when the time jumps back or far ahead.
 */
public final class ExportVideoDecoder {
    private static final String TAG = "AyahExport";
    private static final long TIMEOUT_US = 2000;

    private MediaExtractor extractor;
    private MediaCodec codec;
    private final MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
    private ByteBuffer frame;
    private int width, height, rotation;
    private long framePts = -1;
    private boolean inputDone, outputDone;
    private String error = "";

    public boolean open(String path) {
        try {
            extractor = new MediaExtractor();
            extractor.setDataSource(path);
            int track = -1;
            MediaFormat format = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("video/")) { track = i; format = f; break; }
            }
            if (track < 0) { error = "no video track"; return false; }
            extractor.selectTrack(track);
            width = format.getInteger(MediaFormat.KEY_WIDTH);
            height = format.getInteger(MediaFormat.KEY_HEIGHT);
            rotation = format.containsKey("rotation-degrees") ? format.getInteger("rotation-degrees") : 0;
            readColour(format);
            format.setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Flexible);
            codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            codec.configure(format, null, null, 0);
            codec.start();
            allocate(width, height);
            return true;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "decoder open failed: " + e);
            close();
            return false;
        }
    }

    private void allocate(int w, int h) {
        width = w & ~1;
        height = h & ~1;
        int size = width * height + 2 * (width / 2) * (height / 2);
        if (frame == null || frame.capacity() != size)
            frame = ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder());
    }

    public int width() { return width; }
    public int height() { return height; }
    public int rotation() { return rotation; }
    private int standard;
    private boolean fullRange;
    /** The file's colour matrix: 709, 601, or 0 when it says nothing. */
    public int colourStandard() { return standard; }
    public boolean fullRange() { return fullRange; }

    private void readColour(MediaFormat f) {
        if (android.os.Build.VERSION.SDK_INT < 24) return;
        int s = f.containsKey(MediaFormat.KEY_COLOR_STANDARD) ? f.getInteger(MediaFormat.KEY_COLOR_STANDARD) : 0;
        if (s == MediaFormat.COLOR_STANDARD_BT709) standard = 709;
        else if (s == MediaFormat.COLOR_STANDARD_BT601_PAL || s == MediaFormat.COLOR_STANDARD_BT601_NTSC) standard = 601;
        if (f.containsKey(MediaFormat.KEY_COLOR_RANGE))
            fullRange = f.getInteger(MediaFormat.KEY_COLOR_RANGE) == MediaFormat.COLOR_RANGE_FULL;
    }

    public String error() { return error; }

    /** The file's real frame rate, from the times of its first frames (29.97 is not 30). 0 = unknown. */
    public static double frameRate(String path) {
        MediaExtractor x = new MediaExtractor();
        try {
            x.setDataSource(path);
            for (int i = 0; i < x.getTrackCount(); i++) {
                String mime = x.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("video/")) continue;
                x.selectTrack(i);
                long[] times = new long[300];
                int n = 0;
                while (n < times.length && x.getSampleTime() >= 0) { times[n++] = x.getSampleTime(); x.advance(); }
                if (n < 3) return 0;
                java.util.Arrays.sort(times, 0, n); // stored in decode order
                long[] steps = new long[n - 1];
                for (int k = 1; k < n; k++) steps[k - 1] = times[k] - times[k - 1];
                long[] sorted = steps.clone();
                java.util.Arrays.sort(sorted);
                long median = sorted[sorted.length / 2], sum = 0;
                int used = 0;
                for (long s : steps) if (s > 0 && s < median * 3 / 2) { sum += s; used++; } // gaps left out
                return used == 0 || sum == 0 ? 0 : used * 1000000.0 / sum;
            }
            return 0;
        } catch (Exception e) {
            Log.w(TAG, "frame rate unknown: " + e);
            return 0;
        } finally {
            x.release();
        }
    }

    // ---------------------------------------------------------------- decoding ahead
    private static final int AHEAD = 4; // buffers, the one Unity is reading included

    private static final class Result {
        ByteBuffer data; // null: nothing could be decoded for this time
        int width, height;
        boolean repeat;  // the same picture as the time before
    }

    private final ArrayBlockingQueue<Result> ready = new ArrayBlockingQueue<>(64);
    private final ArrayBlockingQueue<ByteBuffer> free = new ArrayBlockingQueue<>(AHEAD + 1);
    private Thread worker;
    private volatile boolean stopped;
    private Result shown;
    private int copies; // pictures copied so far: unchanged = the buffer still holds the last one

    /** Decodes the pictures for these times, in this order, ahead of {@link #next}. */
    public void start(final long[] targetsUs, final long toleranceUs) {
        for (int i = 0; i < AHEAD - 1; i++) free.add(ByteBuffer.allocateDirect(0));
        worker = new Thread(new Runnable() {
            @Override public void run() {
                try { ahead(targetsUs, toleranceUs); }
                catch (InterruptedException ignored) { }
                catch (Throwable e) {
                    error = String.valueOf(e);
                    Log.w(TAG, "decode thread failed", e);
                    failed = true;
                }
            }
        }, "AyahExportDecode");
        worker.start();
    }

    private volatile boolean failed;

    private void ahead(long[] targets, long tolerance) throws InterruptedException {
        int published = 0;
        for (long target : targets) {
            if (stopped) return;
            boolean ok = frameAt(target, tolerance);
            Result r = new Result();
            if (ok) {
                r.repeat = copies == published;
                published = copies;
                if (!r.repeat) {
                    r.data = frame;
                    r.width = width;
                    r.height = height;
                }
            }
            ready.put(r);
            if (r.data != null) {
                ByteBuffer next = free.take(); // waits until Unity is done with one
                frame = next.capacity() == r.data.capacity() ? next
                        : ByteBuffer.allocateDirect(r.data.capacity()).order(ByteOrder.nativeOrder());
            }
        }
    }

    /** The next time's picture: 1 = a new one (see {@link #current}), 0 = the same as before, -1 = none. */
    public int next() {
        try {
            Result r = null;
            while (r == null) {
                r = ready.poll(50, TimeUnit.MILLISECONDS);
                if (r == null && (failed || stopped || !worker.isAlive()) && ready.isEmpty()) return -1;
            }
            if (r.repeat) return 0;
            if (r.data == null) return -1;
            if (shown != null) free.offer(shown.data);
            shown = r;
            return 1;
        } catch (InterruptedException e) {
            return -1;
        }
    }

    /** The picture of the last {@link #next}: valid until the next call. */
    public ByteBuffer current() { return shown == null ? null : shown.data; }
    public int currentWidth() { return shown == null ? 0 : shown.width; }
    public int currentHeight() { return shown == null ? 0 : shown.height; }

    /**
     * Makes the buffer hold the first frame whose time is at least {@code targetUs - toleranceUs}
     * (the nearest frame at a constant rate). At the end of the file the last frame stays.
     */
    public boolean frameAt(long targetUs, long toleranceUs) {
        if (codec == null) return false;
        try {
            boolean back = framePts >= 0 && targetUs < framePts - toleranceUs;
            boolean far = targetUs > Math.max(framePts, 0) + 3000000L;
            if (back || far || (framePts < 0 && !inputDone && targetUs > 500000L)) seek(targetUs);
            if (framePts >= 0 && framePts >= targetUs - toleranceUs) return true;
            int idle = 0;
            // The newest frame before the target waits here uncopied: it is needed only if the file ends with it.
            int held = -1, heldOffset = 0;
            while (!outputDone && idle < 2500) {
                if (!inputDone) feed();
                int index = codec.dequeueOutputBuffer(info, TIMEOUT_US);
                if (index == MediaCodec.INFO_TRY_AGAIN_LATER || index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED
                        || index == MediaCodec.INFO_OUTPUT_BUFFERS_CHANGED) {
                    idle++;
                    continue;
                }
                if (index < 0) { idle++; continue; }
                idle = 0;
                boolean end = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                boolean keep = false;
                if (info.size > 0 || !end) {
                    long pts = info.presentationTimeUs;
                    if (held >= 0) { codec.releaseOutputBuffer(held, false); held = -1; }
                    if (pts >= targetUs - toleranceUs || framePts < 0) copy(index, info.offset);
                    else if (pts >= targetUs - toleranceUs - 200000L) keep = true;
                    framePts = pts;
                }
                if (keep) { held = index; heldOffset = info.offset; }
                else codec.releaseOutputBuffer(index, false);
                if (end) outputDone = true;
                if (framePts >= targetUs - toleranceUs) return true;
            }
            if (held >= 0) { copy(held, heldOffset); codec.releaseOutputBuffer(held, false); }
            return framePts >= 0;
        } catch (Exception e) {
            error = String.valueOf(e);
            Log.w(TAG, "decode failed: " + e);
            return framePts >= 0;
        }
    }

    private boolean fed; // something was queued since the start or the last flush

    private void seek(long targetUs) {
        extractor.seekTo(targetUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        // Never before the first input: that flush drops the decoder's setup data (SPS/PPS) and no picture ever
        // comes out: a clip starting later than 0.5 s into its file was black.
        if (fed) codec.flush();
        fed = false;
        inputDone = false;
        outputDone = false;
        framePts = -1;
    }

    /** Queues every input slot the decoder has free (never waits). */
    private void feed() {
        for (int n = 0; n < 16 && !inputDone; n++) feedOne();
    }

    private void feedOne() {
        int index = codec.dequeueInputBuffer(0);
        if (index < 0) return;
        fed = true;
        ByteBuffer in = codec.getInputBuffer(index);
        int size = in == null ? -1 : extractor.readSampleData(in, 0);
        if (size < 0) {
            codec.queueInputBuffer(index, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            inputDone = true;
        } else {
            codec.queueInputBuffer(index, 0, size, extractor.getSampleTime(), 0);
            extractor.advance();
        }
    }

    /** Output image -> tight NV12, cropped to the picture. Row copies when the decoder gives NV12 (most do). */
    private void copy(int index, int offset) {
        copies++;
        Image image = codec.getOutputImage(index);
        if (image == null) { copyBuffer(index, offset); return; }
        try {
            Rect crop = image.getCropRect();
            int cw = crop.width(), ch = crop.height();
            if ((cw & ~1) != width || (ch & ~1) != height) allocate(cw, ch);
            Image.Plane[] p = image.getPlanes();
            rows(p[0].getBuffer(), p[0].getRowStride(), crop.top * p[0].getRowStride() + crop.left, width, height, 0, width);
            int uvOffset = width * height, cx = crop.left / 2, cy = crop.top / 2;
            boolean nv12 = p[1].getPixelStride() == 2 && p[2].getPixelStride() == 2 && uOrder(p);
            if (nv12) {
                rows(p[1].getBuffer(), p[1].getRowStride(), cy * p[1].getRowStride() + cx * 2, width, height / 2, uvOffset, width);
                // The U plane's buffer may stop one byte short (the last V lives only in the V plane).
                ByteBuffer v = p[2].getBuffer();
                int last = (cy + height / 2 - 1) * p[2].getRowStride() + (cx + width / 2 - 1) * 2;
                if (last < v.limit()) frame.put(uvOffset + width * (height / 2) - 1, v.get(last));
            } else {
                for (int y = 0; y < height / 2; y++)
                    for (int x = 0; x < width / 2; x++) {
                        int o = uvOffset + y * width + 2 * x;
                        frame.put(o, p[1].getBuffer().get((cy + y) * p[1].getRowStride() + (cx + x) * p[1].getPixelStride()));
                        frame.put(o + 1, p[2].getBuffer().get((cy + y) * p[2].getRowStride() + (cx + x) * p[2].getPixelStride()));
                    }
            }
        } finally {
            image.close();
        }
    }

    /** True when the U plane's data comes first in memory (NV12, not NV21). */
    private boolean uOrder(Image.Plane[] p) {
        if (nv12Known != 0) return nv12Known > 0;
        int color = codec.getOutputFormat().containsKey(MediaFormat.KEY_COLOR_FORMAT)
                ? codec.getOutputFormat().getInteger(MediaFormat.KEY_COLOR_FORMAT) : 0;
        nv12Known = color == MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420SemiPlanar ? 1 : -1;
        return nv12Known > 0;
    }

    private int nv12Known;
    private byte[] block = new byte[0];

    /** Through one byte[]: on Android 10 a put(ByteBuffer) copies byte by byte (3x slower, measured). */
    private void rows(ByteBuffer plane, int stride, int start, int w, int h, int offset, int outStride) {
        int length = Math.min(stride * (h - 1) + w, plane.limit() - start);
        if (length <= 0) return;
        if (block.length < length) block = new byte[length];
        ByteBuffer src = plane.duplicate(), dst = frame.duplicate();
        src.position(start);
        src.get(block, 0, length);
        if (stride == w && outStride == w) {
            dst.position(offset);
            dst.put(block, 0, length);
            return;
        }
        for (int y = 0; y < h; y++) {
            int n = Math.min(w, length - y * stride);
            if (n <= 0) break;
            dst.position(offset + y * outStride);
            dst.put(block, y * stride, n);
        }
    }

    /** Old decoders without getOutputImage: NV12 / I420 by the output format's stride. */
    private void copyBuffer(int index, int base) {
        MediaFormat f = codec.getOutputFormat();
        ByteBuffer src = codec.getOutputBuffer(index);
        if (src == null) return;
        int stride = f.containsKey("stride") ? f.getInteger("stride") : width;
        int slice = f.containsKey("slice-height") ? f.getInteger("slice-height") : height;
        int color = f.containsKey(MediaFormat.KEY_COLOR_FORMAT) ? f.getInteger(MediaFormat.KEY_COLOR_FORMAT) : 21;
        rows(src, stride, base, width, height, 0, width);
        int uvBase = base + stride * slice, yOff = width * height;
        if (color != MediaCodecInfo.CodecCapabilities.COLOR_FormatYUV420Planar) {
            rows(src, stride, uvBase, width, height / 2, yOff, width);
            return;
        }
        for (int y = 0; y < height / 2; y++)
            for (int x = 0; x < width / 2; x++) {
                frame.put(yOff + y * width + 2 * x, src.get(uvBase + y * (stride / 2) + x));
                frame.put(yOff + y * width + 2 * x + 1, src.get(uvBase + (stride / 2) * (slice / 2) + y * (stride / 2) + x));
            }
    }

    public void close() {
        stopped = true;
        if (worker != null) {
            worker.interrupt();
            try { worker.join(6000); } catch (InterruptedException ignored) { }
        }
        try { if (codec != null) { codec.stop(); codec.release(); } } catch (Exception ignored) { }
        try { if (extractor != null) extractor.release(); } catch (Exception ignored) { }
        codec = null;
        extractor = null;
    }
}
