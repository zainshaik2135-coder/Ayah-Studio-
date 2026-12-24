package com.ayahstudio.decoder;

import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.util.Log;

import java.io.File;

/**
 * Audio playback via Android MediaPlayer - the platform's own buffered, threaded
 * decode+render pipeline. No custom AudioTrack, no PCM marshalling, no worker thread.
 * MediaPlayer is thread-safe for start/pause/seekTo/setVolume; position polling uses
 * getCurrentPosition(). A file with no audio track fails prepare silently (valid).
 */
final class AudioLane {
    private static final String TAG = "AyahAudio";

    static final int STATE_ERROR = -2;
    static final int STATE_NOT_READY = -1;
    static final int STATE_READY = 0;
    static final int STATE_EOF = -3;

    private final String path;
    private volatile int state = STATE_NOT_READY;
    private volatile boolean muted;
    /** The clip's own sound level 0..1 (clip volume). */
    private volatile float gain = 1f;
    private volatile boolean prepared;
    private MediaPlayer player;

    // Single-flight seek state: MediaPlayer drops a seekTo issued while another is
    // still in progress, so only the newest target is kept and applied on completion.
    private volatile long seekTargetMs = -1;
    private volatile long appliedSeekMs = -1;
    private volatile boolean seekInFlight;

    // Seek-before-start: start() used to run in the same instant as an asynchronous
    // seekTo, so the audio began sounding from the OLD position and only jumped when
    // the seek landed (0.3-0.9 s later, with an audible gulp). Every "start at time T"
    // command now arms this flag instead and start() happens from onSeekComplete.
    private volatile boolean startWhenLanded;
    // Survives a silent seek drop: a start request re-arms the seek after a beat
    // until the position really is at the target (bounded by the C# verify loop).
    private volatile long startArmNs;

    AudioLane(String path) {
        this.path = path;
    }

    void start() {
        try {
            File file = new File(path);
            if (!file.isFile()) {
                state = STATE_ERROR;
                return;
            }
            player = new MediaPlayer();
            player.setAudioStreamType(AudioManager.STREAM_MUSIC);
            player.setDataSource(path);
            player.setOnPreparedListener(new MediaPlayer.OnPreparedListener() {
                public void onPrepared(MediaPlayer mp) {
                    prepared = true;
                    state = STATE_READY;
                    applyVolume();
                    Log.i(TAG, "prepared dur=" + mp.getDuration() + "ms");
                }
            });
            player.setOnErrorListener(new MediaPlayer.OnErrorListener() {
                public boolean onError(MediaPlayer mp, int what, int extra) {
                    Log.w(TAG, "MediaPlayer error " + what + "/" + extra);
                    state = STATE_ERROR;
                    return true;
                }
            });
            player.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                public void onCompletion(MediaPlayer mp) {
                    state = STATE_EOF;
                }
            });
            player.setOnSeekCompleteListener(new MediaPlayer.OnSeekCompleteListener() {
                public void onSeekComplete(MediaPlayer mp) {
                    seekInFlight = false;
                    long pending = seekTargetMs;
                    if (pending >= 0 && pending != appliedSeekMs) {
                        // A newer target was requested while this seek was in flight:
                        // apply it now, otherwise the seek would be silently lost.
                        requestSeek(pending);
                    } else {
                        Log.i(TAG, "seek landed at " + (pending >= 0 ? pending : appliedSeekMs) + "ms");
                        // A start command was waiting for this position: begin now, so
                        // playback never sounds from the position the seek replaced.
                        if (startWhenLanded) startIfArmed();
                    }
                }
            });
            player.prepareAsync();
        } catch (Exception error) {
            Log.w(TAG, "start failed: " + error);
            state = STATE_ERROR;
        }
    }

    void playFromUs(long startUs) {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        try {
            startArmNs = System.nanoTime();
            startWhenLanded = true;
            requestSeek(startUs / 1000);
            // The seek may have landed synchronously (same position / already there):
            // in that case onSeekComplete never fires and nothing would start.
            if (seekLanded(startUs / 1000)) startIfArmed();
        } catch (Exception error) {
            Log.w(TAG, "playFromUs failed: " + error);
        }
    }

    /** Pre-positions a paused player on the clip start so a later startNow() is instant. */
    void primeTo(long us) {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        startWhenLanded = false;
        requestSeek(us / 1000);
    }

    /** True once the primed seek has landed. */
    boolean isPrimed(long us) {
        return prepared && !seekInFlight && seekLanded(us / 1000);
    }

    private float appliedRate = 1f;

    /**
     * Applies MediaBridge.rate while playing only: setPlaybackParams on a paused MediaPlayer
     * starts it. Called after every start and when the speed changes. No-op at an unchanged rate.
     */
    void applyRate() {
        MediaPlayer mp = player;
        float want = MediaBridge.rate;
        if (mp == null || !prepared || want == appliedRate || android.os.Build.VERSION.SDK_INT < 23) return;
        try {
            if (!mp.isPlaying()) return;
            mp.setPlaybackParams(mp.getPlaybackParams().setSpeed(want));
            appliedRate = want;
        } catch (Exception error) {
            Log.w(TAG, "setRate failed: " + error);
        }
    }

    /** Starts from where primeTo() left the player (no seek). */
    void startNow() {
        startWhenLanded = false;
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        try {
            if (!mp.isPlaying()) mp.start();
            applyRate();
            applyVolume();
        } catch (Exception error) {
            Log.w(TAG, "startNow failed: " + error);
        }
    }

    void pause() {
        startWhenLanded = false;
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        try {
            if (mp.isPlaying()) mp.pause();
        } catch (Exception ignored) {
        }
    }

    void seekToUs(long us) {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        requestSeek(us / 1000);
    }

    /**
     * Re-align the audio to a video lane that already landed its seek and kept
     * playing. Uses the single-flight requestSeek so a burst of video-driven
     * corrections cannot machine-gun MediaPlayer (it silently drops seeks that
     * arrive while one is in flight, which is how the audio ended up ~14 s
     * behind the picture).
     */
    void snapToUs(long us) {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        try {
            startArmNs = System.nanoTime();
            startWhenLanded = true;
            requestSeek(us / 1000);
            if (seekLanded(us / 1000)) startIfArmed();
        } catch (Exception error) {
            Log.w(TAG, "snapToUs failed: " + error);
        }
    }

    /**
     * Called from the C# verify loop while a snapped/started audio is unconfirmed.
     * Re-arms a start request that was silently dropped by MediaPlayer (the seek of
     * a start command never landed, so no start ever happened). Returns true when
     * the request was re-issued.
     */
    boolean retryStartIfStalled(long targetUs, long graceMs) {
        MediaPlayer mp = player;
        if (mp == null || !prepared || !startWhenLanded) return false;
        if (System.nanoTime() - startArmNs < graceMs * 1_000_000L) return false;
        startArmNs = System.nanoTime();
        requestSeek(targetUs / 1000);
        if (seekLanded(targetUs / 1000)) startIfArmed();
        return true;
    }

    /** True while a start command is armed but the player has not begun yet. */
    boolean isStartArmed() {
        return startWhenLanded;
    }

    // Starts only when the armed seek has actually landed, so the first audible
    // sample is the target position - never the old one.
    private void startIfArmed() {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        startWhenLanded = false;
        try {
            if (!mp.isPlaying()) mp.start();
            applyRate();
            applyVolume();
            Log.i(TAG, "started at target " + appliedSeekMs + "ms");
        } catch (Exception error) {
            Log.w(TAG, "start failed: " + error);
        }
    }

    private boolean seekLanded(long targetMs) {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return false;
        try {
            return Math.abs(mp.getCurrentPosition() - targetMs) <= 120; // <2 frames of slack
        } catch (Exception error) {
            return false;
        }
    }

    /**
     * MediaPlayer.seekTo(int) is asynchronous and single-flight; issuing another
     * while one is pending is dropped without any callback. Only the newest target
     * is kept, and it is applied from onSeekComplete (or retried by the caller via
     * positionUs / seekLandedUs). For the API >= 26 path a timed exact seek lands
     * far more reliably than the default sync-mode guess.
     */
    private synchronized void requestSeek(long targetMs) {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return;
        seekTargetMs = targetMs;
        if (seekInFlight) return; // it will be picked up by onSeekComplete
        try {
            seekInFlight = true;
            appliedSeekMs = targetMs;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                mp.seekTo(targetMs, MediaPlayer.SEEK_CLOSEST);
            } else {
                mp.seekTo((int) targetMs);
            }
            Log.i(TAG, "seek -> " + targetMs + "ms");
        } catch (Exception error) {
            seekInFlight = false;
            Log.w(TAG, "seek failed: " + error);
        }
    }

    /** True once the player position is within tolerance of the last requested target. */
    boolean seekLandedUs(long targetUs, long toleranceUs) {
        long position = positionUs();
        if (position < 0) return false;
        return Math.abs(position - targetUs) <= toleranceUs;
    }

    void setMuted(boolean m) {
        muted = m;
        applyVolume();
    }

    void setGain(float g) {
        gain = Math.max(0f, Math.min(1f, g));
        applyVolume();
    }

    /** Set when a seek request has been issued and has not been confirmed landed. */
    boolean isSeekPending() {
        return seekInFlight || (seekTargetMs >= 0 && !seekLanded(seekTargetMs));
    }

    /** True while a "start at position" command is still waiting for its seek to land. */
    boolean isStartPending() {
        return startWhenLanded;
    }

    void shutdown() {
        prepared = false;
        seekInFlight = false;
        seekTargetMs = -1;
        appliedSeekMs = -1;
        startWhenLanded = false;
        MediaPlayer mp = player;
        player = null;
        if (mp != null) {
            try {
                mp.stop();
            } catch (Exception ignored) {
            }
            try {
                mp.release();
            } catch (Exception ignored) {
            }
        }
        state = STATE_NOT_READY;
    }

    int pollState() {
        return state;
    }

    long positionUs() {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return -1;
        try {
            return mp.getCurrentPosition() * 1000L;
        } catch (Exception e) {
            return -1;
        }
    }

    long durationUs() {
        MediaPlayer mp = player;
        if (mp == null || !prepared) return 0;
        try {
            return mp.getDuration() * 1000L;
        } catch (Exception e) {
            return 0;
        }
    }

    private void applyVolume() {
        MediaPlayer mp = player;
        if (mp == null) return;
        float vol = muted ? 0f : gain;
        try {
            mp.setVolume(vol, vol);
        } catch (Exception ignored) {
        }
    }
}
