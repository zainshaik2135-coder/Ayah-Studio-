package com.ayahstudio.decoder;

import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Decodes the audio track of a media file (video or audio) to peak values for a waveform.
 * Called from a Unity background thread (blocking). Returns null when the file has no
 * decodable audio track; nothing is ever invented. Name and signature are a C# contract
 * (TimelineThumbnails.AndroidPeaks).
 */
public final class WaveformExtractor {
    private static final String TAG = "AyahWave";
    private static final long TIMEOUT_US = 10000;
    /** Gives up only when the decoder makes no progress for this long (long files are fine). */
    private static final long STALL_MS = 10000;

    private WaveformExtractor() {}

    /** A decode running on its own Java thread; C# polls {@link #isDone()} from the main thread. */
    public static final class Job {
        private volatile boolean done;
        private volatile float[] result;
        public boolean isDone() { return done; }
        public float[] result() { return result; }
    }

    /**
     * Starts {@link #peaks} on a Java thread. Called from Unity's main thread, so the app class
     * loader resolves this class (a native-attached worker thread could not find app classes).
     */
    public static Job start(final String path, final int perSecond) {
        final Job job = new Job();
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                try { job.result = peaks(path, perSecond); }
                catch (Throwable e) { Log.w(TAG, "peaks thread failed: " + e); }
                finally { job.done = true; }
            }
        }, "AyahWaveform");
        t.setDaemon(true);
        t.start();
        return job;
    }

    /** One peak (0..1) per 1/perSecond seconds of the audio track, indexed by presentation time. */
    public static float[] peaks(String path, int perSecond) {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(path);
            int track = -1;
            MediaFormat format = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) { track = i; format = f; break; }
            }
            if (track < 0) return null;
            extractor.selectTrack(track);
            long durationUs = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) : 0;
            if (durationUs <= 0) return null;
            int buckets = Math.max(1, (int) Math.ceil(durationUs / 1e6 * perSecond));
            float[] out = new float[buckets];

            codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            codec.configure(format, null, null, 0);
            codec.start();
            int channels = format.containsKey(MediaFormat.KEY_CHANNEL_COUNT) ? format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) : 1;
            int rate = format.containsKey(MediaFormat.KEY_SAMPLE_RATE) ? format.getInteger(MediaFormat.KEY_SAMPLE_RATE) : 44100;
            boolean isFloat = false;
            boolean inputDone = false, outputDone = false;
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            long lastProgress = System.currentTimeMillis();
            int buffersOut = 0;

            while (!outputDone) {
                if (System.currentTimeMillis() - lastProgress > STALL_MS) {
                    Log.w(TAG, "stalled after " + buffersOut + " buffers: " + path);
                    return buffersOut > 0 ? out : null;
                }
                if (!inputDone) {
                    int in = codec.dequeueInputBuffer(TIMEOUT_US);
                    if (in >= 0) {
                        ByteBuffer buffer = codec.getInputBuffer(in);
                        int size = buffer == null ? -1 : extractor.readSampleData(buffer, 0);
                        if (size < 0) {
                            codec.queueInputBuffer(in, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            inputDone = true;
                        } else {
                            codec.queueInputBuffer(in, 0, size, extractor.getSampleTime(), 0);
                            extractor.advance();
                        }
                    }
                }
                int outIndex = codec.dequeueOutputBuffer(info, TIMEOUT_US);
                if (outIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat of = codec.getOutputFormat();
                    if (of.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = of.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                    if (of.containsKey(MediaFormat.KEY_SAMPLE_RATE)) rate = of.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    isFloat = of.containsKey(MediaFormat.KEY_PCM_ENCODING)
                            && of.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                } else if (outIndex >= 0) {
                    lastProgress = System.currentTimeMillis();
                    if (buffersOut == 0) Log.i(TAG, "first audio pts " + info.presentationTimeUs + " us: " + path);
                    buffersOut++;
                    if (info.size > 0) {
                        ByteBuffer pcm = codec.getOutputBuffer(outIndex);
                        if (pcm != null) accumulate(pcm, info, channels, rate, isFloat, perSecond, out);
                    }
                    codec.releaseOutputBuffer(outIndex, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outputDone = true;
                }
            }
            Log.i(TAG, "peaks " + buckets + " buckets from " + buffersOut + " buffers, " + channels + " ch, "
                    + rate + " Hz" + (isFloat ? " float" : " 16-bit") + ": " + path);
            return buffersOut > 0 ? out : null;
        } catch (Throwable e) {
            Log.w(TAG, "peaks failed: " + e);
            return null;
        } finally {
            if (codec != null) {
                try { codec.stop(); } catch (Throwable ignored) {}
                try { codec.release(); } catch (Throwable ignored) {}
            }
            extractor.release();
        }
    }

    private static void accumulate(ByteBuffer pcm, MediaCodec.BufferInfo info, int channels, int rate,
                                   boolean isFloat, int perSecond, float[] out) {
        channels = Math.max(1, channels);
        rate = Math.max(1, rate);
        ByteBuffer b = pcm.duplicate().order(ByteOrder.LITTLE_ENDIAN);
        int bytes = isFloat ? 4 : 2;
        int frames = info.size / (bytes * channels);
        double t0 = info.presentationTimeUs / 1e6;
        for (int f = 0; f < frames; f++) {
            float peak = 0f;
            int base = info.offset + f * channels * bytes;
            for (int c = 0; c < channels; c++) {
                int at = base + c * bytes;
                float v = isFloat ? Math.abs(b.getFloat(at)) : Math.abs(b.getShort(at)) / 32768f;
                if (v > peak) peak = v;
            }
            int bucket = (int) ((t0 + f / (double) rate) * perSecond);
            if (bucket < 0) bucket = 0;
            if (bucket >= out.length) bucket = out.length - 1;
            if (peak > out[bucket]) out[bucket] = peak;
        }
    }
}
