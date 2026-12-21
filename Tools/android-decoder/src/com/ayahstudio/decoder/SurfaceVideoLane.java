package com.ayahstudio.decoder;

import android.graphics.SurfaceTexture;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.util.Log;
import android.view.Surface;

import java.io.File;

/**
 * One MediaCodec video decode lane for one file, rendering straight onto a
 * SurfaceTexture-backed Surface (the zero-copy "conveyor belt" path): the codec's
 * output surface is consumed on Unity's render thread through the AyahSurface
 * native plugin, so no YUV bytes ever touch Java or CPU memory. The frame serial
 * advances in onFrameAvailable - i.e. when a frame is genuinely GPU-visible.
 * All codec work lives on a single worker thread; commands from C# only mutate
 * volatile state. Newest-seek-wins. Never throws into JNI frames.
 */
final class SurfaceVideoLane {
    private static final String TAG = "AyahVideo";

    static final int STATE_ERROR = -2;
    static final int STATE_NOT_READY = -1;
    static final int STATE_READY_NO_FRAME = 0;
    static final int STATE_READY_STILL = 2;
    static final int STATE_EOF = -3;

    private final String path;

    private volatile int state = STATE_NOT_READY;
    private volatile boolean running;
    private volatile boolean playing;
    private volatile long targetUs;
    private volatile boolean seekPending;

    private volatile long durationUs;
    private volatile long positionUs = -1;
    private volatile long serial;
    private volatile int width;
    private volatile int height;
    private volatile int rotation;
    private volatile long token; // MediaBridge surface registry key; 0 until created
    private int trackWidth;
    private int trackHeight;

    private HandlerThread callbackThread;
    private Handler callbackHandler;
    private SurfaceTexture surfaceTexture;

    private Thread worker;
    private MediaExtractor extractor;
    private MediaCodec codec;

    SurfaceVideoLane(String path) {
        this.path = path;
    }

    String path() {
        return path;
    }

    void start() {
        running = true;
        worker = new Thread(new Runnable() {
            public void run() {
                runLane();
            }
        }, "AyahVideoLane");
        worker.start();
    }

    void playFromUs(long startUs) {
        clock = null;
        targetUs = startUs;
        progressNs = System.nanoTime();
        playing = true;
        state = STATE_READY_NO_FRAME;
        seekPending = true; // last: the worker reads the rest after it
    }

    void pause() {
        playing = false;
    }

    /**
     * Gapless hand-over: the lane already sits on the frame at its start position (primed by a
     * paused still seek), so it just starts pacing from here. NO flush and NO seek - that was the
     * boundary stall.
     */
    void resumeInPlace() {
        clock = null;
        anchorRealtimeNs = 0; // re-init pacing on the next decoded frame
        playing = true;
        if (state == STATE_READY_STILL) state = STATE_READY_NO_FRAME;
    }

    void seekToUs(long us) {
        targetUs = us;
        progressNs = System.nanoTime();
        seekPending = true;
    }

    /** The transport's clock now: frames are shown when THIS clock reaches them (see paceFrame). */
    void clockUs(long us) {
        clock = new long[] {us, System.nanoTime()};
    }

    /** A seek is still being worked on and the decoder is getting somewhere (a long way from a keyframe). */
    boolean seekBusy() {
        return (seekPending || discarding) && System.nanoTime() - progressNs < 700_000_000L;
    }

    void shutdown() {
        running = false;
        playing = false;
        Thread w = worker;
        worker = null;
        if (w != null) {
            try {
                w.join(1500);
            } catch (InterruptedException ignored) {
            }
        }
        SurfaceTexture st = surfaceTexture;
        surfaceTexture = null;
        if (st != null) {
            try {
                st.setOnFrameAvailableListener(null);
            } catch (Exception ignored) {
            }
        }
        HandlerThread ht = callbackThread;
        callbackThread = null;
        callbackHandler = null;
        if (ht != null) {
            try {
                ht.quitSafely();
            } catch (Exception ignored) {
            }
        }
        // The SurfaceTexture itself is released by the native plugin's DETACH so a
        // frame in flight cannot land on a freed queue; this lane only drops its refs.
        MediaBridge.unregisterSurface(token);
        token = 0;
        state = STATE_NOT_READY;
    }

    // --- getters used by C# ---
    int pollState() {
        return state;
    }

    long frameSerial() {
        return serial;
    }

    long positionUs() {
        return positionUs;
    }

    // Presentation time of the last frame this decoder rendered. Unlike positionUs it needs no
    // GL attach: a standby lane's SurfaceTexture timestamp stays 0 until updateTexImage runs.
    private volatile long renderedPtsUs = -1;

    long renderedPositionUs() {
        return renderedPtsUs;
    }

    long durationUs() {
        return durationUs;
    }

    int frameWidth() {
        return width;
    }

    int frameHeight() {
        return height;
    }

    long surfaceToken() {
        return token;
    }

    int rotationDegrees() {
        return rotation;
    }

    // ---------------------------------------------------------------- worker

    private void runLane() {
        try {
            File file = new File(path);
            if (!file.isFile()) {
                state = STATE_ERROR;
                return;
            }
            extractor = new MediaExtractor();
            extractor.setDataSource(path);
            int track = selectVideoTrack();
            if (track < 0) {
                state = STATE_ERROR;
                return;
            }
            MediaFormat trackFormat = extractor.getTrackFormat(track);
            durationUs = optLong(trackFormat, MediaFormat.KEY_DURATION, 0);
            rotation = optInt(trackFormat, "rotation-degrees", 0);
            trackWidth = optInt(trackFormat, MediaFormat.KEY_WIDTH, 0);
            trackHeight = optInt(trackFormat, MediaFormat.KEY_HEIGHT, 0);
            extractor.selectTrack(track);

            callbackThread = new HandlerThread("AyahVideoFrame");
            callbackThread.start();
            callbackHandler = new Handler(callbackThread.getLooper());
            surfaceTexture = createSurfaceTexture();

            String mime = trackFormat.getString(MediaFormat.KEY_MIME);
            codec = MediaCodec.createDecoderByType(mime);
            int codedW = evenUp(trackWidth);
            int codedH = evenUp(trackHeight);
            surfaceTexture.setDefaultBufferSize(codedW, codedH);
            width = codedW;
            height = codedH;
            codec.configure(trackFormat, new Surface(surfaceTexture), null, 0);
            codec.start();
            Log.i(TAG, "surface decoder started mime=" + mime + " dur=" + durationUs
                    + " rot=" + rotation + " size=" + codedW + "x" + codedH
                    + " token=" + token);

            drainLoop();
        } catch (Exception error) {
            Log.w(TAG, "lane failed: " + error);
            state = STATE_ERROR;
        } finally {
            releaseQuietly();
        }
    }

    private SurfaceTexture createSurfaceTexture() {
        SurfaceTexture st = new SurfaceTexture(false);
        token = MediaBridge.registerSurface(st);
        st.setOnFrameAvailableListener(new SurfaceTexture.OnFrameAvailableListener() {
            public void onFrameAvailable(SurfaceTexture texture) {
                // The decoder's own frame time: the texture's timestamp is that of the frame LAST
                // consumed on the render thread, one behind (and stale for good after a paused seek).
                long pts = renderedPtsUs;
                if (pts >= 0) positionUs = pts;
                serial++;
            }
        }, callbackHandler);
        return st;
    }

    private int selectVideoTrack() {
        int count = extractor.getTrackCount();
        for (int i = 0; i < count; i++) {
            try {
                String mime = extractor.getTrackFormat(i).getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("video/")) return i;
            } catch (Exception ignored) {
            }
        }
        return -1;
    }

    private volatile long anchorRealtimeNs;
    private long anchorMediaUs;
    private float pacedRate = 1f;
    private volatile long[] clock;        // {media us, nanoTime} last told by the transport
    private long[] clockUsed;
    private volatile boolean discarding;  // decoding towards landUs, nothing shown
    private volatile long progressNs;     // last sign of life of a running seek
    private long landUs;
    private long lastOutUs = -1;          // newest frame out of the codec since the last flush
    private int heldIdx = -1;             // newest discarded frame: shown if the file ends before the target
    private long heldUs;
    private boolean inputDone, ended, everFed, everOut;
    private long lastShownNs;

    /** Up to this far ahead the decoder simply goes on; further (or back) it starts from a keyframe. */
    private static final long AHEAD_US = 2_000_000L;
    private static final int MAX_SILENT_FLUSHES = 4;

    private void drainLoop() {
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        final long half = guessFrameIntervalUs() / 2;
        int silentFlushes = 0;
        long flushedNs = 0;

        while (running) {
            try {
                // While paused, a running seek is finished before a newer one that would start over
                // from a keyframe: a finger scrubbing back would otherwise never see a picture.
                boolean finishFirst = discarding && !playing && lastOutUs >= 0 && targetUs < lastOutUs - half;
                if (seekPending && !finishFirst && (everOut || !everFed)) {
                    seekPending = false;
                    long want = targetUs;
                    long from = discarding && lastOutUs < 0 ? landUs : lastOutUs;
                    progressNs = System.nanoTime();
                    anchorRealtimeNs = 0;
                    if (ended && renderedPtsUs >= 0 && want >= renderedPtsUs - half) {
                        state = STATE_EOF; // past the last frame, which is showing
                    } else if (!ended && everOut && from >= 0 && want >= from - half && want - from <= AHEAD_US) {
                        landUs = want;
                        if (want > from + half || discarding) {
                            discarding = true;
                            state = STATE_READY_NO_FRAME;
                        } else {
                            state = playing ? STATE_READY_NO_FRAME : STATE_READY_STILL; // already there
                        }
                    } else {
                        landUs = want;
                        restart();
                        flushedNs = System.nanoTime();
                        silentFlushes = 0;
                        Log.d(TAG, "seek -> " + want);
                    }
                }
                // A flush while the codec is warming up can be swallowed: no output at all ever comes.
                // Only that case counts; each try waits longer, then the lane is rebuilt.
                if (discarding && lastOutUs < 0 && System.nanoTime() - flushedNs > (250_000_000L << silentFlushes)) {
                    if (++silentFlushes > MAX_SILENT_FLUSHES) throw new IllegalStateException("decoder gives nothing");
                    restart();
                    flushedNs = System.nanoTime();
                    Log.d(TAG, "seek retry " + silentFlushes + " -> " + landUs);
                }

                if (ended) {
                    if (state != STATE_EOF && !seekPending) state = STATE_EOF;
                    park(10);
                    continue;
                }
                // Paused and no seek pending: park without decoding (last surface image stays).
                if (!playing && !discarding && !seekPending && state != STATE_NOT_READY) {
                    park(8);
                    continue;
                }

                for (int i = 0; i < 8 && !inputDone; i++) {
                    int fed = feedInput();
                    if (fed == 0) break;
                    everFed = true;
                    if (fed < 0) inputDone = true;
                }

                int out = codec.dequeueOutputBuffer(info, 2000);
                if (out < 0) continue; // nothing yet, or a format change (sizes come from the track)
                long pts = info.presentationTimeUs;
                boolean last = (info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0;
                boolean frame = !last || info.size > 0;
                everOut = true;
                if (frame) lastOutUs = pts;
                progressNs = System.nanoTime();

                if (discarding && frame && !last && pts < landUs - half) {
                    dropHeld();
                    heldIdx = out;
                    heldUs = pts;
                    continue;
                }
                if (last) {
                    if (frame) {
                        dropHeld();
                        show(out, pts);
                    } else {
                        codec.releaseOutputBuffer(out, false);
                        if (heldIdx >= 0) { // the target lies past the last frame: that one it is
                            int idx = heldIdx;
                            heldIdx = -1;
                            show(idx, heldUs);
                        }
                    }
                    discarding = false;
                    ended = true;
                    state = STATE_EOF;
                    continue;
                }
                dropHeld();
                discarding = false;
                if (playing && !paceFrame(pts)) {
                    codec.releaseOutputBuffer(out, false);
                    continue;
                }
                show(out, pts);
                state = playing ? STATE_READY_NO_FRAME : STATE_READY_STILL;
            } catch (Exception error) {
                if (!running) return;
                Log.w(TAG, "drain error: " + error);
                state = STATE_ERROR;
                return;
            }
        }
    }

    private void restart() {
        codec.flush(); // every buffer index is void now
        heldIdx = -1;
        seekExtractorForLoad();
        inputDone = false;
        ended = false;
        discarding = true;
        lastOutUs = -1;
        renderedPtsUs = -1;
        if (state == STATE_EOF) state = STATE_READY_NO_FRAME;
    }

    private void dropHeld() {
        if (heldIdx < 0) return;
        int idx = heldIdx;
        heldIdx = -1;
        codec.releaseOutputBuffer(idx, false);
    }

    private void show(int idx, long pts) {
        renderedPtsUs = pts; // before the release: the frame callback reads it
        codec.releaseOutputBuffer(idx, true);
        lastShownNs = System.nanoTime();
    }

    /**
     * Waits until the frame is due on the transport's clock. False = do not show it: a seek came, or the
     * picture is behind and catches up by skipping (after a slow screen frame), at least 8 pictures a
     * second still shown. It never settles for being late: that left the picture behind for good, and the
     * transport then repaired it with a full seek.
     */
    private boolean paceFrame(long pts) {
        float speed = MediaBridge.rate;
        if (speed != pacedRate) {
            pacedRate = speed;
            anchorRealtimeNs = 0;
        }
        if (anchorRealtimeNs == 0) {
            anchorRealtimeNs = System.nanoTime();
            anchorMediaUs = pts;
            clockUsed = clock;
        }
        while (running && !seekPending) {
            long[] c = clock;
            if (c != null && c != clockUsed) {
                clockUsed = c;
                long mine = anchorMediaUs + (long) ((c[1] - anchorRealtimeNs) / 1000.0 * speed);
                long off = c[0] - mine;
                anchorMediaUs += Math.abs(off) > 100_000L ? off : off / 8;
            }
            long now = System.nanoTime();
            long lateNs = now - anchorRealtimeNs - (long) ((pts - anchorMediaUs) * 1000.0 / speed);
            if (lateNs >= 0 || !playing) return lateNs < 60_000_000L || now - lastShownNs > 125_000_000L;
            park(Math.max(1, Math.min(4, -lateNs / 1_000_000L)));
        }
        return false;
    }

    /** 1 = fed, 0 = the codec has no room now, -1 = end of the file reached. */
    private int feedInput() {
        int idx = codec.dequeueInputBuffer(0);
        if (idx < 0) return 0;
        java.nio.ByteBuffer input = codec.getInputBuffer(idx);
        int size = input == null ? -1 : extractor.readSampleData(input, 0);
        if (size < 0) {
            codec.queueInputBuffer(idx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
            return -1;
        }
        codec.queueInputBuffer(idx, 0, size, extractor.getSampleTime(), 0);
        extractor.advance();
        return 1;
    }

    /**
     * Loads the extractor for the pending seek at the sync frame at or BEFORE the target;
     * drainLoop then discards every frame before the target, so the first presented frame is
     * exactly the one under the playhead.
     */
    private void seekExtractorForLoad() {
        if (extractor == null) return;
        // ALWAYS the previous sync frame (2026-11-27). CLOSEST_SYNC picks the keyframe AFTER
        // the target whenever that one is nearer, and a frame past the target is never
        // discarded - so the lane started up to a whole GOP (~2 s) ahead of the playhead (the
        // "cut" at the start of playback) and the transport's landing check could never pass
        // (endless RETRY = frozen picture and sound). Decoding forward from the previous
        // keyframe and discarding up to the target is the only exact seek.
        try {
            extractor.seekTo(landUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
        } catch (Exception error) {
            Log.w(TAG, "previous-sync seek failed: " + error);
        }
    }

    private long guessFrameIntervalUs() {
        try {
            int fps = (int) optLong(extractor.getTrackFormat(selectVideoTrack()),
                    MediaFormat.KEY_FRAME_RATE, 0);
            if (fps > 0 && fps < 240) return 1_000_000L / fps;
        } catch (Exception ignored) {
        }
        return 33_333L;
    }

    private static int evenUp(int v) {
        return (v + 1) & ~1;
    }

    private static long optLong(MediaFormat format, String key, long fallback) {
        try {
            if (format.containsKey(key)) return format.getLong(key);
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private static int optInt(MediaFormat format, String key, int fallback) {
        try {
            if (format.containsKey(key)) return format.getInteger(key);
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private void park(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            running = false;
        }
    }

    private void releaseQuietly() {
        MediaCodec c = codec;
        codec = null;
        if (c != null) {
            try {
                c.stop();
            } catch (Exception ignored) {
            }
            try {
                c.release();
            } catch (Exception ignored) {
            }
        }
        MediaExtractor e = extractor;
        extractor = null;
        if (e != null) {
            try {
                e.release();
            } catch (Exception ignored) {
            }
        }
        // The Surface remains valid until the plugin's DETACH frees the SurfaceTexture;
        // the codec must outlive nothing else, so stop() above already cut the feed.
    }
}
