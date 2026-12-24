package com.ayahstudio.decoder;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaCodecInfo;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.io.File;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.nio.MappedByteBuffer;
import java.nio.channels.FileChannel;
import java.util.ArrayList;
import java.util.List;

/**
 * Export audio: every sounding segment (audio clips and the video clips' own sound) is decoded,
 * resampled to 48 kHz stereo and ADDED into one mix (a memory-mapped float file, so long projects
 * do not need the heap), then encoded to AAC. Runs on its own thread; Unity polls progress.
 * The encoded samples stay in memory (AAC is small) until the video encoder's muxer takes them.
 */
public final class ExportAudioMix {
    private static final String TAG = "AyahExport";
    public static final int RATE = 48000, CHANNELS = 2;

    private static final class Segment {
        String path; long srcIn, srcOut, start; float gain = 1f;
    }

    static final class Sample {
        byte[] data; long pts; int flags;
    }

    private final List<Segment> segments = new ArrayList<>();
    final List<Sample> encoded = new ArrayList<>();
    private final Object mixLock = new Object();
    MediaFormat format;
    private volatile float progress;
    private volatile boolean done, cancelled;
    private volatile String error = "";
    private long totalFrames;
    private File mixFile;

    public void add(String path, long srcInUs, long srcOutUs, long timelineStartUs) {
        add(path, srcInUs, srcOutUs, timelineStartUs, 1f);
    }

    /** gain = the clip's volume, 0..1. */
    public void add(String path, long srcInUs, long srcOutUs, long timelineStartUs, float gain) {
        Segment s = new Segment();
        s.path = path; s.srcIn = srcInUs; s.srcOut = srcOutUs; s.start = timelineStartUs; s.gain = gain;
        segments.add(s);
    }

    public float progress() { return progress; }
    public boolean done() { return done; }
    public String error() { return error; }
    public void cancel() { cancelled = true; if (AyahMedia.available()) AyahMedia.cancel(); }
    public boolean hasAudio() { return format != null && !encoded.isEmpty(); }
    /** True once segments were added: a mix will run (the encoder waits for it before its muxer starts). */
    public boolean willMix() { return !segments.isEmpty(); }

    public void start(final long totalUs, final String tempDir) {
        totalFrames = Math.max(1, totalUs * RATE / 1000000L);
        new Thread(new Runnable() {
            @Override public void run() {
                try { mixAll(tempDir); }
                catch (Throwable e) { error = String.valueOf(e); Log.w(TAG, "audio mix failed", e); }
                finally {
                    if (mixFile != null) mixFile.delete();
                    done = true;
                }
            }
        }, "AyahExportAudio").start();
    }

    private void mixAll(String tempDir) throws Exception {
        mixFile = new File(tempDir, "export-mix.f32");
        long bytes = totalFrames * CHANNELS * 4L;
        try (RandomAccessFile raf = new RandomAccessFile(mixFile, "rw")) {
            raf.setLength(bytes);
            MappedByteBuffer map = raf.getChannel().map(FileChannel.MapMode.READ_WRITE, 0, bytes);
            map.order(ByteOrder.nativeOrder());
            mapped = map;
            if (AyahMedia.available()) AyahMedia.resetCancel();
            FloatBuffer mix = map.asFloatBuffer();
            // Segments decode on two threads (the phone's decoders are slow, ~8x realtime for mp3); each has
            // its own view of the mapped mix and adds whole blocks under one lock.
            final FloatBuffer shared = mix;
            final int[] next = { 0 }, any = { 0 }, finished = { 0 };
            final Throwable[] failure = { null };
            Runnable worker = new Runnable() {
                @Override public void run() {
                    FloatBuffer own = shared.duplicate();
                    while (!cancelled) {
                        int i;
                        synchronized (next) { if (next[0] >= segments.size()) return; i = next[0]++; }
                        try { if (decode(segments.get(i), own)) synchronized (next) { any[0]++; } }
                        catch (Throwable e) { synchronized (next) { if (failure[0] == null) failure[0] = e; } return; }
                        synchronized (next) { finished[0]++; progress = 0.7f * finished[0] / segments.size(); }
                    }
                }
            };
            Thread second = new Thread(worker, "AyahExportAudio2");
            second.start();
            worker.run();
            second.join();
            if (failure[0] != null) throw new Exception(failure[0]);
            if (cancelled || any[0] == 0) { progress = 1f; return; }
            encode(mix);
        }
        progress = 1f;
    }

    private MappedByteBuffer mapped;

    /** FFmpeg first (any codec, fast), the phone's MediaCodec when it is missing or fails. */
    /**
     * The phone's MediaCodec first: FFmpeg's mp3 decode of one recording had a broadband error at 24.2-25.3 s
     * (heard as a robotic voice; MediaCodec was clean there). FFmpeg is the fallback when MediaCodec fails.
     */
    private boolean decode(Segment s, FloatBuffer own) throws Exception {
        try {
            return decodeInto(s, own);
        } catch (Exception e) {
            if (!AyahMedia.available() || mapped == null || cancelled) throw e;
            Log.w(TAG, "MediaCodec decode failed (" + e + "); FFmpeg");
        }
        long t0 = System.nanoTime();
        int r = AyahMedia.mixAudio(s.path, s.srcIn, s.srcOut, s.start, mapped, s.gain);
        if (r == 0) { Log.i(TAG, "mixed (FFmpeg fallback) " + new File(s.path).getName() + " in " + (System.nanoTime() - t0) / 1000000 + " ms"); return true; }
        if (r == 1) return false;
        if (cancelled) return false;
        throw new Exception("FFmpeg mix failed: " + AyahMedia.error());
    }

    /** Decodes one segment and adds it into the mix. False when the file has no audio. */
    private boolean decodeInto(Segment s, FloatBuffer mix) throws Exception {
        final float gain = s.gain;
        MediaExtractor ex = new MediaExtractor();
        MediaCodec codec = null;
        try {
            ex.setDataSource(s.path);
            MediaFormat f = null;
            for (int i = 0; i < ex.getTrackCount(); i++) {
                MediaFormat t = ex.getTrackFormat(i);
                String mime = t.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) { ex.selectTrack(i); f = t; break; }
            }
            if (f == null) return false;
            codec = MediaCodec.createDecoderByType(f.getString(MediaFormat.KEY_MIME));
            codec.configure(f, null, null, 0);
            codec.start();
            ex.seekTo(s.srcIn, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            int rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE), ch = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            boolean floatPcm = false;
            boolean inDone = false;
            double prevPos = Double.NaN;
            float prevL = 0, prevR = 0;
            long outStart = s.start * RATE / 1000000L;
            long outEnd = Math.min(totalFrames, (s.start + (s.srcOut - s.srcIn)) * RATE / 1000000L);
            int idle = 0;
            boolean outDone = false;
            float[] srcL = new float[0], srcR = new float[0];
            short[] shorts = new short[0];
            float[] floats = new float[0];
            float[] block = new float[0];
            while (!cancelled && !outDone && idle < 3000) {
                // Feed every free input buffer, then take EVERY ready output (waiting only when none is).
                for (int fed = 0; fed < 32 && !inDone; fed++) {
                    int in = codec.dequeueInputBuffer(0);
                    if (in < 0) break;
                    ByteBuffer ib = codec.getInputBuffer(in);
                    int size = ex.readSampleData(ib, 0);
                    if (size < 0 || ex.getSampleTime() > s.srcOut + 100000L) {
                        codec.queueInputBuffer(in, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                        inDone = true;
                    } else {
                        codec.queueInputBuffer(in, 0, size, ex.getSampleTime(), 0);
                        ex.advance();
                    }
                }
                int out = codec.dequeueOutputBuffer(info, inDone ? 5000 : 500);
                if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    rate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    ch = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    floatPcm = of.containsKey("pcm-encoding") && of.getInteger("pcm-encoding") == AudioFormat.ENCODING_PCM_FLOAT;
                    continue;
                }
                if (out < 0) { idle++; continue; }
                idle = 0;
                ByteBuffer buf = codec.getOutputBuffer(out);
                if (buf != null && info.size > 0) {
                    buf.position(info.offset);
                    buf.limit(info.offset + info.size);
                    ByteBuffer pcm = buf.slice().order(ByteOrder.nativeOrder());
                    int frames = info.size / (ch * (floatPcm ? 4 : 2));
                    // Whole buffer out in one bulk copy, split into L/R floats.
                    if (srcL.length < frames) { srcL = new float[frames]; srcR = new float[frames]; }
                    if (floatPcm) {
                        if (floats.length < frames * ch) floats = new float[frames * ch];
                        pcm.asFloatBuffer().get(floats, 0, frames * ch);
                        for (int k = 0; k < frames; k++) { srcL[k] = floats[k * ch]; srcR[k] = ch > 1 ? floats[k * ch + 1] : srcL[k]; }
                    } else {
                        if (shorts.length < frames * ch) shorts = new short[frames * ch];
                        pcm.asShortBuffer().get(shorts, 0, frames * ch);
                        for (int k = 0; k < frames; k++) {
                            srcL[k] = shorts[k * ch] * (1f / 32768f);
                            srcR[k] = ch > 1 ? shorts[k * ch + 1] * (1f / 32768f) : srcL[k];
                        }
                    }
                    // Output frames this buffer covers (linear interpolation from the previous source frame),
                    // gathered in one block, then added to the mix with one bulk read and one bulk write.
                    double step = (double) RATE / rate; // output frames per source frame
                    double pos0 = outStart + (info.presentationTimeUs - s.srcIn) * (double) RATE / 1000000.0;
                    if (Double.isNaN(prevPos)) { prevPos = pos0 - 1; prevL = srcL[0]; prevR = srcR[0]; }
                    long first = Math.max(outStart, (long) Math.floor(prevPos) + 1);
                    double posLast = pos0 + (frames - 1) * step;
                    long last = Math.min(outEnd - 1, (long) Math.floor(posLast));
                    if (last >= first) {
                        int count = (int) (last - first + 1);
                        if (block.length < count * 2) block = new float[count * 2];
                        synchronized (mixLock) {
                        mix.position((int) (first * CHANNELS));
                        mix.get(block, 0, count * 2);
                        for (int n = 0; n < count; n++) {
                            double at = first + n;          // output frame
                            double sp = (at - pos0) / step; // source frame index within this buffer (may be < 0)
                            float l0, r0, l1, r1, a;
                            if (sp < 0) {                   // between the previous buffer's last frame and this one's first
                                double span = pos0 - prevPos;
                                a = (float) ((at - prevPos) / Math.max(1e-9, span));
                                l0 = prevL; r0 = prevR; l1 = srcL[0]; r1 = srcR[0];
                            } else {
                                int k = (int) sp;
                                if (k >= frames - 1) { k = frames - 1; a = 0f; } else a = (float) (sp - k);
                                l0 = srcL[k]; r0 = srcR[k];
                                l1 = srcL[Math.min(k + 1, frames - 1)]; r1 = srcR[Math.min(k + 1, frames - 1)];
                            }
                            // Only source time inside the clip sounds.
                            double srcUs = s.srcIn + (at - outStart) * 1000000.0 / RATE;
                            if (srcUs < s.srcIn || srcUs > s.srcOut) continue;
                            block[n * 2] += (l0 + (l1 - l0) * a) * gain;
                            block[n * 2 + 1] += (r0 + (r1 - r0) * a) * gain;
                        }
                        mix.position((int) (first * CHANNELS));
                        mix.put(block, 0, count * 2);
                        }
                    }
                    prevPos = posLast; prevL = srcL[frames - 1]; prevR = srcR[frames - 1];
                }
                codec.releaseOutputBuffer(out, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
            }
            return true;
        } finally {
            try { if (codec != null) { codec.stop(); codec.release(); } } catch (Exception ignored) { }
            ex.release();
        }
    }

    /** The mix -> AAC LC 48 kHz stereo, kept in memory: FFmpeg's AAC encoder first, the phone's when it is missing. */
    private void encode(FloatBuffer mix) throws Exception {
        if (AyahMedia.available() && encodeFfmpeg()) return;
        if (AyahMedia.available()) Log.w(TAG, "FFmpeg AAC failed (" + AyahMedia.error() + "); MediaCodec");
        encoded.clear(); // a half-read FFmpeg result must not reach the file
        format = null;
        encodeMediaCodec(mix);
    }

    /** FFmpeg writes the packets to a file (see AyahMedia.aacEncode); read them back into memory. False = not done. */
    private boolean encodeFfmpeg() throws Exception {
        File out = new File(mixFile.getParentFile(), "export-aac.bin");
        long t0 = System.nanoTime();
        try {
            if (!AyahMedia.aacEncode(mixFile.getPath(), totalFrames, RATE, CHANNELS, 192000, out.getPath())) return false;
            byte[] all;
            try (RandomAccessFile raf = new RandomAccessFile(out, "r")) {
                all = new byte[(int) raf.length()];
                raf.readFully(all);
            }
            ByteBuffer b = ByteBuffer.wrap(all).order(ByteOrder.LITTLE_ENDIAN);
            if (all.length < 8 || b.get() != 'A' || b.get() != 'Y' || b.get() != 'A' || b.get() != '1') return false;
            byte[] config = new byte[b.getInt()];
            b.get(config);
            MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, CHANNELS);
            f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
            f.setInteger(MediaFormat.KEY_BIT_RATE, 192000);
            f.setByteBuffer("csd-0", ByteBuffer.wrap(config));
            format = f;
            while (b.remaining() >= 16) {
                Sample s = new Sample();
                s.pts = b.getLong();
                s.flags = b.getInt() == 1 ? MediaCodec.BUFFER_FLAG_KEY_FRAME : 0;
                int size = b.getInt();
                if (size <= 0 || size > b.remaining()) return false;
                s.data = new byte[size];
                b.get(s.data);
                encoded.add(s);
            }
            Log.i(TAG, "AAC encoded (FFmpeg): " + encoded.size() + " packets in " + (System.nanoTime() - t0) / 1000000 + " ms");
            return !encoded.isEmpty();
        } finally {
            out.delete();
        }
    }

    private void encodeMediaCodec(FloatBuffer mix) throws Exception {
        MediaFormat f = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, CHANNELS);
        f.setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC);
        f.setInteger(MediaFormat.KEY_BIT_RATE, 192000);
        f.setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384);
        MediaCodec codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC);
        try {
            codec.configure(f, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE);
            codec.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            long next = 0;
            boolean inDone = false;
            int idle = 0;
            float[] encFloats = new float[0];
            short[] encShorts = new short[0];
            boolean outDone = false;
            while (!cancelled && !outDone && idle < 5000) {
                for (int fed = 0; fed < 16 && !inDone; fed++) {
                    int in = codec.dequeueInputBuffer(0);
                    if (in < 0) break;
                    {
                        ByteBuffer buf = codec.getInputBuffer(in);
                        buf.clear();
                        int frames = (int) Math.min(buf.capacity() / (2 * CHANNELS), totalFrames - next);
                        if (frames <= 0) {
                            codec.queueInputBuffer(in, 0, 0, next * 1000000L / RATE, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inDone = true;
                        } else {
                            buf.order(ByteOrder.nativeOrder());
                            int n = frames * CHANNELS;
                            if (encFloats.length < n) { encFloats = new float[n]; encShorts = new short[n]; }
                            mix.position((int) (next * CHANNELS));
                            mix.get(encFloats, 0, n);
                            for (int k = 0; k < n; k++) {
                                float v = encFloats[k];
                                if (v > 1f) v = 1f; else if (v < -1f) v = -1f;
                                encShorts[k] = (short) (v * 32767f);
                            }
                            buf.asShortBuffer().put(encShorts, 0, n);
                            codec.queueInputBuffer(in, 0, frames * CHANNELS * 2, next * 1000000L / RATE, 0);
                            next += frames;
                            progress = 0.7f + 0.3f * next / totalFrames;
                        }
                    }
                }
                int out = codec.dequeueOutputBuffer(info, 500);
                if (out == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) { format = codec.getOutputFormat(); continue; }
                if (out < 0) { idle++; continue; }
                idle = 0;
                if ((info.flags & MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0 && info.size > 0) {
                    ByteBuffer buf = codec.getOutputBuffer(out);
                    Sample sample = new Sample();
                    sample.data = new byte[info.size];
                    buf.position(info.offset);
                    buf.get(sample.data);
                    sample.pts = info.presentationTimeUs;
                    sample.flags = info.flags & ~MediaCodec.BUFFER_FLAG_END_OF_STREAM;
                    encoded.add(sample);
                }
                codec.releaseOutputBuffer(out, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
            }
        } finally {
            try { codec.stop(); } catch (Exception ignored) { }
            codec.release();
        }
    }
}
