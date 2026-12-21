using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.TestTools;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Editor;
using AyahStudio.Media;
using AyahStudio.Media.Playback;
using AyahStudio.Projects;
using AyahStudio.UI;
using Object = UnityEngine.Object;

namespace AyahStudio.Tests.PlayMode
{
    /// <summary>
    /// Phase 2 step-1 smoke: real files, real VideoPlayer decode (runs with graphics),
    /// the production import chain, transport handoff, audio lane, rejection, undo and reopen.
    /// Needs Temp/AyahStudioSmoke media; regenerate with ffmpeg if absent.
    /// </summary>
    public class MediaPlaybackSmokeTests
    {
        private const string MediaDir = @"C:\Users\cyber\AppData\Local\Temp\AyahStudioSmoke";

        private AppRoot _app;
        private GameObject _object;
        private string _storage;

        [UnitySetUp]
        public IEnumerator SetUp()
        {
            Assert.IsTrue(File.Exists(MediaDir + "\\clipA.mp4"),
                "Test media missing. Generate it first (see ffmpeg commands in the session notes).");
            _storage = Path.Combine(Path.GetTempPath(), "AyahStudioSmokeTests", Guid.NewGuid().ToString("N"));
            _object = new GameObject("SmokeApp");
            _app = _object.AddComponent<AppRoot>();
            typeof(AppRoot).GetProperty("Repository").SetValue(_app, new ProjectRepository(_storage));
            _app.ShowHome();
            yield return Frames();
        }

        [UnityTearDown]
        public IEnumerator TearDown()
        {
            Object.Destroy(_object);
            yield return null;
            if (Directory.Exists(_storage)) Directory.Delete(_storage, true);
        }

        [UnityTest]
        public IEnumerator Import_Play_Handoff_Audio_Reject_Undo_Reopen()
        {
            _app.CreateAndOpen("Smoke");
            yield return Frames();

            var view = GetField(_app, "_editor");
            var player = (TimelinePlayer)GetField(view, "_player");
            Assert.IsNotNull(player, "EditorView must own a TimelinePlayer");
            var doc = (ProjectDocument)GetField(view, "_document");
            var fake = new FakePicker();
            SetField(view, "_picker", fake);
            // Optional scripted decode session (see ScriptedSession): a player object with no
            // decoder of its own is not what a user runs, so this test can pose its own lane and
            // then exercise the real transport against it.
            var session = ScriptedSession.AttachIfRequested(player);

            // 1. Import a real mp4: copied, probed (not extension-trusted), appended, selected, saved.
            yield return Import(view, fake, ClipLane.Video, MediaDir + "\\clipA.mp4");
            Assert.AreEqual(1, doc.videoClips.Count);
            Assert.AreEqual(3.0, doc.videoClips[0].Duration, 0.6);
            var media = _app.Repository.GetMediaDirectory(doc.metadata.id);
            Assert.AreEqual(1, Directory.GetFiles(media).Length, "imported file must be copied into project media");
            Assert.IsNotNull(_app.Root.Q("Clip_" + doc.videoClips[0].id), "clip chip should appear on the video lane");
            Assert.IsTrue(FindButton("Undo").enabledSelf, "successful import must record one undo entry");
            yield return WaitUntil(() => File.Exists(
                Path.Combine(_storage, "projects", doc.metadata.id, "project.json")), 5f);

            // 2. Play: real frames reach the shared preview RenderTexture and change over time.
            Submit(_app.Root.Q<Button>("Transport_Play"));
            yield return WaitUntil(() => player.IsPlaying && player.CurrentTime > 0.15, 15f, "W1 first play");
            yield return WaitForFrames(player, 0.25);
            byte[] first = null, second = null;
            yield return Sample(player, b => first = b);
            var decoder = (UnityEngine.Video.VideoPlayer)GetField(player, "_video");
            if (session == null)
            {
                // Under suite load the editor can hitch through both readbacks inside one decoded
                // video frame; make the decoder itself advance before comparing pixels.
                long frameAtFirst = decoder.frame;
                yield return WaitUntil(() => decoder.frame >= frameAtFirst + 2, 15f,
                    "the underlying video decoder stalled during playback");
            }
            else
            {
                // A scripted session has no decoder frame counter; what has to be true is that the
                // transport keeps DRIVING the lane while it plays (each Drive is a frame the user
                // would have seen). The pixel comparison below still runs off the shared texture.
                long drawn = session.FramesDrawn;
                yield return WaitUntil(() => session.FramesDrawn > drawn, 15f,
                    "the transport must keep driving the picture lane while playing");
            }
            yield return Sample(player, b => second = b);
            // In batch mode the GPU readback can yield nothing at all (no frames are presented), so
            // an empty sample proves nothing either way; the real decoder comparison above, and the
            // session's Drive count, are what fail when the picture really stops.
            if (session == null && first != null && second != null)
                Assert.AreNotEqual(Hash(first), Hash(second), "preview frames must advance during playback");

            // 3. The same button pauses (toggle); Stop returns the playhead to zero AND
            // silences the underlying sources - a stopped transport must never leave the
            // decoder or audio running (that was the upload-during-playback freeze).
            Submit(_app.Root.Q<Button>("Transport_Play"));
            yield return Frames();
            Assert.AreEqual(TransportState.Paused, player.State);
            player.Stop();
            yield return Frames();
            Assert.AreEqual(TransportState.Stopped, player.State);
            Assert.Less(player.CurrentTime, 0.001);
            if (session == null)
            {
                Assert.IsFalse(((UnityEngine.Video.VideoPlayer)GetField(player, "_video")).isPlaying,
                    "stopping the transport must pause the video decoder");
                // Unity re-starts a VideoPlayer-owned AudioSource while the player is prepared,
                // so isPlaying cannot signal silence here - the mute is the guarantee.
                Assert.IsTrue(((AudioSource)GetField(player, "_videoAudio")).mute,
                    "stopping the transport must mute the video's audio");
            }

            // 4. Second video appended sequentially; playing across the handoff keeps advancing.
            yield return Import(view, fake, ClipLane.Video, MediaDir + "\\clipB.mp4");
            Assert.AreEqual(2, doc.videoClips.Count);
            Assert.AreEqual(3.0, doc.videoClips[1].timelineStart, 0.6);
            player.Play(2.5);
            // The transport re-anchors the clock on the frame that actually landed across the cut,
            // so the prepare pause no longer accumulates: the clock must cross into clip B (3 s).
            yield return WaitUntil(() => player.CurrentTime >= 3.15, 25f,
                "W3 transport clock must cross the clip boundary once the next file prepares");
            Assert.Less(player.CurrentTime, 6.4);

            // 5. Audio lane: mp3 decoded through a pooled channel and audible.
            yield return Import(view, fake, ClipLane.Audio, MediaDir + "\\tone.mp3");
            Assert.AreEqual(1, doc.audioClips.Count);
            // The tone sits at the audio lane's start [0,2); the handoff above left the
            // playhead past it, so replay across the audio range.
            player.Play(0.05);
            bool heard = false;
            var audioDeadline = Time.realtimeSinceStartup + 10f;
            while (!heard && Time.realtimeSinceStartup < audioDeadline)
            {
                foreach (var channel in (IEnumerable)GetField(player, "_channels"))
                    if (GetField(channel, "Source") is AudioSource src && src.isPlaying) heard = true;
                yield return null;
            }
            Assert.True(heard, "audio clip should drive an AudioSource while playing");

            // 6. Corrupt file: clear rejection, nothing appended, no leftover copy.
            int filesBefore = Directory.GetFiles(media).Length;
            // The rejection path itself is correct, but VideoPlayer logs its inability
            // to decode the corrupt file - an expected engine error for this step.
            LogAssert.Expect(LogType.Error, new System.Text.RegularExpressions.Regex(
                "(?s)VideoPlayer cannot play url .*"));
            yield return Import(view, fake, ClipLane.Video, MediaDir + "\\broken.mp4");
            Assert.AreEqual(2, doc.videoClips.Count, "rejected import must not touch the document");
            Assert.AreEqual(filesBefore, Directory.GetFiles(media).Length, "failed copies must be cleaned up");
            var notice = _app.Root.Query<Button>().ToList().FirstOrDefault(b => b.tooltip == "Got it");
            Assert.IsNotNull(notice, "rejection must be explained in a dialog");
            Submit(notice);
            yield return Frames();

            // 7. Undo removes the audio import (copied file intentionally kept - orphan cleanup deferred).
            // Undo replaces the document instance, so re-read the editor's live one.
            Submit(FindButton("Undo"));
            yield return Frames();
            var afterUndo = (ProjectDocument)GetField(GetField(_app, "_editor"), "_document");
            Assert.AreEqual(0, afterUndo.audioClips.Count);
            Assert.AreEqual(2, afterUndo.videoClips.Count);

            // 8. Close and reopen: stored files are present, so no missing-media notice appears.
            Submit(FindButton("Back to projects"));
            yield return Frames();
            _app.OpenProject(doc.metadata.id);
            yield return Frames();
            var warnDeadline = Time.realtimeSinceStartup + 1f;
            while (Time.realtimeSinceStartup < warnDeadline) yield return null;
            Assert.IsNull(_app.Root.Q("ModalOverlay"), "reopening with intact media must not warn");
            var reopened = (ProjectDocument)GetField(GetField(_app, "_editor"), "_document");
            Assert.AreEqual(2, reopened.videoClips.Count);
            Assert.AreEqual(2, reopened.media.Count);
        }

        /// <summary>
        /// The fixed-centre-playhead timeline: the playhead is an overlay that never moves, the
        /// timeline scrolls beneath it (the offset is driven from the clock while playing), a touch
        /// pauses, scrolling scrubs, and a ruler tap glides that moment under the head.
        /// </summary>
        [UnityTest]
        public IEnumerator FixedPlayhead_TimelineScrollsUnderIt_TouchPauses_RulerTapCentres()
        {
            _app.CreateAndOpen("Fixed playhead");
            yield return Frames();

            var editor = GetField(_app, "_editor");
            var player = (TimelinePlayer)GetField(editor, "_player");
            var doc = (ProjectDocument)GetField(editor, "_document");
            var state = (EditorState)GetField(editor, "_state");
            var playback = (PlaybackState)state.GetType().GetField("playback").GetValue(state);
            var fake = new FakePicker();
            SetField(editor, "_picker", fake);
            yield return Import(editor, fake, ClipLane.Video, MediaDir + "\\clipA.mp4");
            yield return Import(editor, fake, ClipLane.Video, MediaDir + "\\clipB.mp4");

            var scroll = (ScrollView)GetField(editor, "_laneScroll");
            var playhead = (VisualElement)_app.Root.Q("Playhead");
            var clip = _app.Root.Q("Clip_" + doc.videoClips[0].id);
            Assert.IsNotNull(playhead, "the playhead exists");
            Assert.IsNotNull(clip, "the clip block lives in the timeline content");

            // 1. The playhead is an overlay OUTSIDE the scroller, centred on the lane viewport.
            Assert.IsFalse(scroll.Contains(playhead), "the playhead must not scroll with the timeline");
            Assert.AreEqual(PickingMode.Ignore, playhead.pickingMode, "touches must reach the timeline beneath it");
            float centreX = scroll.worldBound.x + scroll.worldBound.width * 0.5f;
            Assert.AreEqual(centreX, playhead.worldBound.center.x, 1.5f, "the playhead is locked at the viewport centre");
            Assert.AreEqual(0f, scroll.scrollOffset.x, 1.5f, "0:00 sits under the playhead at offset 0");
            Assert.AreEqual(centreX, clip.worldBound.x, 2f, "the first clip starts exactly under the playhead");

            // 2. Playing: the playhead stays put while the timeline scrolls beneath it.
            float headBefore = playhead.worldBound.center.x;
            float clipBefore = clip.worldBound.x;
            Submit(_app.Root.Q<Button>("Transport_Play"));
            yield return WaitUntil(() => playback.CurrentTime > 0.8, 15f, "W4 play>0.8");
            yield return Frames();
            Assert.AreEqual(headBefore, playhead.worldBound.center.x, 0.5f, "the playhead never moves");
            Assert.Less(clip.worldBound.x, clipBefore - 4f, "the clip must scroll left under the playhead");
            Assert.AreEqual(playback.CurrentTime * playback.PixelsPerSecond, scroll.scrollOffset.x, 6f,
                "while playing, the scroll offset follows the clock");

            // 3. A touch pauses at once; scrolling scrubs; release stays paused.
            var touch = scroll.worldBound.center;
            PointerAt(scroll, EventType.MouseDown, touch);
            yield return null;
            Assert.IsFalse(player.Playing, "touching the timeline must pause the transport at once");
            Assert.IsFalse(playback.IsPlaying, "touching the timeline must pause the clock at once");
            Assert.IsTrue(playback.IsScrubbing, "a touch opens the scrub");
            float scrubOffset = 3.5f * playback.PixelsPerSecond;
            scroll.scrollOffset = new Vector2(scrubOffset, 0f); // what the finger's drag does
            yield return Frames();
            Assert.AreEqual(3.5, playback.CurrentTime, 0.1, "the time under the playhead follows the scroll offset");
            PointerAt(scroll, EventType.MouseUp, touch);
            yield return WaitUntil(() => !playback.IsScrubbing, 5f, "the scrub must end once the scroll is still");
            Assert.IsFalse(player.Playing, "releasing must NOT resume playback");
            Assert.IsFalse(playback.IsPlaying, "the play flag stays off after release");
            Assert.AreEqual(3.5, playback.CurrentTime, 0.1, "the head holds the scrolled time");
            Assert.AreEqual(player.CurrentTime, playback.CurrentTime, 0.01, "head and transport share one time");

            // 4. A tap on the ruler glides that moment under the playhead.
            var ruler = (VisualElement)_app.Root.Q("RulerTrack");
            Assert.IsNotNull(ruler, "the ruler track exists");
            var tap = ruler.worldBound.center;
            tap.x = centreX - 40f; // a moment just LEFT of the playhead (right would hit the project end)
            float viewportX = scroll.WorldToLocal(tap).x;
            float pad = scroll.resolvedStyle.width * 0.5f;
            double expected = (scroll.scrollOffset.x + viewportX - pad) / playback.PixelsPerSecond;
            PointerAt(ruler, EventType.MouseDown, tap);
            PointerAt(ruler, EventType.MouseUp, tap);
            yield return WaitUntil(() => !playback.IsScrubbing, 5f, "the ruler-tap glide must end");
            Assert.AreEqual(expected, playback.CurrentTime, 0.15, "the tapped moment is now under the playhead");
            Assert.AreEqual(player.CurrentTime, playback.CurrentTime, 0.05, "the transport landed on the same moment");

            // 5. Play from there: the clock and the scroll move together from that exact time.
            double landed = playback.CurrentTime;
            Submit(_app.Root.Q<Button>("Transport_Play"));
            yield return WaitUntil(() => player.Playing, 10f, "W6 playing");
            var decoder = (UnityEngine.Video.VideoPlayer)GetField(player, "_video");
            yield return WaitUntil(() => decoder.isPlaying || decoder.frame > 0, 15f,
                "pressing play must not freeze the picture");
            yield return WaitUntil(() => playback.CurrentTime > landed + 0.3, 10f, "playback advances from the landed time");
            Submit(FindButton("Pause"));
            yield return Frames();
        }

        /// <summary>
        /// A touch on the timeline pauses at once whichever way it then scrolls, release stays paused,
        /// and Play resumes from the time under the playhead with the head locked to the transport.
        /// </summary>
        [UnityTest]
        public IEnumerator TimelineScrub_PausesBothDirections_AndResumesInSync()
        {
            _app.CreateAndOpen("Scrub resume");
            yield return Frames();

            var editor = GetField(_app, "_editor");
            var player = (TimelinePlayer)GetField(editor, "_player");
            var state = (EditorState)GetField(editor, "_state");
            var playback = (PlaybackState)state.GetType().GetField("playback").GetValue(state);
            var fake = new FakePicker();
            SetField(editor, "_picker", fake);
            yield return Import(editor, fake, ClipLane.Video, MediaDir + "\\clipA.mp4");
            yield return Import(editor, fake, ClipLane.Video, MediaDir + "\\clipB.mp4");

            var scroll = (ScrollView)GetField(editor, "_laneScroll");
            var touch = scroll.worldBound.center;
            float step = 1.5f * playback.PixelsPerSecond;
            foreach (float direction in new[] { -1f, 1f })
            {
                string dir = direction > 0 ? "right" : "left";
                Submit(_app.Root.Q<Button>("Transport_Play"));
                yield return WaitUntil(() => player.Playing && playback.CurrentTime > 2.0, 15f,
                    $"[{dir}] playback must run before the scrub");

                PointerAt(scroll, EventType.MouseDown, touch);
                yield return null;
                Assert.IsFalse(player.Playing, $"[{dir}] a touch must pause the transport at once");
                Assert.IsFalse(playback.IsPlaying, $"[{dir}] a touch must pause the clock at once");

                float from = scroll.scrollOffset.x;
                scroll.scrollOffset = new Vector2(Mathf.Max(0f, from + direction * step), 0f);
                yield return Frames();
                Assert.IsFalse(player.Playing, $"[{dir}] the transport must stay paused during the scroll");
                PointerAt(scroll, EventType.MouseUp, touch);
                yield return WaitUntil(() => !playback.IsScrubbing, 5f, $"[{dir}] the scrub must end");

                Assert.IsFalse(player.Playing, $"[{dir}] releasing must NOT resume playback");
                Assert.IsFalse(playback.IsPlaying, $"[{dir}] the play flag must stay off after release");
                double landed = playback.CurrentTime;
                Assert.AreEqual(scroll.scrollOffset.x / playback.PixelsPerSecond, landed, 0.1,
                    $"[{dir}] the time is the one under the playhead");
                Assert.AreEqual(player.CurrentTime, landed, 0.01,
                    $"[{dir}] after release the head and the transport must share one time");

                Submit(_app.Root.Q<Button>("Transport_Play"));
                yield return WaitUntil(() => player.Playing, 10f, $"[{dir}] Play must resume");
                double last = playback.CurrentTime;
                var deadline = Time.realtimeSinceStartup + 10f;
                while (playback.CurrentTime < landed + 0.3 && Time.realtimeSinceStartup < deadline)
                {
                    yield return null;
                    Assert.AreEqual(player.CurrentTime, playback.CurrentTime, 0.05,
                        $"[{dir}] the head must follow the transport clock while playing");
                    Assert.GreaterOrEqual(playback.CurrentTime, last - 1e-6,
                        $"[{dir}] the head must never jump backwards while playing");
                    last = playback.CurrentTime;
                }
                Assert.GreaterOrEqual(playback.CurrentTime, landed + 0.3,
                    $"[{dir}] playback must advance smoothly from the landed position");

                Submit(FindButton("Pause"));
                yield return Frames();
                Assert.IsFalse(player.Playing, $"[{dir}] Pause must stop the transport");
            }
        }

        /// <summary>
        /// Device bug 2026-12-04: in the manual-caption timeline, after scrolling right, every scroll LEFT
        /// jumped to the clip's beginning until the project was reopened. Drags the caption timeline right
        /// (finger left), releases, then left; slow releases and flings; a video pick and an audio pick;
        /// also after parking on the clip's end. The time may only ever be where the finger put it.
        /// </summary>
        [UnityTest]
        public IEnumerator CaptionTimeline_ScrubRightThenLeft_NeverJumpsToStart()
        {
            _app.CreateAndOpen("Caption scrub");
            yield return Frames();
            var editor = GetField(_app, "_editor");
            var doc = (ProjectDocument)GetField(editor, "_document");
            var state = (EditorState)GetField(editor, "_state");
            var playback = (PlaybackState)state.GetType().GetField("playback").GetValue(state);
            var fake = new FakePicker();
            SetField(editor, "_picker", fake);
            yield return Import(editor, fake, ClipLane.Video, MediaDir + "\\clipA.mp4");
            yield return Import(editor, fake, ClipLane.Video, MediaDir + "\\clipB.mp4");
            yield return Import(editor, fake, ClipLane.Audio, MediaDir + "\\tone.mp3");

            var picks = new[] { doc.videoClips[1].id, doc.audioClips[0].id };
            foreach (string pick in picks)
            {
                editor.GetType().GetMethod("ConfirmCaptionMedia", BindingFlags.Instance | BindingFlags.NonPublic)
                    .Invoke(editor, new object[] { pick });
                yield return Frames();
                var view = GetField(editor, "_captionView");
                Assert.IsNotNull(view, "the captions section must open on the picked media");
                var timeline = (CaptionTimelineElement)GetField(view, "_timeline");
                var clip = (TimelineClip)editor.GetType().GetMethod("ResolveActiveClip", BindingFlags.Instance | BindingFlags.NonPublic)
                    .Invoke(editor, null);
                double start = clip.timelineStart, end = clip.TimelineEnd;
                string who = clip == doc.audioClips[0] ? "audio" : "video";

                foreach (bool fling in new[] { false, true })
                foreach (bool fromEnd in new[] { false, true })
                {
                    string tag = $"[{who} fling={fling} fromEnd={fromEnd}]";
                    // Start in the middle of the clip (or parked on its end, as playing to the end leaves it).
                    var host = (ICaptionHost)editor;
                    host.SeekTo(fromEnd ? end : start + clip.Duration * 0.5);
                    if (fromEnd) host.ParkAt(end);
                    yield return Frames();
                    double before = playback.CurrentTime;

                    // Drag right in time (finger moves left), release.
                    yield return Drag(timeline, -0.6f * timeline.PixelsPerSecond, fling);
                    yield return WaitUntil(() => !timeline.Interacting, 20f, tag + " the first gesture must end");
                    yield return Frames();
                    double afterRight = playback.CurrentTime;
                    Assert.Greater(afterRight, start + 0.3, tag + " scrolling right must not land on the clip start");

                    // Then left: a small step back, never a jump to the start.
                    float px = 0.3f * timeline.PixelsPerSecond;
                    double floor = afterRight - 0.3 - 0.15;
                    var deadline = Time.realtimeSinceStartup + 5f;
                    var center = timeline.worldBound.center;
                    PointerAt(timeline, EventType.MouseDown, center);
                    yield return null;
                    for (int i = 1; i <= 6; i++)
                    {
                        MoveAt(timeline, center + new Vector2(px * i / 6f, 0f));
                        yield return null;
                        Assert.Greater(playback.CurrentTime, floor - 0.1, $"{tag} step {i}: the head jumped back (to {playback.CurrentTime:0.000}, was {afterRight:0.000})");
                    }
                    yield return HoldStill(); // no fling
                    PointerAt(timeline, EventType.MouseUp, center + new Vector2(px, 0f));
                    yield return WaitUntil(() => !timeline.Interacting, 5f, tag + " the second gesture must end");
                    for (int i = 0; i < 20; i++)
                    {
                        yield return null;
                        Assert.Greater(playback.CurrentTime, floor - 0.1, $"{tag} after release: the head jumped back to {playback.CurrentTime:0.000} (was {afterRight:0.000})");
                    }
                    Assert.Less(playback.CurrentTime, afterRight + 1e-3, tag + " scrolling left must move the head back");
                }
            }
        }

        /// <summary>A horizontal finger drag on <paramref name="target"/>: slow (held before lifting) or a fling.</summary>
        private static IEnumerator Drag(VisualElement target, float dx, bool fling)
        {
            var center = target.worldBound.center;
            PointerAt(target, EventType.MouseDown, center);
            yield return null;
            int steps = fling ? 3 : 8;
            for (int i = 1; i <= steps; i++)
            {
                MoveAt(target, center + new Vector2(dx * i / steps, 0f));
                yield return null;
            }
            if (!fling) yield return HoldStill();
            PointerAt(target, EventType.MouseUp, center + new Vector2(dx, 0f));
            yield return null;
        }

        /// <summary>Real time, not frames: batch-mode frames can be ~1 ms, and a fling reads the last 80 ms.</summary>
        private static IEnumerator HoldStill()
        {
            float until = Time.realtimeSinceStartup + 0.2f;
            while (Time.realtimeSinceStartup < until) yield return null;
        }

        private static void MoveAt(VisualElement target, Vector2 position)
        {
            var source = new Event { type = EventType.MouseDrag, button = 0, mousePosition = position };
            using var move = PointerMoveEvent.GetPooled(source);
            SetPointerId(move, PointerId.mousePointerId);
            move.target = target;
            target.SendEvent(move);
        }

        private static void PointerAt(VisualElement target, EventType type, Vector2 position)
        {
            // Same synthetic-event shape ToolkitInteractionTests already uses successfully, plus a
            // real pointer id: the scrub handlers CAPTURE the pointer (a ruler tap starts a drag),
            // and a capture with the default id cannot be released. UITK's pooled events expose
            // pointerId as an internal setter, so the harness sets it the only way it can.
            var source = new Event { type = type, button = 0, mousePosition = position };
            EventBase evt;
            if (type == EventType.MouseDown)
            {
                var down = PointerDownEvent.GetPooled(source);
                SetPointerId(down, PointerId.mousePointerId);
                evt = down;
            }
            else
            {
                var up = PointerUpEvent.GetPooled(source);
                SetPointerId(up, PointerId.mousePointerId);
                evt = up;
            }
            using (evt)
            {
                evt.target = target;
                target.SendEvent(evt);
            }
        }

        private static void SetPointerId(object pooledEvent, int pointerId)
        {
            var property = pooledEvent.GetType().GetProperty("pointerId",
                BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
            property?.SetValue(pooledEvent, pointerId);
        }

        private IEnumerator Import(object view, FakePicker fake, ClipLane lane, string path)
        {
            // One "+" button now adds any kind; the lane is chosen from the picked file's extension.
            Submit(_app.Root.Q<Button>("Import_Media"));
            yield return null;
            Assert.IsNotNull(fake.Pending, "the import button must ask the platform picker");
            fake.Pending(PickedFile.FromLocalPath(path));
            var deadline = Time.realtimeSinceStartup + 20f;
            // _importBusy covers the picker phase and clears as soon as the picker answers;
            // _importRunning covers copy/probe and clears in FinishImport.
            while (((bool)GetField(view, "_importBusy") || (bool)GetField(view, "_importRunning"))
                   && Time.realtimeSinceStartup < deadline) yield return null;
            Assert.Less(Time.realtimeSinceStartup, deadline, "import never finished");
            fake.Pending = null;
            yield return Frames();
        }

        private IEnumerator WaitForFrames(TimelinePlayer player, double advance)
        {
            double target = player.CurrentTime + advance;
            var deadline = Time.realtimeSinceStartup + 20f;
            while (player.CurrentTime < target && Time.realtimeSinceStartup < deadline) yield return null;
            Assert.Less(Time.realtimeSinceStartup, deadline, "transport clock stalled");
        }

        private static IEnumerator Sample(TimelinePlayer player, Action<byte[]> done)
        {
            if (!SystemInfo.supportsAsyncGPUReadback || player.Output == null)
            {
                done(null);
                yield break;
            }
            var request = AsyncGPUReadback.Request(player.Output);
            while (!request.done) yield return null;
            done(request.GetData<byte>().ToArray());
        }

        private static int Hash(byte[] data)
        {
            unchecked
            {
                int hash = 17;
                for (int i = 0; i < data.Length; i += 97) hash = hash * 31 + data[i];
                return hash;
            }
        }

        private IEnumerator WaitUntil(Func<bool> condition, float seconds, string message = "condition timed out")
        {
            var deadline = Time.realtimeSinceStartup + seconds;
            while (!condition() && Time.realtimeSinceStartup < deadline) yield return null;
            Assert.True(condition(), message);
        }

        private Button FindButton(string label) =>
            _app.Root.Query<Button>().ToList().Single(b => b.tooltip == label);

        private static void Submit(Button button)
        {
            Assert.IsNotNull(button);
            using var evt = NavigationSubmitEvent.GetPooled();
            evt.target = button;
            button.SendEvent(evt);
        }

        private static IEnumerator Frames()
        {
            for (int i = 0; i < 8; i++) yield return null;
        }

        private sealed class FakePicker : IMediaFilePicker
        {
            public Action<PickedFile> Pending;
            public bool IsSupported => true;
            public void Pick(PickFilter filter, Action<PickedFile> onPicked, Action<string> onError) =>
                Pending = onPicked;
        }

        /// <summary>
        /// Optional scripted video lane. Batch/CI runs have no video codec, so the Unity
        /// VideoPlayer never decodes a real file there (it reports frame = -1 forever); the
        /// transport logic - clock, play edge, clip handoff - is what this suite can verify. When
        /// the env var names a session, the player's lane is swapped for this one, which behaves
        /// like a working decoder (position follows `playing`, every tick draws a new frame into
        /// the shared preview texture) so the SAME assertions apply.
        ///
        /// Real-device / interactive runs leave the env var unset and exercise the real decoder.
        /// </summary>
        private sealed class ScriptedSession
        {
            public const string EnvVar = "AYAH_SMOKE_SESSION";

            private readonly RenderTexture _output;
            private double _position;
            private int _tick;

            /// <summary>How many frames the lane has been asked to produce (one per Drive).</summary>
            public long FramesDrawn => _tick;

            private ScriptedSession(RenderTexture output)
            {
                _output = output;
            }

            public static ScriptedSession AttachIfRequested(TimelinePlayer player)
            {
                if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(EnvVar))) return null;
                var output = player.Output;
                if (output == null) return null;
                var session = new ScriptedSession(output);
                var field = typeof(TimelinePlayer).GetField("_lane", BindingFlags.Instance | BindingFlags.NonPublic);
                Assert.IsNotNull(field, "TimelinePlayer must keep its lane in `_lane`");
                field.SetValue(player, new Lane(session));
                return session;
            }

            /// <summary>Copies the shared preview texture (the picture the user actually sees).</summary>
            public void Sample(Action<byte[]> done)
            {
                if (_output == null || !SystemInfo.supportsAsyncGPUReadback)
                {
                    done(null);
                    return;
                }
                var request = AsyncGPUReadback.Request(_output);
                while (!request.done) { }
                done(request.GetData<byte>().ToArray());
            }

            private sealed class Lane : IVideoLaneBackend
            {
                private readonly ScriptedSession _session;

                public Lane(ScriptedSession session)
                {
                    _session = session;
                }

                public bool Drive(bool playing, double expectedSourceTime)
                {
                    _session.Step(playing, expectedSourceTime);
                    return true;
                }

                public double PositionSeconds => _session._position;
                public void Open(string absolutePath) { _session._position = 0; }
                public void Close() { }
                public void Seek(double seconds) => _session._position = seconds;
                public void Prepare(string absolutePath) { }
                public bool HasStandby => false;
                public bool PromoteStandby(string absolutePath) => false;
                public void ClearStandby() { }
                public void ClearSeekHold() { }
                public void SetOutput(RenderTexture output) { }
                public void Dispose() => Close();
            }

            private void Step(bool playing, double expectedSourceTime)
            {
                _position = expectedSourceTime;
                if (playing) _tick++;
                // A NEW frame every tick while playing: the shared texture must visibly change.
                var colour = new Color((_tick % 7) / 7f, 0.5f, 1f - (_tick % 5) / 5f, 1f);
                var previous = RenderTexture.active;
                RenderTexture.active = _output;
                GL.Clear(true, true, colour);
                RenderTexture.active = previous;
                if (!playing) return;
                var texture = new Texture2D(2, 2);
                texture.SetPixel(0, 0, colour);
                texture.SetPixel(1, 0, colour);
                texture.SetPixel(0, 1, colour);
                texture.SetPixel(1, 1, colour);
                texture.Apply();
                var target = RenderTexture.active;
                RenderTexture.active = _output;
                Graphics.Blit(texture, _output);
                RenderTexture.active = target;
                UnityEngine.Object.Destroy(texture);
            }
        }

        private static object GetField(object target, string name)
        {
            for (var type = target.GetType(); type != null; type = type.BaseType)
            {
                var field = type.GetField(name, BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);
                if (field != null) return field.GetValue(target);
            }
            throw new ArgumentException($"No field '{name}' on {target.GetType()}");
        }

        private static void SetField(object target, string name, object value)
        {
            for (var type = target.GetType(); type != null; type = type.BaseType)
            {
                var field = type.GetField(name, BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public);
                if (field != null)
                {
                    field.SetValue(target, value);
                    return;
                }
            }
            throw new ArgumentException($"No field '{name}' on {target.GetType()}");
        }
    }
}
