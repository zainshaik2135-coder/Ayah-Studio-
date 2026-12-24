package com.ayahstudio.decoder;

import android.graphics.SurfaceTexture;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.util.Log;

import java.io.File;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * JNI surface for the native media lane (contract: method names are referenced from
 * C# AndroidJavaObject calls - do not rename). All times are microseconds. Commands
 * are non-blocking; media-level failures surface as error codes, never as Java
 * exceptions into Unity frames.
 */
public final class MediaBridge {
    private static final String TAG = "AyahProbe";

    // Surface registry: the render-thread native plugin resolves the lane's
    // SurfaceTexture by token (it cannot receive jobject parameters from C#).
    private static final ConcurrentHashMap<Long, SurfaceTexture> SURFACES =
            new ConcurrentHashMap<Long, SurfaceTexture>();
    private static final AtomicLong TOKENS = new AtomicLong();

    static long registerSurface(SurfaceTexture surface) {
        long token = TOKENS.incrementAndGet();
        SURFACES.put(Long.valueOf(token), surface);
        return token;
    }

    static void unregisterSurface(long token) {
        if (token != 0) SURFACES.remove(Long.valueOf(token));
    }

    // Export: the video encoder's input Surface, handed to the native plugin by token too.
    private static final ConcurrentHashMap<Long, android.view.Surface> ENCODER_SURFACES =
            new ConcurrentHashMap<Long, android.view.Surface>();

    static long registerEncoderSurface(android.view.Surface surface) {
        long token = TOKENS.incrementAndGet();
        ENCODER_SURFACES.put(Long.valueOf(token), surface);
        return token;
    }

    static void unregisterEncoderSurface(long token) {
        if (token != 0) ENCODER_SURFACES.remove(Long.valueOf(token));
    }

    /** Called from native code on Unity's render thread; null when the export is gone. */
    public static android.view.Surface takeEncoderSurface(long token) {
        return ENCODER_SURFACES.get(Long.valueOf(token));
    }

    /** Called from native code on Unity's render thread; null when the lane is gone. */
    public static SurfaceTexture takeSurface(long token) {
        return SURFACES.get(Long.valueOf(token));
    }

    /**
     * Reads the container duration with a MediaExtractor - no codec is created, so a
     * probe can never compete with the playback decoder (the collision that stalled
     * Unity's VideoPlayer-based probing).
     *
     * @return duration &gt; 0 on success, -1 if the file is missing, -2 if the container
     *         cannot be opened or carries no A/V track.
     */
    public static long probeDurationUs(String path) {
        long packed = probeMedia(path);
        return packed > 0 ? (packed & 0xFFFFFFFFL) : packed;
    }

    /**
     * Same single extractor pass as probeDurationUs, but the coded pixel size comes back
     * with it so the project canvas can match the video's real shape.
     *
     * @return 0 &lt; packed on success: low 32 bits = durationUs, bits 32-47 = width,
     *         bits 48-63 = height. -1 if the file is missing, -2 if it cannot be opened
     *         or carries no A/V track.
     */
    public static long probeMedia(String path) {
        if (path == null) return -2;
        File file = new File(path);
        if (!file.isFile()) return -1;

        MediaExtractor extractor = new MediaExtractor();
        try {
            extractor.setDataSource(path);
            long durationUs = 0;
            boolean hasMedia = false;
            int videoWidth = 0;
            int videoHeight = 0;
            int tracks = extractor.getTrackCount();
            for (int i = 0; i < tracks; i++) {
                MediaFormat format = extractor.getTrackFormat(i);
                String mime = format.getString(MediaFormat.KEY_MIME);
                if (mime == null || !(mime.startsWith("video/") || mime.startsWith("audio/")))
                    continue;
                hasMedia = true;
                if (format.containsKey(MediaFormat.KEY_DURATION)) {
                    try {
                        durationUs = Math.max(durationUs, format.getLong(MediaFormat.KEY_DURATION));
                    } catch (Exception ignored) {
                    }
                }
                // Prefer the video track's size; audio tracks carry no rotation-corrected frame.
                if (mime.startsWith("video/") && videoWidth == 0) {
                    try {
                        int w = format.getInteger(MediaFormat.KEY_WIDTH);
                        int h = format.getInteger(MediaFormat.KEY_HEIGHT);
                        // rotation-degrees 90/270 means the displayed frame is transposed.
                        int rotation = 0;
                        if (format.containsKey("rotation-degrees")) {
                            try {
                                rotation = format.getInteger("rotation-degrees");
                            } catch (Exception ignored) {
                            }
                        }
                        if (rotation == 90 || rotation == 270) {
                            videoWidth = h;
                            videoHeight = w;
                        } else {
                            videoWidth = w;
                            videoHeight = h;
                        }
                    } catch (Exception ignored) {
                    }
                }
            }
            if (!hasMedia || durationUs <= 0) {
                Log.w(TAG, "no playable track or duration in " + file.getName());
                return -2;
            }
            if (videoWidth < 0) videoWidth = 0;
            if (videoHeight < 0) videoHeight = 0;
            if (videoWidth > 0xFFFF) videoWidth = 0xFFFF;
            if (videoHeight > 0xFFFF) videoHeight = 0xFFFF;
            return durationUs
                    | ((long) (videoWidth & 0xFFFF) << 32)
                    | ((long) (videoHeight & 0xFFFF) << 48);
        } catch (Exception error) {
            Log.w(TAG, "probe failed for " + file.getName() + ": " + error);
            return -2;
        } finally {
            try {
                extractor.release();
            } catch (Exception ignored) {
            }
        }
    }

    // --- instance lane (one open media at a time; Unity holds one bridge) ---

    private volatile SurfaceVideoLane video;
    private volatile AudioLane audio;

    public MediaBridge() {
    }

    /** Starts both lanes; readiness and failures surface through poll(), never here. */
    public void open(String path) {
        close();
        SurfaceVideoLane v = new SurfaceVideoLane(path);
        AudioLane a = new AudioLane(path);
        a.setGain(gain);
        video = v;
        audio = a;
        v.start();
        a.start();
    }

    public void playFromUs(long startUs) {
        SurfaceVideoLane v = video;
        AudioLane a = audio;
        if (v != null) v.playFromUs(startUs);
        if (a != null) a.playFromUs(startUs);
    }

    /**
     * "Start playback of the timeline at us" - the single entry point the transport uses
     * on a play edge. Both lanes are re-anchored to the SAME position and the audio is
     * begun only after its seek has landed (seek-before-start), so the first audible
     * sample matches the first visible frame. playFromUs/timelineStart previously ran
     * mp.start() in the same instant as an asynchronous seekTo, which is exactly the
     * "sound 2-3 s away from the picture after scrolling the timeline" bug.
     */
    public void startFromUs(long startUs) {
        SurfaceVideoLane v = video;
        AudioLane a = audio;
        if (v != null) v.playFromUs(startUs);
        if (a != null) {
            startAudioWhenLanded = true;
            startAudioTargetUs = startUs;
            a.playFromUs(startUs);
        }
    }

    /**
     * Re-anchors the audio lane only, for a video lane that already landed and is
     * pacing at the target. The audio restarts from a seek that is confirmed to have
     * landed, never from the position it happened to be left at.
     */
    public void snapAudioFromUs(long startUs) {
        AudioLane a = audio;
        if (a == null) return;
        startAudioWhenLanded = false;
        a.snapToUs(startUs);
    }

    /**
     * Drift repair while playing: the audio is brought back to the video's position.
     * Both lanes keep running, so this can never desync the picture.
     */
    public void snapAudioToUs(long us) {
        AudioLane a = audio;
        if (a == null) return;
        startAudioWhenLanded = false;
        startAudioTargetUs = us;
        a.snapToUs(us);
    }

    /**
     * Re-issues a start/snap whose MediaPlayer seek never landed (the platform drops
     * seeks silently). Returns true when a new request was issued.
     */
    public boolean retryAudioStart() {
        AudioLane a = audio;
        if (a == null || !startAudioWhenLanded) return false;
        return a.retryStartIfStalled(startAudioTargetUs, 400L);
    }

    /** True while an audio start command is still waiting for its seek to land. */
    public boolean audioStartPending() {
        AudioLane a = audio;
        return startAudioWhenLanded || (a != null && a.isStartPending());
    }

    private volatile boolean startAudioWhenLanded;
    private volatile long startAudioTargetUs = -1;

    public void pause() {
        SurfaceVideoLane v = video;
        AudioLane a = audio;
        startAudioWhenLanded = false;
        if (v != null) v.pause();
        if (a != null) a.pause();
    }

    /**
     * Stop only the audio lane. Used while the playhead is being dragged: the video
     * follows the drag frame by frame and the audio is re-aligned once on release,
     * so it never receives a burst of seeks (MediaPlayer drops those silently).
     */
    public void pauseAudioOnly() {
        startAudioWhenLanded = false;
        AudioLane a = audio;
        if (a != null) a.pause();
    }

    public void seekToUs(long us) {
        SurfaceVideoLane v = video;
        AudioLane a = audio;
        if (v != null) v.seekToUs(us);
        if (a != null) a.seekToUs(us);
    }

    /** Video-only seek: drift correction must never interrupt the audio lane. */
    public void seekVideoToUs(long us) {
        SurfaceVideoLane v = video;
        if (v != null) v.seekToUs(us);
    }

    /** The transport's clock, every frame while it runs: the picture is paced on it. */
    public void clockUs(long us) {
        SurfaceVideoLane v = video;
        if (v != null) v.clockUs(us);
    }

    /** A video seek is still decoding towards its target: wait for it, never start it over. */
    public boolean seekBusy() {
        SurfaceVideoLane v = video;
        return v != null && v.seekBusy();
    }

    /** Video-only play: used after watchdog recovery so audio is never restarted. */
    public void playVideoFromUs(long startUs) {
        SurfaceVideoLane v = video;
        if (v != null) v.playFromUs(startUs);
    }

    /**
     * Audio-only restart after a seek that landed while the video lane kept playing.
     * Kept under this name for the JNI contract; it now delegates to the seek-before-
     * start path, so re-aligning the audio can never sound from a stale position.
     */
    public void playAudioFromUs(long startUs) {
        AudioLane a = audio;
        if (a != null) a.snapToUs(startUs);
        startAudioWhenLanded = a != null;
        startAudioTargetUs = startUs;
    }

    /** Restart only the video lane (watchdog recovery); audio keeps playing untouched. */
    public void recoverVideo() {
        SurfaceVideoLane old = video;
        String path = old != null ? old.path() : null;
        video = null;
        if (old != null) old.shutdown();
        if (path != null) {
            SurfaceVideoLane v = new SurfaceVideoLane(path);
            video = v;
            v.start();
        }
    }

    // --- clip-boundary prefetch -------------------------------------------------
    // A second decoder (and MediaPlayer) is warmed for the clip that plays next so the
    // boundary costs no prepare pause. Tablets expose few hardware decoders, so every
    // step here is allowed to fail: a refused third codec must degrade to the plain
    // open() path, never break playback.

    private volatile SurfaceVideoLane standbyVideo;
    private volatile AudioLane standbyAudio;
    private volatile String standbyPath;

    /** Warms the next clip without touching the one that is playing. */
    public void prepareNext(String path) {
        if (path == null) return;
        if (path.equals(standbyPath)) return;            // already warm
        clearStandby();
        try {
            SurfaceVideoLane v = new SurfaceVideoLane(path);
            standbyVideo = v;
            v.start();
            AudioLane a = new AudioLane(path);
        a.setGain(gain);
            standbyAudio = a;
            a.start();
            standbyPath = path;
            Log.i(TAG, "prefetch started for " + new File(path).getName());
        } catch (Throwable error) {
            // No free decoder on this device: abandon the standby and keep playing.
            Log.w(TAG, "prefetch unavailable, continuing without it: " + error);
            clearStandbyInternal();
        }
    }

    /** State of the warm lane: -1 none, 1 still preparing, 0 ready to promote. */
    public int standbyState() {
        SurfaceVideoLane v = standbyVideo;
        if (v == null) return -1;
        int state = v.pollState();
        if (state == SurfaceVideoLane.STATE_ERROR) return -1;
        if (state == SurfaceVideoLane.STATE_NOT_READY) return 1;
        return 0;
    }

    private volatile long standbyPrimedUs = -1;

    /** Seeks the warm lane (video still frame + paused audio) onto the next clip's start. */
    public void primeStandby(long us) {
        SurfaceVideoLane v = standbyVideo;
        AudioLane a = standbyAudio;
        if (v == null || standbyPrimedUs == us) return;
        standbyPrimedUs = us;
        v.seekToUs(us);
        if (a != null) a.primeTo(us);
    }

    /** True when the warm video shows the primed frame and its audio is parked on the start. */
    public boolean standbyPrimed(long us) {
        SurfaceVideoLane v = standbyVideo;
        AudioLane a = standbyAudio;
        long primed = standbyPrimedUs;
        if (v == null || primed < 0 || Math.abs(primed - us) > 150_000L) {
            noteNotPrimed("target v=" + (v != null) + " primed=" + primed + " us=" + us);
            return false;
        }
        if (v.pollState() != SurfaceVideoLane.STATE_READY_STILL) {
            noteNotPrimed("video state=" + v.pollState());
            return false;
        }
        long pos = v.renderedPositionUs();
        if (pos < 0 || Math.abs(pos - primed) > 100_000L) {
            noteNotPrimed("video pos=" + pos + " primed=" + primed);
            return false;
        }
        boolean audioOk = a == null || a.pollState() == AudioLane.STATE_ERROR || a.isPrimed(primed);
        if (!audioOk) noteNotPrimed("audio not primed (state=" + a.pollState() + ")");
        return audioOk;
    }

    private String lastNotPrimed;
    private void noteNotPrimed(String why) {
        if (why.equals(lastNotPrimed)) return;
        lastNotPrimed = why;
        Log.i(TAG, "standby not primed: " + why);
    }

    /** Gapless boundary: promote the primed lane and start it with no seek. */
    public boolean promoteStandbyPlaying(String path, long us) {
        if (!standbyPrimed(us)) {
            Log.i(TAG, "gapless promote refused: standby not primed (us=" + us + " primed=" + standbyPrimedUs + ")");
            return false;
        }
        if (!promoteStandby(path)) return false;
        SurfaceVideoLane v = video;
        AudioLane a = audio;
        startAudioWhenLanded = false;
        if (a != null) { a.setMuted(false); a.startNow(); }
        if (v != null) v.resumeInPlace();
        return true;
    }

    /**
     * Swaps the warm lane in as the active one. Returns false when the standby is not
     * usable, so C# can fall back to open() instead of stalling on nothing.
     */
    public boolean promoteStandby(String path) {
        SurfaceVideoLane warm = standbyVideo;
        if (warm == null || (path != null && !path.equals(standbyPath))) return false;
        if (warm.pollState() != SurfaceVideoLane.STATE_READY_NO_FRAME
                && warm.pollState() != SurfaceVideoLane.STATE_READY_STILL) {
            return false;
        }

        SurfaceVideoLane oldVideo = video;
        AudioLane oldAudio = audio;

        video = warm;
        audio = standbyAudio;
        standbyVideo = null;
        standbyAudio = null;
        standbyPath = null;

        // Release the outgoing pair only after the swap so the transport never sees null.
        if (oldVideo != null) oldVideo.shutdown();
        if (oldAudio != null) oldAudio.shutdown();
        Log.i(TAG, "promoted prefetched clip; boundary had no prepare pause");
        return true;
    }

    /** Drops the standby so no decoder is left holding a codec slot. */
    public void clearStandby() {
        clearStandbyInternal();
    }

    private void clearStandbyInternal() {
        standbyPrimedUs = -1;
        SurfaceVideoLane v = standbyVideo;
        AudioLane a = standbyAudio;
        standbyVideo = null;
        standbyAudio = null;
        standbyPath = null;
        if (v != null) {
            try { v.shutdown(); } catch (Throwable ignored) { }
        }
        if (a != null) {
            try { a.shutdown(); } catch (Throwable ignored) { }
        }
    }

    /**
     * Playback speed shared by every lane (active and standby): frames are paced at it and
     * MediaPlayer plays at it (time-stretched, pitch kept). 1 = normal. New method; existing
     * JNI names are untouched.
     */
    static volatile float rate = 1f;

    public void setRate(float r) {
        if (r < 0.25f) r = 0.25f;
        if (r > 2f) r = 2f;
        rate = r;
        AudioLane a = audio;
        if (a != null) a.applyRate();
    }

    /** Clip volume of the playing clip's own sound (0..1); kept for lanes opened later. */
    private volatile float gain = 1f;

    public void setVolume(float volume) {
        gain = volume;
        AudioLane a = audio;
        if (a != null) a.setGain(volume);
    }

    public void setMuted(boolean muted) {
        AudioLane a = audio;
        if (a != null) a.setMuted(muted);
    }

    public void close() {
        clearStandbyInternal();
        SurfaceVideoLane v = video;
        AudioLane a = audio;
        video = null;
        audio = null;
        if (v != null) v.shutdown();
        if (a != null) a.shutdown();
    }

    public void release() {
        close();
    }

    public int poll() {
        SurfaceVideoLane lane = video;
        return lane == null ? SurfaceVideoLane.STATE_ERROR : lane.pollState();
    }

    public long durationUs() {
        SurfaceVideoLane lane = video;
        return lane == null ? 0 : lane.durationUs();
    }

    public long positionUs() {
        SurfaceVideoLane lane = video;
        if (lane == null) return -1;
        long pos = lane.positionUs();
        // A just-promoted standby has rendered its frame but the GL texture has not consumed it
        // yet, so the texture timestamp is still 0. Report the decoder's own frame time instead,
        // or C# sees "not landed" and seeks (the 1 s stall after a gapless promote).
        if (pos <= 0) {
            long rendered = lane.renderedPositionUs();
            if (rendered > 0) return rendered;
        }
        return pos;
    }

    public long frameSerial() {
        SurfaceVideoLane lane = video;
        return lane == null ? 0 : lane.frameSerial();
    }

    /** MediaBridge token of the lane's current SurfaceTexture; 0 until the lane creates it. */
    public long surfaceToken() {
        SurfaceVideoLane lane = video;
        return lane == null ? 0 : lane.surfaceToken();
    }

    public int frameWidth() {
        SurfaceVideoLane lane = video;
        return lane == null ? 0 : lane.frameWidth();
    }

    public int frameHeight() {
        SurfaceVideoLane lane = video;
        return lane == null ? 0 : lane.frameHeight();
    }

    public int rotationDegrees() {
        SurfaceVideoLane lane = video;
        return lane == null ? 0 : lane.rotationDegrees();
    }

    // --- audio lane getters ---

    public int audioPoll() {
        AudioLane a = audio;
        return a == null ? AudioLane.STATE_NOT_READY : a.pollState();
    }

    public long audioPositionUs() {
        AudioLane a = audio;
        return a == null ? -1 : a.positionUs();
    }

    public long audioDurationUs() {
        AudioLane a = audio;
        return a == null ? 0 : a.durationUs();
    }

    /**
     * True while the audio lane has an unconfirmed seek outstanding. The C# transport
     * uses this to retry instead of trusting a fire-and-forget MediaPlayer.seekTo,
     * which silently drops requests issued while another is in flight.
     */
    public boolean audioSeekPending() {
        AudioLane a = audio;
        return a != null && a.isSeekPending();
    }
}
