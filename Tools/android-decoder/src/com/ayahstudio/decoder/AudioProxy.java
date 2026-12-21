package com.ayahstudio.decoder;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaCodecList;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Turns an audio file Unity cannot read (m4a, aac, flac, opus, amr, 3gp, webm audio...) into a playback
 * copy: 16-bit PCM WAV, 48 kHz stereo, decoded by the phone's own MediaCodec. Unity then plays, draws the
 * waveform of and exports the copy; the original file is kept untouched. Runs on its own thread; Unity
 * polls {@link #isDone()}, {@link #progress()} and {@link #error()}.
 */
public final class AudioProxy {
    private static final String TAG = "AyahAudio";
    public static final int RATE = 48000, CHANNELS = 2;

    private volatile float progress;
    private volatile boolean done, cancelled;
    private volatile String error = "";
    private volatile long durationUs;

    public float progress() { return progress; }
    public boolean isDone() { return done; }
    public String error() { return error; }
    public long durationUs() { return durationUs; }
    public void cancel() { cancelled = true; }

    /**
     * The audio track's length in microseconds (full 64-bit; the packed probe caps at ~71 min).
     * -1 = missing file, -2 = no audio track, -3 = audio the phone cannot decode.
     */
    public static long probeAudioUs(String path) {
        if (path == null || !new File(path).isFile()) return -1;
        // Our FFmpeg first: it opens every container/codec it knows (wma, ac3, ape, alac, amr, ...).
        if (AyahMedia.available()) {
            String info = AyahMedia.probe(path);
            if (info != null) {
                String[] p = info.split("\\|");
                if (p.length >= 3 && "1".equals(p[2])) {
                    long us = Long.parseLong(p[0]);
                    return us > 0 ? us : -2;
                }
                return -2;
            }
        }
        MediaExtractor ex = new MediaExtractor();
        try {
            ex.setDataSource(path);
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat f = ex.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime == null || !mime.startsWith("audio/")) continue;
                if (!canDecode(f)) return -3;
                long us = f.containsKey(MediaFormat.KEY_DURATION) ? f.getLong(MediaFormat.KEY_DURATION) : 0;
                return us > 0 ? us : -2;
            }
            return -2;
        } catch (Exception e) {
            Log.w(TAG, "audio probe failed: " + e);
            return -2;
        } finally {
            ex.release();
        }
    }

    private static boolean canDecode(MediaFormat f) {
        try {
            // findDecoderForFormat refuses a format carrying a frame rate on API 21; drop it first.
            MediaFormat copy = MediaFormat.createAudioFormat(f.getString(MediaFormat.KEY_MIME),
                f.getInteger(MediaFormat.KEY_SAMPLE_RATE), f.getInteger(MediaFormat.KEY_CHANNEL_COUNT));
            return new MediaCodecList(MediaCodecList.REGULAR_CODECS).findDecoderForFormat(copy) != null;
        } catch (Exception e) {
            return false;
        }
    }

    public void start(final String path, final String wavOut) {
        new Thread(new Runnable() {
            @Override public void run() {
                File out = new File(wavOut);
                try {
                    long us = -1;
                    if (AyahMedia.available()) {
                        // FFmpeg: any codec, ~20x faster than the phone's MediaCodec for mp3/aac.
                        AyahMedia.resetCancel();
                        final boolean[] running = { true };
                        Thread watch = new Thread(new Runnable() {
                            @Override public void run() {
                                while (running[0]) {
                                    progress = Math.min(0.99f, AyahMedia.progress());
                                    if (cancelled) AyahMedia.cancel();
                                    try { Thread.sleep(50); } catch (InterruptedException e) { return; }
                                }
                            }
                        }, "AyahAudioProxyWatch");
                        watch.start();
                        us = AyahMedia.toWav(path, wavOut);
                        running[0] = false;
                        if (us > 0) { durationUs = us; progress = 1f; Log.i(TAG, "audio proxy (FFmpeg) " + out.getName() + " " + (us / 1000) + " ms"); }
                        else Log.w(TAG, "FFmpeg audio proxy failed: " + AyahMedia.error() + "; trying MediaCodec");
                    }
                    if (us <= 0 && !cancelled) decode(path, out);
                    if (cancelled) out.delete();
                } catch (Throwable e) {
                    error = String.valueOf(e);
                    Log.w(TAG, "audio proxy failed", e);
                    out.delete();
                } finally {
                    done = true;
                }
            }
        }, "AyahAudioProxy").start();
    }

    private void decode(String path, File out) throws Exception {
        MediaExtractor ex = new MediaExtractor();
        MediaCodec codec = null;
        long written = 0; // output frames
        try (BufferedOutputStream os = new BufferedOutputStream(new FileOutputStream(out), 1 << 16)) {
            os.write(new byte[44]); // header written at the end, when the length is known
            ex.setDataSource(path);
            MediaFormat f = null;
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat t = ex.getTrackFormat(i);
                String mime = t.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) { ex.selectTrack(i); f = t; break; }
            }
            if (f == null) { error = "no audio track"; return; }
            long total = f.containsKey(MediaFormat.KEY_DURATION) ? f.getLong(MediaFormat.KEY_DURATION) : 0;
            codec = MediaCodec.createDecoderByType(f.getString(MediaFormat.KEY_MIME));
            codec.configure(f, null, null, 0);
            codec.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            int rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE), ch = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            boolean floatPcm = false, inDone = false;
            double prevPos = Double.NaN;
            float prevL = 0, prevR = 0;
            long firstUs = Long.MIN_VALUE;
            byte[] frame = new byte[4];
            int idle = 0;
            while (!cancelled && idle < 3000) {
                for (int fed = 0; fed < 16 && !inDone; fed++) {
                    int in = codec.dequeueInputBuffer(0);
                    if (in < 0) break;
                    ByteBuffer buf = codec.getInputBuffer(in);
                    int size = ex.readSampleData(buf, 0);
                    if (size < 0) {
                        codec.queueInputBuffer(in, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        inDone = true;
                    } else {
                        codec.queueInputBuffer(in, 0, size, ex.getSampleTime(), 0);
                        ex.advance();
                    }
                }
                int o = codec.dequeueOutputBuffer(info, 1000);
                if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    rate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    ch = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    floatPcm = of.containsKey("pcm-encoding") && of.getInteger("pcm-encoding") == AudioFormat.ENCODING_PCM_FLOAT;
                    continue;
                }
                if (o < 0) { idle++; continue; }
                idle = 0;
                ByteBuffer buf = codec.getOutputBuffer(o);
                if (buf != null && info.size > 0) {
                    buf.position(info.offset);
                    buf.limit(info.offset + info.size);
                    ByteBuffer pcm = buf.slice().order(ByteOrder.nativeOrder());
                    int frames = info.size / (ch * (floatPcm ? 4 : 2));
                    if (firstUs == Long.MIN_VALUE) firstUs = Math.min(0, info.presentationTimeUs);
                    for (int k = 0; k < frames; k++) {
                        float l, r;
                        if (floatPcm) {
                            l = pcm.getFloat((k * ch) * 4);
                            r = ch > 1 ? pcm.getFloat((k * ch + 1) * 4) : l;
                        } else {
                            l = pcm.getShort((k * ch) * 2) / 32768f;
                            r = ch > 1 ? pcm.getShort((k * ch + 1) * 2) / 32768f : l;
                        }
                        // Output position from the source time: pts gaps stay gaps, linear interpolation between frames.
                        long srcUs = info.presentationTimeUs - firstUs + (long) k * 1000000L / rate;
                        double pos = srcUs * (double) RATE / 1000000.0;
                        if (Double.isNaN(prevPos)) { prevPos = pos - 1; prevL = l; prevR = r; }
                        for (long n = (long) Math.floor(prevPos) + 1; n <= pos; n++) {
                            if (n < written) continue; // overlap (pts going back): keep what is written
                            while (written < n) { put(os, frame, prevL, prevR); written++; } // a gap: hold the last value
                            float a = (float) ((n - prevPos) / Math.max(1e-9, pos - prevPos));
                            put(os, frame, prevL + (l - prevL) * a, prevR + (r - prevR) * a);
                            written++;
                        }
                        prevPos = pos; prevL = l; prevR = r;
                    }
                    if (total > 0) progress = Math.min(0.99f, info.presentationTimeUs / (float) total);
                }
                codec.releaseOutputBuffer(o, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
            }
        } finally {
            try { if (codec != null) { codec.stop(); codec.release(); } } catch (Exception ignored) { }
            ex.release();
        }
        if (cancelled) return;
        if (written == 0) { error = "no audio could be decoded"; return; }
        writeHeader(out, written);
        durationUs = written * 1000000L / RATE;
        progress = 1f;
        Log.i(TAG, "audio proxy " + out.getName() + " " + (durationUs / 1000) + " ms");
    }

    private static void put(BufferedOutputStream os, byte[] frame, float l, float r) throws Exception {
        short a = clamp(l), b = clamp(r);
        frame[0] = (byte) a; frame[1] = (byte) (a >> 8);
        frame[2] = (byte) b; frame[3] = (byte) (b >> 8);
        os.write(frame);
    }

    private static short clamp(float v) {
        if (v > 1f) v = 1f; else if (v < -1f) v = -1f;
        return (short) Math.round(v * 32767f);
    }

    private static void writeHeader(File file, long frames) throws Exception {
        long data = frames * CHANNELS * 2;
        ByteBuffer h = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN);
        h.put(new byte[] { 'R', 'I', 'F', 'F' }).putInt((int) Math.min(0xFFFFFFFFL, 36 + data));
        h.put(new byte[] { 'W', 'A', 'V', 'E', 'f', 'm', 't', ' ' }).putInt(16)
            .putShort((short) 1).putShort((short) CHANNELS).putInt(RATE).putInt(RATE * CHANNELS * 2)
            .putShort((short) (CHANNELS * 2)).putShort((short) 16);
        h.put(new byte[] { 'd', 'a', 't', 'a' }).putInt((int) Math.min(0xFFFFFFFFL, data));
        try (RandomAccessFile raf = new RandomAccessFile(file, "rw")) {
            raf.seek(0);
            raf.write(h.array());
        }
    }
}
