using System;
using UnityEngine;

namespace AyahStudio.Media.Playback
{
    /// <summary>
    /// Android video lane, surface path: drives the native MediaCodec lane through
    /// MediaBridge and asks the AyahSurface plugin (render thread) to draw each
    /// GPU-visible frame straight into the transport's output RenderTexture. No CPU
    /// pixel copies; the hardware sampler does the YUV conversion.
    /// </summary>
    public sealed class AndroidSurfaceVideoLane : IVideoLaneBackend
    {
        private const int StateError = -2;
        private const int StateNotReady = -1;
        private const int StateReady = 0;
        private const int StateStill = 2;
        private const int StateEof = -3;

        private const float StallRecoverSeconds = 1.25f;
        private const float SeekHoldSeconds = 2.5f;
        /// <summary>
        /// Point at which the clock is released even though the picture has not landed. Short
        /// enough that a stubborn seek never freezes the preview; the drift check below then
        /// re-commands it, so the transport self-corrects instead of hanging.
        /// </summary>
        private const float SeekSoftReleaseSeconds = 1.0f;
        private const float SeekRetrySeconds = 0.7f;
        private const int MaxAudioSnapRetries = 4;
        // A far keyframe (8 s apart in many downloads) needs a second or more of decoding: wait for it.
        private const float BusySeekSeconds = 8f;
        // While playing, the lane paces itself on our clock and catches up by skipping; only a real jump seeks.
        private const double PlayingSeekSeconds = 1.5;
        private const float NotReadySeconds = 4f;
        private const double ResyncToleranceSeconds = TimelinePlayer.ResyncToleranceSeconds;

        /// <summary>
        /// How close the VIDEO must land to a seek target before the transport releases its
        /// clock hold. Deliberately far tighter than the drift window: this is what decides
        /// whether picture and sound can be a couple of seconds apart.
        /// </summary>
        private const double VideoLandToleranceSeconds = PlaybackSync.VideoLandToleranceSeconds;

        /// <summary>
        /// Worst picture/sound offset tolerated while playing before the audio is re-anchored.
        /// 0.12 s is below the ~0.1 s lip-sync perceptibility threshold; the old 0.25 s let a
        /// visibly out-of-sync soundtrack through.
        /// </summary>
        private const double AudioSyncWindowSeconds = PlaybackSync.AudioSyncWindowSeconds;

        /// <summary>
        /// Audio positions below this are MediaPlayer's "not started yet" placeholder, not a
        /// real position (0 is a legitimate start-of-clip position, so the check is not >= 0).
        /// </summary>
        private const double AudioUnknownBelowSeconds = PlaybackSync.AudioUnknownBelowSeconds;

        private readonly AndroidJavaObject _bridge;
        private readonly AyahRequestPool _pool = new AyahRequestPool();
        private RenderTexture _output;

        private string _openedPath;
        private string _standbyPath;
        private float _frameWidth;
        private float _frameHeight;
        private bool _nativePlaying;
        private long _attachedToken;
        private long _lastPumpedSerial;
        private long _lastSeenSerial = -1;
        private RenderTexture _lastDrawnOutput;
        private bool _pluginMissingLogged;

        private float _stallSeconds;
        private double _lastExpectedTime;
        private bool _lastMuted;
        /// <summary>
        /// True when the pending seek is a clock-hold seek (play edge / drift while playing).
        /// A SCRUB seek clears it: the clock keeps following the finger, so a slow still-frame
        /// decode can never freeze the preview during a drag.
        /// </summary>
        private bool _holdClock = true;
        private float _seekCooldown;
        private double _pendingSeek = -1;
        private float _seekWaitSeconds;
        private float _seekRetrySeconds;
        private bool _snapAudioOnLanding;
        private bool _pendingExpectsVideo = true;
        private bool _audioHeldForDrag;
        private double _audioSnapTarget = -1;
        private float _audioSnapWaitSeconds;
        private int _audioSnapRetries;
        private float _dbgTimer;
        // Frame serial when the current clock-hold seek was issued. Such a seek only counts as
        // landed on a frame published AFTER it: a play edge on the paused frame otherwise
        // "landed" on the stale still image in 10 ms, before the decoder had restarted.
        private long _seekIssueSerial = -1;
        // Seconds left in which steady-state audio drift repair stays quiet after the audio was
        // (re)started. AudioTrack start-up latency looked like drift and was "repaired" by a
        // forward snap - an audible cut in the first second of playback.
        private float _audioStartGrace;
        private const float AudioStartGraceSeconds = 0.75f;
        // MUTED AUDIO PRE-ROLL (2026-11-27, STK logs). Starting MediaPlayer from paused has a
        // variable delay before it really runs (~0.3 s cold, less warm), so audio started at the
        // landed frame trailed the picture and was then re-seeked ~0.8 s in - a stutter on every
        // Play. A guessed start lead overshot and was re-seeked BACK (the "first second repeats"
        // regression). A seek on audio that is ALREADY PLAYING lands instantly and in sync, so:
        // the play edge starts the audio muted (startFromUs), the landing seeks the running audio
        // onto the landed frame, and the sound is unmuted only once that seek is confirmed.
        private bool _audioPreroll;
        private float _audioPrerollSeconds;
        private float _notReadySeconds;
        private int _recoveries;       // since the last new frame
        private float _recoverAt;      // a file that never decodes is not reopened on every frame
        private double _clockSent = -1;
        private float _clockStill;

        public AndroidSurfaceVideoLane()
        {
            _bridge = new AndroidJavaObject("com.ayahstudio.decoder.MediaBridge");
            AyahSurfaceNative.EnsureLoaded();
            Debug.Log("[AyahVideo] surface lane created; plugin " +
                (AyahSurfaceNative.Available ? "loaded" : "MISSING"));
        }

        public void Open(string absolutePath)
        {
            _openedPath = absolutePath;
            ResetTransportForNewClip();
            try { _bridge.Call("open", absolutePath); }
            catch (Exception error)
            {
                Debug.LogWarning($"[AyahVideo] open failed: {error.Message}");
            }
        }

        /// <summary>
        /// Clears every per-clip transport flag. Used both by Open() and by a prefetch
        /// promotion, so a promoted lane behaves exactly like a freshly opened one.
        /// </summary>
        private void ResetTransportForNewClip()
        {
            _frameWidth = 0f;
            _frameHeight = 0f;
            _nativePlaying = false;
            _holdClock = true;
            _attachedToken = 0;
            _lastPumpedSerial = 0;
            _lastSeenSerial = -1;
            _lastDrawnOutput = null;
            _stallSeconds = 0f;
            _lastExpectedTime = 0;
            _lastMuted = false;
            _seekCooldown = 0f;
            _pendingSeek = -1;
            _seekWaitSeconds = 0f;
            _seekRetrySeconds = 0f;
            _snapAudioOnLanding = false;
            _pendingExpectsVideo = true;
            _audioHeldForDrag = false;
            _audioSnapTarget = -1;
            _audioSnapWaitSeconds = 0f;
            _audioSnapRetries = 0;
            _notReadySeconds = 0f;
            _recoveries = 0;
            _recoverAt = 0f;
            _clockSent = -1;
            _clockStill = 0f;
        }

        public void Close()
        {
            _openedPath = null;
            _standbyPath = null; // the bridge drops its standby on close
            _nativePlaying = false;
            DetachSurface();
            try { _bridge.Call("close"); }
            catch (Exception) { }
        }

        public void Prepare(string absolutePath)
        {
            if (string.IsNullOrEmpty(absolutePath)) return;
            if (absolutePath == _standbyPath) return;     // already warming
            try
            {
                _bridge.Call("prepareNext", absolutePath);
                _standbyPath = absolutePath;
            }
            catch (Exception error)
            {
                Debug.LogWarning($"[AyahVideo] prefetch failed (continuing without it): {error.Message}");
                _standbyPath = null;
            }
        }

        public bool HasStandby
        {
            get
            {
                if (string.IsNullOrEmpty(_standbyPath)) return false;
                try { return _bridge.Call<int>("standbyState") == 0; }
                catch (Exception) { return false; }
            }
        }

        public bool PromoteStandby(string absolutePath)
        {
            if (string.IsNullOrEmpty(absolutePath) || absolutePath != _standbyPath) return false;
            try
            {
                // The promoted lane carries a NEW surface token, so the GL texture that is
                // attached to the old one must be dropped before the swap.
                DetachSurface();
                if (!_bridge.Call<bool>("promoteStandby", absolutePath))
                {
                    _standbyPath = null;
                    return false;
                }
                ResetTransportForNewClip();
                _openedPath = absolutePath;
                _standbyPath = null;
                Debug.Log($"[AyahVideo] boundary: promoted prefetched clip, no prepare pause");
                return true;
            }
            catch (Exception error)
            {
                Debug.LogWarning($"[AyahVideo] promote failed: {error.Message}");
                _standbyPath = null;
                return false;
            }
        }

        public void PrimeStandby(string absolutePath, double sourceSeconds)
        {
            if (string.IsNullOrEmpty(absolutePath) || absolutePath != _standbyPath) return;
            try
            {
                if (_bridge.Call<int>("standbyState") != 0) return; // still preparing
                _bridge.Call("primeStandby", MediaTime.ToMicroseconds(sourceSeconds));
            }
            catch (Exception) { }
        }

        public bool PromoteStandbyPlaying(string absolutePath, double sourceSeconds)
        {
            if (string.IsNullOrEmpty(absolutePath) || absolutePath != _standbyPath) return false;
            try
            {
                long us = MediaTime.ToMicroseconds(sourceSeconds);
                if (!_bridge.Call<bool>("standbyPrimed", us)) return false;
                DetachSurface();
                if (!_bridge.Call<bool>("promoteStandbyPlaying", absolutePath, us))
                {
                    _standbyPath = null;
                    return false;
                }
                ResetTransportForNewClip();
                // Already playing from the primed frame: no play edge, no landing hold, no pre-roll.
                _openedPath = absolutePath;
                _standbyPath = null;
                _nativePlaying = true;
                _holdClock = false;
                _audioPreroll = false;
                _lastMuted = false;
                _audioStartGrace = AudioStartGraceSeconds;
                Debug.Log("[AyahVideo] boundary: GAPLESS promote (primed, no seek)");
                return true;
            }
            catch (Exception error)
            {
                Debug.LogWarning($"[AyahVideo] gapless promote failed: {error.Message}");
                _standbyPath = null;
                return false;
            }
        }

        public void ClearStandby()
        {
            if (string.IsNullOrEmpty(_standbyPath)) return;
            _standbyPath = null;
            try { _bridge.Call("clearStandby"); }
            catch (Exception) { }
        }

        public void ClearSeekHold()
        {
            // Device note: never seek right after a pause, but a seek the transport has given up
            // waiting for must not block the next one - drop the hold and let the retry window
            // re-issue the newest target.
            _pendingSeek = -1;
            _seekWaitSeconds = 0f;
            _seekRetrySeconds = 0f;
            _seekCooldown = 0f;
            _holdClock = false;
        }

        public bool Drive(bool playing, double expectedSourceTime)
        {
            if (string.IsNullOrEmpty(_openedPath)) return false;
            if (!AyahSurfaceNative.Available)
            {
                if (!_pluginMissingLogged)
                {
                    _pluginMissingLogged = true;
                    Debug.LogError("[AyahVideo] libAyahSurface failed to load; video preview disabled");
                }
                return false;
            }

            int state = _bridge.Call<int>("poll");
            if (state == StateError)
            {
                Recover();
                return false;
            }
            if (state == StateNotReady)
            {
                // Preparing: the clock holds, but never for good.
                _notReadySeconds += Time.unscaledDeltaTime;
                if (_notReadySeconds > NotReadySeconds) { _notReadySeconds = 0f; Recover(); }
                return false;
            }
            _notReadySeconds = 0f;

            long serial = _bridge.Call<long>("frameSerial");
            double position = PositionSeconds;

            // The decoded frame size drives the letterbox fit; read it once per clip
            // (it is fixed for the life of a lane).
            if (_frameWidth <= 1f)
            {
                try
                {
                    _frameWidth = _bridge.Call<int>("frameWidth");
                    _frameHeight = _bridge.Call<int>("frameHeight");
                }
                catch (Exception) { }
            }

            _dbgTimer -= Time.unscaledDeltaTime;
            if (_dbgTimer <= 0f)
            {
                _dbgTimer = 0.5f;
                Debug.Log($"[AyahDbg] st={state} play={playing} pos={position:F3} exp={expectedSourceTime:F3} " +
                    $"ser={serial} pump={_lastPumpedSerial} att={_attachedToken} cool={_seekCooldown:F2} np={_nativePlaying}");
            }

            // A published frame means the last seek completed; clear the cooldown.
            if (serial != _lastSeenSerial) { _seekCooldown = 0f; _recoveries = 0; }
            else _seekCooldown -= Time.unscaledDeltaTime;

            // The pre-roll can never outlive playback, nor leave the sound muted for long if a
            // confirmation never comes (dropped seek): give up after 2 s and let drift repair act.
            if (_audioPreroll)
            {
                _audioPrerollSeconds += Time.unscaledDeltaTime;
                if (!playing || _audioPrerollSeconds > 2f)
                {
                    if (playing) Debug.LogWarning("[AyahVideo] audio pre-roll never confirmed; unmuting");
                    _audioPreroll = false;
                }
            }
            else _audioPrerollSeconds = 0f;
            bool muted = !playing || _audioPreroll;
            if (muted != _lastMuted)
            {
                _bridge.Call("setMuted", muted);
                _lastMuted = muted;
            }

            // dbg9 seek protocol - device-proven primitives (Huawei STK-L21):
            //  * seekToUs while the lane is actively PLAYING lands in 0.3-0.5 s;
            //  * a seek issued in the same instant as pause() (or right after the
            //    decoder starts) is frequently swallowed (dbg8's RECOVER loop).
            // So never pause the video lane to seek it: command the seek, hold the
            // transport clock until the lane publishes a frame near the target, then
            // snap ONLY the audio back. The video lane already landed and is paced at
            // the target, so re-seeking it would only re-swallow.
            // The play edge seeks to the transport's position exactly once per playing session
            // (!_nativePlaying). The transport sets the clock before this runs, so each play start
            // is authoritative - including the first after an upload or a project reopen - and the
            // decoder never resumes from a stale position. A play edge while the lane is already
            // playing is handled by the drift check below, so this stays a genuine one-shot.
            // A pending STILL-FRAME seek (paused scrub, _holdClock false) never blocks the play edge:
            // startFromUs re-anchors both lanes at the play position anyway and supersedes it.
            if (playing && !_nativePlaying && (_pendingSeek < 0 || !_holdClock))
            {
                // The transport paused the lane before starting (TimelinePlayer.Play), so the
                // decoder is idle here - the state this device is documented to seek reliably.
                Debug.Log($"[AyahDbg] seek issued: PLAY-EDGE exp={expectedSourceTime:F3}");
                // Video + a MUTED audio pre-roll (see _audioPreroll). The mute is applied before
                // the start so the pre-roll is never audible; the LANDED block below seeks the
                // already-running audio onto the landed frame and unmutes once it is confirmed.
                _audioPreroll = true;
                _bridge.Call("setMuted", true);
                _lastMuted = true;
                _bridge.Call("startFromUs", MediaTime.ToMicroseconds(expectedSourceTime));
                _nativePlaying = true;
                _audioHeldForDrag = false;
                _seekCooldown = 1f;
                _pendingSeek = expectedSourceTime;
                _pendingExpectsVideo = true;
                _snapAudioOnLanding = true;
                _holdClock = true;
                _seekIssueSerial = serial;
                _seekWaitSeconds = 0f;
                _seekRetrySeconds = 0f;
                _stallSeconds = 0f;
                _lastSeenSerial = serial;
            }
            else
            {
                if (!playing && _nativePlaying)
                {
                    // ONE atomic stop: video AND audio. A scrub during playback must never leave
                    // the decoder running behind the hold - that is what stuttered the preview.
                    _bridge.Call("pause");
                    _nativePlaying = false;
                    _audioSnapTarget = -1;
                    _audioHeldForDrag = false;
                    _snapAudioOnLanding = false;
                }
                // The file's last picture is showing and the clock is past it (sound longer than picture).
                bool restsAtEnd = state == StateEof && expectedSourceTime >= position - VideoLandToleranceSeconds;
                if (_pendingSeek < 0 && _seekCooldown <= 0f && !restsAtEnd &&
                    Math.Abs(position - expectedSourceTime) >
                    (playing && _nativePlaying && state != StateEof ? PlayingSeekSeconds : ResyncToleranceSeconds))
                {
                    double audioPos = MediaTime.ToSeconds(_bridge.Call<long>("audioPositionUs"));
                    // A big jump in the expected position means the user scrubbed. The transport
                    // clock is authoritative, so at play time it has ALREADY jumped to the target -
                    // comparing the lane's measured position (not the last expected one) keeps a
                    // play-start from being misread as a seek to itself.
                    bool scrub = Math.Abs(expectedSourceTime - position) > 0.5 ||
                        Math.Abs(expectedSourceTime - _lastExpectedTime) > 0.5;
                    Debug.Log($"[AyahDbg] seek issued: {(scrub ? "SCRUB" : "DRIFT")} pos={position:F3} exp={expectedSourceTime:F3} aud={audioPos:F3} playing={playing}");
                    // A scrub (the user is scrolling) seeks ONLY the video lane: both lanes are
                    // already paused, so still frames are cheap and the drag can never flood
                    // MediaPlayer with seeks it would silently drop. The audio is re-anchored
                    // once, on the play edge, from a seek confirmed to have landed.
                    if (scrub)
                    {
                        CommandVideoSeek(expectedSourceTime);
                        _holdClock = false; // a drag must never freeze the preview
                    }
                    else
                    {
                        CommandSeek(expectedSourceTime);
                        _holdClock = true;
                        _seekIssueSerial = serial;
                    }
                    _pendingSeek = expectedSourceTime;
                    _pendingExpectsVideo = true;
                    // Only a DRIFT correction while genuinely playing re-aligns the audio.
                    _snapAudioOnLanding = !scrub && playing && _nativePlaying &&
                        PlaybackSync.AudioNeedsSnap(audioPos, expectedSourceTime);
                }
            }

            PumpFrame(serial);

            // A seek was commanded: hold the transport clock until the lane publishes
            // a frame near the target. Running the clock meanwhile makes the resync
            // chase a moving target and re-seek before the decoder catches up.
            if (_pendingSeek >= 0)
            {
                double target = _pendingSeek;
                _seekWaitSeconds += Time.unscaledDeltaTime;
                _seekRetrySeconds += Time.unscaledDeltaTime;
                if (!_holdClock)
                {
                    // Scrub: the clock already follows the finger, so only a still frame is
                    // awaited. Never freeze the preview and never re-command the seek here.
                    _seekCooldown = 0f;
                    _snapAudioOnLanding = false;
                    // A still-frame seek is FINISHED once its frame is on screen, or once it has
                    // had its retry window (the device swallows some seeks). It must then be
                    // cleared: the next drag position and, above all, the play edge both require
                    // "no pending seek". Left set (2026-11-27 device bug), Play after a scrub never
                    // restarted the decoder - the lane kept reporting ready, so the playhead ran
                    // over a frozen picture with no sound. Clearing an unlanded one lets the drift
                    // check below re-issue it on the next tick.
                    bool stillLanded = Math.Abs(position - target) <= VideoLandToleranceSeconds;
                    if (stillLanded || _seekWaitSeconds >= SeekRetrySeconds)
                    {
                        if (!stillLanded)
                            Debug.LogWarning($"[AyahVideo] still-frame seek did not land (target={target:F3} pos={position:F3}); re-issuing");
                        _pendingSeek = -1;
                        _seekWaitSeconds = 0f;
                        _seekRetrySeconds = 0f;
                    }
                    return true;
                }
                if (Math.Abs(expectedSourceTime - target) > 0.5)
                {
                    // The drag continued while the lane was catching up: newest
                    // position wins. The video lane is already paused, so re-issuing the
                    // still-frame seek is cheap; the audio follows on the play edge.
                    Debug.Log($"[AyahDbg] seek issued: SLIDE {target:F3} -> {expectedSourceTime:F3}");
                    CommandVideoSeek(expectedSourceTime);
                    _pendingSeek = expectedSourceTime;
                    _seekWaitSeconds = 0f;
                    _seekRetrySeconds = 0f;
                    _pendingExpectsVideo = true;
                    return false;
                }
                bool landed = !_pendingExpectsVideo ||
                    (state == StateEof && target >= position - VideoLandToleranceSeconds) ||
                    (Math.Abs(position - target) <= VideoLandToleranceSeconds &&
                     serial != _seekIssueSerial);
                bool busy = _seekWaitSeconds < BusySeekSeconds && !landed && _bridge.Call<bool>("seekBusy");
                if (landed && Math.Abs(expectedSourceTime - target) <= VideoLandToleranceSeconds)
                {
                    Debug.Log($"[AyahDbg] seek issued: LANDED target={target:F3} pos={position:F3} wait={_seekWaitSeconds:F2}");
                    _pendingSeek = -1;
                    _seekWaitSeconds = 0f;
                    _seekRetrySeconds = 0f;
                    _pendingExpectsVideo = true;
                    _seekCooldown = 1f;
                    _stallSeconds = 0f;
                    _lastSeenSerial = serial;
                    if (playing && _snapAudioOnLanding)
                    {
                        SnapAudio(target);
                        _audioStartGrace = AudioStartGraceSeconds;
                        _nativePlaying = true;
                        // Do not trust the request: confirm on later ticks that the
                        // audio really moved (MediaPlayer drops seeks silently).
                        _audioSnapTarget = target;
                        _audioSnapWaitSeconds = 0f;
                        _audioSnapRetries = 0;
                    }
                    _snapAudioOnLanding = false;
                    _audioHeldForDrag = false;
                }
                else if (busy) return false; // decoding towards the target: starting over would never end
                else if (_seekWaitSeconds >= SeekSoftReleaseSeconds)
                {
                    // The picture is not at the target yet. Release the clock rather than freeze
                    // the preview: the drift check on later ticks re-commands this position as a
                    // normal seek, and audio is NOT snapped to a position the picture has not
                    // reached - that asymmetry is what left sound seconds ahead of the frame.
                    Debug.LogWarning($"[AyahVideo] seek slow to land after {SeekSoftReleaseSeconds:F1}s (exp={expectedSourceTime:F3} pos={position:F3}); releasing clock, will re-command");
                    _pendingSeek = -1;
                    _seekWaitSeconds = 0f;
                    _seekRetrySeconds = 0f;
                    _pendingExpectsVideo = true;
                    // The play edge no longer starts the audio itself: if its landing timed out,
                    // start the sound now at the clock rather than leaving playback silent.
                    if (playing && _snapAudioOnLanding)
                    {
                        SnapAudio(expectedSourceTime);
                        _audioStartGrace = AudioStartGraceSeconds;
                        _audioSnapTarget = expectedSourceTime;
                        _audioSnapWaitSeconds = 0f;
                    }
                    _snapAudioOnLanding = false;
                    _seekCooldown = 0f; // let the next tick re-issue it immediately
                    if (_audioHeldForDrag)
                    {
                        _audioHeldForDrag = false;
                        _bridge.Call("pauseAudioOnly");
                    }
                }
                else if (_seekRetrySeconds >= SeekRetrySeconds)
                {
                    // Device rule: the FIRST seek after a decoder start or a pause can
                    // be swallowed while the second lands. Re-issue from C# where the
                    // landing is observable (idempotent on the Java side). Video only:
                    // hammering MediaPlayer is what lost the audio seek.
                    Debug.Log($"[AyahDbg] seek issued: RETRY target={target:F3} pos={position:F3}");
                    float waited = _seekWaitSeconds;
                    CommandVideoSeek(target);
                    _seekWaitSeconds = waited; // a retry is no new wait: the release above must still come
                    return false;
                }
                else return false;
            }

            // Verify the audio snap actually took effect. MediaPlayer.seekTo is
            // asynchronous and silently drops a request issued while another is in
            // flight, so a "snapped" log line proves nothing - the measured position
            // does. Re-issue until it lands or the budget runs out.
            if (_audioSnapTarget >= 0)
            {
                _audioSnapWaitSeconds += Time.unscaledDeltaTime;
                double audioNow = MediaTime.ToSeconds(_bridge.Call<long>("audioPositionUs"));
                if (!_audioHeldForDrag && !playing)
                {
                    _audioSnapTarget = -1; // paused: nothing should be sounding
                }
                else if (audioNow >= AudioUnknownBelowSeconds &&
                         Math.Abs(audioNow - expectedSourceTime) <= AudioSyncWindowSeconds &&
                         !_bridge.Call<bool>("audioStartPending"))
                {
                    Debug.Log($"[AyahDbg] audio verified at {audioNow:F3} (target {_audioSnapTarget:F3})" +
                              (_audioPreroll ? "; unmuting" : ""));
                    _audioSnapTarget = -1;
                    _audioSnapRetries = 0;
                    _audioPreroll = false; // the next Drive unmutes: the sound is on the picture
                }
                // While the pre-roll is still muted nothing is audible, so an unconfirmed start is
                // re-snapped quickly (a cold MediaPlayer lags ~0.23 s on its first start; waiting
                // the full retry window cost ~0.7 s of silence on the first Play after opening).
                else if (_audioSnapWaitSeconds >= (_audioPreroll ? 0.2f : SeekRetrySeconds))
                {
                    _audioSnapWaitSeconds = 0f;
                    if (_audioSnapRetries < MaxAudioSnapRetries)
                    {
                        _audioSnapRetries++;
                        Debug.LogWarning($"[AyahDbg] audio still at {audioNow:F3}, target {_audioSnapTarget:F3}; re-snapping ({_audioSnapRetries}/{MaxAudioSnapRetries})");
                        // Re-snap to where the picture is NOW, not to the original target, so a
                        // retry never re-introduces a stale offset.
                        _audioSnapTarget = expectedSourceTime;
                        SnapAudio(expectedSourceTime);
                    }
                    else
                    {
                        Debug.LogError($"[AyahVideo] audio could not be re-aligned to {_audioSnapTarget:F3} (stuck at {audioNow:F3}); muting to avoid a desynced soundtrack");
                        _bridge.Call("setMuted", true);
                        _audioSnapTarget = -1;
                        _lastMuted = true;
                    }
                }
            }
            else if (_audioStartGrace > 0f)
            {
                // Just (re)started: let the audio settle before judging drift.
                _audioStartGrace -= Time.unscaledDeltaTime;
            }
            else if (playing && _nativePlaying && state != StateEof && !_audioHeldForDrag)
            {
                // Steady-state safety net: nothing above is waiting on a drag or a seek, so
                // any real picture/sound offset here can only come from a silently dropped
                // MediaPlayer seek. Re-anchor ONCE (the video keeps running, so the picture
                // never stalls) instead of letting the soundtrack stay seconds behind.
                double audioNow = MediaTime.ToSeconds(_bridge.Call<long>("audioPositionUs"));
                if (PlaybackSync.AudioIsDesynced(audioNow, expectedSourceTime))
                {
                    Debug.LogWarning($"[AyahDbg] drift repair: audio at {audioNow:F3} vs exp {expectedSourceTime:F3}; re-anchoring audio");
                    _audioSnapTarget = expectedSourceTime;
                    _audioSnapWaitSeconds = 0f;
                    _audioSnapRetries = 0;
                    SnapAudio(expectedSourceTime);
                }
            }

            if (playing && _nativePlaying) SendClock(expectedSourceTime);

            if (playing && state != StateEof)
            {
                if (serial == _lastSeenSerial)
                {
                    _stallSeconds += Time.unscaledDeltaTime;
                    if (_stallSeconds >= StallRecoverSeconds)
                    {
                        Debug.LogWarning("[AyahVideo] frame stall detected, re-opening lane");
                        Recover();
                        return false;
                    }
                }
                else
                {
                    _lastSeenSerial = serial;
                    _stallSeconds = 0f;
                }
            }

            return true;
        }

        /// <summary>
        /// Hands the lane our clock. The expected time stands still for the last 0.15 s of every clip (end guard):
        /// that is not sent, or the picture would hesitate at each cut of one file; a longer hold is.
        /// </summary>
        private void SendClock(double time)
        {
            _clockStill = Math.Abs(time - _clockSent) < 0.0005 ? _clockStill + Time.unscaledDeltaTime : 0f;
            _clockSent = time;
            if (_clockStill > 0f && _clockStill < 0.3f) return;
            _bridge.Call("clockUs", MediaTime.ToMicroseconds(time));
        }

        public double PositionSeconds
        {
            get
            {
                try { return MediaTime.ToSeconds(_bridge.Call<long>("positionUs")); }
                catch (Exception) { return 0; }
            }
        }

        private float _volume = 1f;

        public void SetVolume(float volume)
        {
            if (Math.Abs(volume - _volume) < 0.001f || _bridge == null) return;
            _volume = volume;
            try { _bridge.Call("setVolume", volume); }
            catch (Exception e) { Debug.LogWarning("[AyahVideo] setVolume: " + e.Message); }
        }

        public void SetRate(float rate)
        {
            try { _bridge.Call("setRate", rate); }
            catch (Exception e) { Debug.LogWarning("[AyahVideo] setRate: " + e.Message); }
        }

        public void SetOutput(RenderTexture output)
        {
            _output = output;
        }

        public void Dispose()
        {
            Close();
            _pool.Dispose();
            _bridge.Dispose();
        }

        private void PumpFrame(long serial)
        {
            if (_attachedToken == 0)
            {
                long token = _bridge.Call<long>("surfaceToken");
                if (token == 0) return; // lane has not created its surface yet
                if (!_pool.Post(AyahSurfaceNative.OpAttach, token, 0, 0, 0, 0, 0)) return;
                _attachedToken = token;
                IssueEvent();
            }

            // The output RT was (re)created: repaint the cached image immediately.
            // update=0 never blocks in the plugin even when no new frame is queued.
            if (_output != _lastDrawnOutput && _output != null && HasNativeSize())
            {
                if (PostDraw(0))
                {
                    _lastDrawnOutput = _output;
                    IssueEvent();
                }
            }

            if (serial != 0 && serial != _lastPumpedSerial)
            {
                // Every waiting frame is taken, the newest drawn (a slow screen must not fill the queue).
                if (PostDraw((int)Math.Min(8, Math.Max(1, serial - _lastPumpedSerial))))
                {
                    IssueEvent();
                    _lastPumpedSerial = serial;
                }
                // If the post failed (RT not ready / pool busy) the frame stays pending
                // on the SurfaceTexture and is retried on the next Drive tick.
            }
        }

        private bool HasNativeSize()
        {
            return _output != null && _output.width >= 2 && _output.height >= 2;
        }

        /// <summary>
        /// Seek BOTH lanes to the target and keep the video lane playing (the seek
        /// lands in 0.3-0.5 s while playing; a seek next to pause() gets swallowed).
        /// Audio is only re-seeked here; it is snapped back again on landing.
        /// </summary>
        private void CommandSeek(double targetSeconds)
        {
            _bridge.Call("seekToUs", MediaTime.ToMicroseconds(targetSeconds));
            _seekCooldown = 1f;
            _seekWaitSeconds = 0f;
            _seekRetrySeconds = 0f;
            _pendingSeek = targetSeconds;
        }

        /// <summary>
        /// Seek only the video lane. Used while dragging the playhead: the audio lane
        /// stays paused and is re-aligned once, after the video lands. Sending repeated
        /// seeks to MediaPlayer makes it drop all of them.
        /// </summary>
        private void CommandVideoSeek(double targetSeconds)
        {
            _bridge.Call("seekVideoToUs", MediaTime.ToMicroseconds(targetSeconds));
            _seekCooldown = 1f;
            _seekWaitSeconds = 0f;
            _seekRetrySeconds = 0f;
            _pendingSeek = targetSeconds;
        }

        /// <summary>
        /// Snap only the audio lane back to the landed video position. Re-seeking the
        /// video lane here is exactly what dbg8 got wrong.
        /// </summary>
        private void SnapAudio(double targetSeconds)
        {
            long us = MediaTime.ToMicroseconds(targetSeconds);
            _bridge.Call("snapAudioToUs", us);
            _audioSnapRetries = 0;
            Debug.Log($"[AyahDbg] audio snap requested -> {targetSeconds:F3}");
        }

        /// <summary>
        /// Letterbox/pillarbox factors so the whole decoded frame is drawn inside the canvas
        /// instead of being stretched to fill it. (1,1) when the shapes already match.
        /// </summary>
        private void ComputeFit(float frameWidth, float frameHeight, out float scaleX, out float scaleY)
        {
            scaleX = 1f;
            scaleY = 1f;
            if (frameWidth <= 1f || frameHeight <= 1f || _output == null ||
                _output.width < 2 || _output.height < 2) return;

            float sourceAspect = frameWidth / frameHeight;
            float targetAspect = (float)_output.width / _output.height;
            if (sourceAspect > targetAspect) scaleY = targetAspect / sourceAspect;
            else if (sourceAspect < targetAspect) scaleX = sourceAspect / targetAspect;
        }

        private bool PostDraw(int update)
        {
            if (_output == null || _attachedToken == 0 || !HasNativeSize()) return false;
            IntPtr tex = _output.GetNativeTexturePtr();
            if (tex == IntPtr.Zero) return false;
            ComputeFit(_frameWidth, _frameHeight, out float sx, out float sy);
            if (!_pool.Post(AyahSurfaceNative.OpDraw, _attachedToken, tex.ToInt64(),
                _output.width, _output.height, update, 0, sx, sy)) return false;
            PicturesDrawn++;
            return true;
        }

        public int PicturesDrawn { get; private set; }

        private void IssueEvent()
        {
            GL.IssuePluginEvent(AyahSurfaceNative.EventFunction, 0);
        }

        private void DetachSurface()
        {
            if (_attachedToken == 0) return;
            _pool.Post(AyahSurfaceNative.OpDetach, _attachedToken, 0, 0, 0, 0, 0);
            IssueEvent();
            _attachedToken = 0;
            _lastPumpedSerial = 0;
            _lastDrawnOutput = null;
        }

        private void Recover()
        {
            if (Time.realtimeSinceStartup < _recoverAt) return;
            _recoverAt = Time.realtimeSinceStartup + Math.Min(8f, _recoveries);
            _recoveries++;
            Debug.Log($"[AyahDbg] seek issued: RECOVER ({_recoveries})");
            _lastSeenSerial = -1;
            _stallSeconds = 0f;
            _seekCooldown = 0f;
            _pendingSeek = -1;
            _seekWaitSeconds = 0f;
            _seekRetrySeconds = 0f;
            _snapAudioOnLanding = false;
            _pendingExpectsVideo = true;
            _audioHeldForDrag = false;
            _audioSnapTarget = -1;
            _audioSnapWaitSeconds = 0f;
            bool wasPlaying = _nativePlaying;
            _nativePlaying = false;
            DetachSurface();
            try
            {
                // Stop the audio lane too so nothing races while the fresh video
                // lane is commanded; the next PLAY-EDGE re-anchors both lanes.
                if (wasPlaying) _bridge.Call("pause");
                _bridge.Call("recoverVideo");
            }
            catch (Exception error)
            {
                Debug.LogWarning($"[AyahVideo] recoverVideo failed: {error.Message}");
            }
        }
    }
}
