using System.Collections.Generic;
using System.Linq;
using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class ManualCaptionTests
    {
        private sealed class Layout : IWordLayout
        {
            private readonly int[] _words;
            private readonly bool _merge;
            public Layout(int[] wordsPerAyah, bool merge = false) { _words = wordsPerAyah; _merge = merge; }
            public int AyahCount(int surah) => _words.Length;
            public int[][] Tiles(int surah, int ayah)
            {
                int n = _words[ayah - 1];
                if (!_merge || n < 3) return Enumerable.Range(0, n).Select(i => new[] { i }).ToArray();
                var list = new List<int[]> { new[] { 0 }, new[] { 1, 2 } };
                for (int i = 3; i < n; i++) list.Add(new[] { i });
                return list.ToArray();
            }
        }

        private static ManualCaptionSession New(out ProjectDocument d, params int[] words)
        {
            d = new ProjectDocument();
            return new ManualCaptionSession(d, "m", new Layout(words.Length == 0 ? new[] { 4, 2, 3 } : words));
        }

        [Test] public void FirstInsert_ChainsFromZero()
        {
            var s = New(out var d);
            Assert.IsTrue(s.InsertWords(1.2).Ok);
            Assert.AreEqual(0, d.manualCaptions[0].start, 1e-9);
            Assert.AreEqual(1.2, d.manualCaptions[0].end, 1e-9);
        }

        [Test] public void Insert_ChainsBackToBack_NoGap()
        {
            var s = New(out var d);
            s.InsertWords(1.0); s.InsertWords(2.5);
            Assert.AreEqual(1.0, d.manualCaptions[1].start, 1e-9);
        }

        [Test] public void Insert_RefusedInsideCaption()
        {
            var s = New(out var d);
            s.InsertWords(2.0);
            var r = s.InsertWords(1.0);
            Assert.IsFalse(r.Ok);
            Assert.AreEqual(CaptionChain.InsideMessage, r.Message);
            Assert.AreEqual(1, d.manualCaptions.Count);
        }

        [Test] public void Insert_RefusedUnderMinimum()
        {
            var s = New(out _);
            s.InsertWords(1.0);
            var r = s.InsertWords(1.1);
            Assert.IsFalse(r.Ok);
            Assert.AreEqual(CaptionChain.TooShortMessage, r.Message);
        }

        [Test] public void Insert_AtPlayheadZero_Refused()
        {
            var s = New(out _);
            Assert.IsFalse(s.InsertWords(0).Ok);
        }

        [Test] public void Insert_ReanchorsToNextUncoveredWord()
        {
            var s = New(out _);
            s.InsertWords(1.0);
            Assert.AreEqual(1, s.Ayah);
            Assert.AreEqual(1, s.RunStart);
        }

        [Test] public void Insert_CompletingVerse_MovesToNextVerse()
        {
            var s = New(out _, 1, 2);
            var r = s.InsertWords(1.0);
            StringAssert.Contains("verse complete", r.Message);
            Assert.AreEqual(2, s.Ayah);
            Assert.AreEqual(0, s.RunStart);
        }

        [Test] public void Insert_LastVerseComplete_SaysSurahComplete()
        {
            var s = New(out _, 1);
            StringAssert.Contains("surah complete", s.InsertWords(1.0).Message);
        }

        [Test] public void Grow_AddsNextWord_EvenOverCaptionedWords()
        {
            var s = New(out _);
            s.Grow(); s.Grow();
            Assert.AreEqual(2, s.RunEnd);
            s.InsertWords(1.0);
            s.SelectTile(0);
            Assert.IsTrue(s.Grow().Ok);
            Assert.AreEqual(1, s.RunEnd);
        }

        [Test] public void SameWords_CanBeCaptionedAgain()
        {
            var s = New(out var d);
            s.InsertWords(1.0);
            s.SelectTile(0);
            Assert.IsTrue(s.InsertWords(2.0).Ok);
            Assert.AreEqual(2, d.manualCaptions.Count);
            Assert.AreEqual(0, d.manualCaptions[1].startWord);
            Assert.AreEqual(1, s.RunStart);
        }

        [Test] public void TapTile_StartThenEnd_SelectsTheWordsBetween()
        {
            var s = New(out _, 6);
            s.TapTile(1);                       // first tap: start word (replaces the suggested word 0)
            Assert.AreEqual(1, s.RunStart); Assert.AreEqual(1, s.RunEnd);
            s.TapTile(4);                       // end word: 1..4
            Assert.AreEqual(1, s.RunStart); Assert.AreEqual(4, s.RunEnd);
            s.TapTile(5);                       // one more, one by one
            Assert.AreEqual(1, s.RunStart); Assert.AreEqual(5, s.RunEnd);
            s.TapTile(0);                       // before the start: extends backwards
            Assert.AreEqual(0, s.RunStart); Assert.AreEqual(5, s.RunEnd);
        }

        [Test] public void TapTile_OnSelectedWord_KeepsOnlyThatWord()
        {
            var s = New(out _, 6);
            s.TapTile(1); s.TapTile(4);
            s.TapTile(3);
            Assert.AreEqual(3, s.RunStart); Assert.AreEqual(3, s.RunEnd);
            s.TapTile(5);                       // a fresh range from it
            Assert.AreEqual(3, s.RunStart); Assert.AreEqual(5, s.RunEnd);
        }

        [Test] public void TapTile_AfterInsertOrNewAyah_StartsAfresh()
        {
            var s = New(out _, 6, 3);
            s.TapTile(0); s.TapTile(1);
            Assert.IsTrue(s.InsertWords(1.0).Ok); // suggestion moves to word 2
            Assert.AreEqual(2, s.RunStart);
            s.TapTile(4);                         // not 2..4: a tap after an insert is a new start
            Assert.AreEqual(4, s.RunStart); Assert.AreEqual(4, s.RunEnd);
            s.GoToAyah(2);
            s.TapTile(2);
            Assert.AreEqual(2, s.RunStart); Assert.AreEqual(2, s.RunEnd);
        }

        [Test] public void Grow_AtVerseEnd_MovesToNextVerse()
        {
            var s = New(out _, 2, 2);
            s.Grow();
            Assert.IsTrue(s.Grow().Ok);
            Assert.AreEqual(2, s.Ayah);
            Assert.AreEqual(0, s.RunStart);
        }

        [Test] public void Grow_LastWordOfLastVerse_Refused()
        {
            var s = New(out _, 1);
            Assert.IsFalse(s.Grow().Ok);
        }

        [Test] public void Shrink_ReducesRun_ThenStepsBack()
        {
            var s = New(out _);
            s.Grow();
            s.Shrink();
            Assert.AreEqual(s.RunStart, s.RunEnd);
            s.SelectTile(2);
            s.Shrink();
            Assert.AreEqual(1, s.RunStart);
        }

        [Test] public void Shrink_AtVerseStart_StepsIntoPreviousVerse()
        {
            var s = New(out _, 3, 3);
            s.GoToAyah(2);
            Assert.IsTrue(s.Shrink().Ok);
            Assert.AreEqual(1, s.Ayah);
            Assert.AreEqual(2, s.RunStart);
        }

        [Test] public void Shrink_FirstWord_Refused()
        {
            var s = New(out _);
            Assert.IsFalse(s.Shrink().Ok);
        }

        [Test] public void PhraseAndSilence_SameValidation_KeepSelection()
        {
            var s = New(out var d);
            s.SelectTile(2);
            Assert.IsTrue(s.InsertPhrase(ManualCaption.PhraseBismillah, 1.0).Ok);
            Assert.IsTrue(s.InsertSilence(2.0).Ok);
            Assert.AreEqual(2, s.RunStart);
            Assert.IsFalse(s.InsertSilence(1.5).Ok);
            Assert.AreEqual(2, d.manualCaptions.Count);
        }

        [Test] public void Delete_UnderPlayhead_RemovesThatCaption_UndoRestores()
        {
            var s = New(out var d);
            s.InsertWords(1.0); s.InsertWords(2.0); s.InsertWords(3.0);
            string middle = d.manualCaptions[1].id;
            Assert.IsTrue(s.DeleteAt(1.5).Ok);
            Assert.AreEqual(2, d.manualCaptions.Count);
            Assert.IsFalse(d.manualCaptions.Exists(c => c.id == middle));
            s.Undo();
            Assert.AreEqual(3, d.manualCaptions.Count);
        }

        [Test] public void Delete_PastAllCaptions_RemovesLast()
        {
            var s = New(out var d);
            s.InsertWords(1.0); s.InsertWords(2.0);
            Assert.IsTrue(s.DeleteAt(5.0).Ok);
            Assert.AreEqual(1, d.manualCaptions.Count);
            Assert.AreEqual(1.0, d.manualCaptions[0].end, 1e-9);
        }

        [Test] public void Delete_NothingToDelete_Refused()
        {
            var s = New(out _);
            Assert.IsFalse(s.DeleteAt(1.0).Ok);
            Assert.IsFalse(s.CanUndo);
        }

        [Test] public void Delete_Middle_NextInsertFillsGap()
        {
            var s = New(out var d);
            s.InsertWords(1.0); s.InsertWords(2.0); s.InsertWords(3.0);
            s.DeleteAt(1.5);
            Assert.IsTrue(s.InsertWords(1.8).Ok);
            Assert.AreEqual(1.0, d.manualCaptions[d.manualCaptions.Count - 1].start, 1e-9);
        }

        [Test] public void Undo_RestoresCaptionsAndSelection_RedoReapplies()
        {
            var s = New(out var d);
            s.Grow();
            s.InsertWords(1.0);
            Assert.IsTrue(s.CanUndo);
            s.Undo();
            Assert.AreEqual(0, d.manualCaptions.Count);
            Assert.AreEqual(0, s.RunStart);
            Assert.AreEqual(1, s.RunEnd);
            Assert.IsTrue(s.CanRedo);
            s.Redo();
            Assert.AreEqual(1, d.manualCaptions.Count);
        }

        [Test] public void Undo_AcrossVerseBoundary_RestoresEarlierVerse()
        {
            var s = New(out _, 1, 2);
            s.InsertWords(1.0);
            Assert.AreEqual(2, s.Ayah);
            s.Undo();
            Assert.AreEqual(1, s.Ayah);
        }

        [Test] public void InsertAfterUndo_ClearsRedo()
        {
            var s = New(out _);
            s.InsertWords(1.0); s.Undo();
            s.InsertWords(2.0);
            Assert.IsFalse(s.CanRedo);
        }

        [Test] public void OtherMediaCaptions_Ignored()
        {
            var d = new ProjectDocument();
            d.manualCaptions.Add(new ManualCaption { id = "x", mediaId = "other", kind = ManualCaptionKind.Silence, start = 0, end = 5 });
            var s = new ManualCaptionSession(d, "m", new Layout(new[] { 3 }));
            Assert.IsTrue(s.InsertWords(1.0).Ok);
        }

        [Test] public void ScriptSwitch_RemapsSelection_KeepsTiming()
        {
            var d = new ProjectDocument();
            var s = new ManualCaptionSession(d, "m", new Layout(new[] { 4 }));
            s.InsertWords(1.0);
            s.SelectTile(2);
            s.SetLayout(new Layout(new[] { 4 }, merge: true));
            Assert.AreEqual(1, s.RunStart);
            Assert.AreEqual(1, s.RunEnd);
            Assert.AreEqual(1.0, d.manualCaptions[0].end, 1e-9);
        }

        [Test] public void MergedTile_PartialCaption_ShowsWholeTile()
        {
            var d = new ProjectDocument();
            var s = new ManualCaptionSession(d, "m", new Layout(new[] { 4 }, merge: true));
            d.manualCaptions.Add(new ManualCaption { id = "c", mediaId = "m", kind = ManualCaptionKind.Words, surah = 1, ayah = 1, startWord = 1, endWord = 1, start = 0, end = 1 });
            Assert.Contains(1, s.TilesOf(d.manualCaptions[0]));
        }

        [Test] public void Document_RoundTripsThroughJson()
        {
            var s = New(out var d);
            s.InsertWords(1.0);
            var back = UnityEngine.JsonUtility.FromJson<ProjectDocument>(UnityEngine.JsonUtility.ToJson(d));
            Assert.AreEqual(1, back.manualCaptions.Count);
            Assert.AreEqual("m", back.manualCaptions[0].mediaId);
        }

        [Test] public void PlacementChange_IsOneUndoStep()
        {
            var s = New(out var d);
            var before = new CaptionPlacement { centerX = 0.5f, centerY = 0.7f, scale = 1f };
            d.captionPlacement = new CaptionPlacement { centerX = 0.3f, centerY = 0.4f, scale = 1.5f };
            s.RecordPlacementChange(before);
            Assert.IsTrue(s.CanUndo);
            s.Undo();
            Assert.AreEqual(0.5f, d.captionPlacement.centerX, 1e-4);
            s.Redo();
            Assert.AreEqual(1.5f, d.captionPlacement.scale, 1e-4);
        }

        [Test] public void ClipMap_MapsTimelineToSourceTime()
        {
            var clip = new TimelineClip { sourceIn = 2, sourceOut = 12, timelineStart = 5 };
            var map = new CaptionClipMap(clip);
            Assert.AreEqual(2.0, map.ToMedia(5), 1e-9);
            Assert.AreEqual(7.0, map.ToMedia(10), 1e-9);
            Assert.AreEqual(10.0, map.ToTimeline(7), 1e-9);
            Assert.AreEqual(12.0, map.ClampMedia(99), 1e-9);
            Assert.AreEqual(2.0, map.ClampMedia(-3), 1e-9);
        }

        // ---- trim grips ----
        private static ManualCaptionSession Three(out ProjectDocument d)
        {
            var s = New(out d);
            s.InsertWords(2.0);   // 0..2
            s.InsertWords(4.0);   // 2..4
            s.InsertWords(6.0);   // 4..6
            return s;
        }

        [Test] public void Trim_StartStopsAtPreviousCaption_EndAtNext()
        {
            var s = Three(out var d);
            var mid = d.manualCaptions[1];
            Assert.IsTrue(s.BeginTrim(mid.id));
            s.ApplyTrim(CaptionEdge.Start, 0.5);
            Assert.AreEqual(2.0, mid.start, 1e-9, "start never passes the previous caption's end");
            s.ApplyTrim(CaptionEdge.Start, 3.0);
            Assert.AreEqual(3.0, mid.start, 1e-9);
            s.ApplyTrim(CaptionEdge.End, 9.0);
            Assert.AreEqual(4.0, mid.end, 1e-9, "end never passes the next caption's start");
            Assert.IsTrue(s.CommitTrim());
            s.Undo();
            Assert.AreEqual(2.0, d.manualCaptions[1].start, 1e-9);
        }

        [Test] public void Trim_KeepsMinDuration_AndMediaRange()
        {
            var s = Three(out var d);
            s.Floor = 0.0; s.Ceiling = 7.0;
            var last = d.manualCaptions[2];
            s.BeginTrim(last.id);
            s.ApplyTrim(CaptionEdge.Start, 5.99);
            Assert.AreEqual(6.0 - CaptionChain.MinDuration, last.start, 1e-9);
            s.ApplyTrim(CaptionEdge.End, 50.0);
            Assert.AreEqual(7.0, last.end, 1e-9, "end stops at the clip's end");
            s.CommitTrim();
            var first = d.manualCaptions[0];
            s.Floor = 0.5;
            s.BeginTrim(first.id);
            s.ApplyTrim(CaptionEdge.Start, -3.0);
            Assert.AreEqual(0.5, first.start, 1e-9, "start stops at the clip's start");
            s.AbortTrim();
            Assert.AreEqual(0.0, first.start, 1e-9, "abort restores the edges");
        }

        [Test] public void Trim_WithoutChange_LeavesNoUndo_AndKeepsRedo()
        {
            var s = Three(out var d);
            s.Undo();
            Assert.IsTrue(s.CanRedo);
            int count = d.manualCaptions.Count;
            s.BeginTrim(d.manualCaptions[0].id);
            s.ApplyTrim(CaptionEdge.End, d.manualCaptions[0].end);
            Assert.IsFalse(s.CommitTrim());
            Assert.IsTrue(s.CanRedo, "an unchanged grab must not clear redo");
            s.Redo();
            Assert.AreEqual(count + 1, d.manualCaptions.Count);
        }

        [Test] public void DeleteById_RemovesThatCaption()
        {
            var s = Three(out var d);
            string id = d.manualCaptions[1].id;
            Assert.IsTrue(s.DeleteById(id).Ok);
            Assert.IsNull(s.Find(id));
            s.Undo();
            Assert.IsNotNull(s.Find(id));
        }

        // ---- placement per caption ----
        [Test] public void OwnPlacement_ThenApplyToAll_IsUndoable()
        {
            var s = Three(out var d);
            var c = d.manualCaptions[1];
            Assert.AreSame(d.captionPlacement, CaptionPlacements.Effective(d, c));
            s.MarkUndoPoint();
            CaptionPlacements.SetOwn(c, new CaptionPlacement { centerX = 0.2f, centerY = 0.3f });
            Assert.AreEqual(0.2f, CaptionPlacements.Effective(d, c).centerX, 1e-4);
            Assert.AreEqual(0.5f, CaptionPlacements.Effective(d, d.manualCaptions[0]).centerX, 1e-4, "others keep the default");
            s.ApplyPlacementToAll(CaptionPlacements.Effective(d, c));
            Assert.IsFalse(d.manualCaptions.Any(x => x.hasPlacement));
            Assert.AreEqual(0.2f, CaptionPlacements.Effective(d, d.manualCaptions[0]).centerX, 1e-4);
            s.Undo();
            Assert.AreEqual(0.5f, d.captionPlacement.centerX, 1e-4);
            Assert.IsTrue(d.manualCaptions[1].hasPlacement);
            s.Undo();
            Assert.IsFalse(d.manualCaptions[1].hasPlacement);
        }

        [Test] public void TranslationBox_DefaultsAttached_AndSurvivesCloneUndoAndJson()
        {
            var d = UnityEngine.JsonUtility.FromJson<ProjectDocument>(
                "{\"captionPlacement\":{\"centerX\":0.4,\"centerY\":0.6,\"width\":0.8,\"scale\":1.2}}");
            Assert.IsFalse(d.captionPlacement.trDetached, "older projects keep the translation under the Arabic");
            Assert.AreEqual(0.4f, d.captionPlacement.centerX, 1e-4);

            var s = Three(out var doc);
            var c = doc.manualCaptions[1];
            s.MarkUndoPoint();
            CaptionPlacements.SetOwn(c, new CaptionPlacement
            {
                centerX = 0.3f, centerY = 0.5f, trDetached = true, trX = 0.6f, trY = 0.9f, trWidth = 0.5f, trScale = 1.4f
            });
            var own = CaptionPlacements.Effective(doc, c);
            Assert.IsTrue(own.trDetached);
            var clone = own.Clone();
            Assert.AreEqual(0.6f, clone.trX, 1e-4);
            Assert.AreEqual(1.4f, clone.trScale, 1e-4);
            var json = UnityEngine.JsonUtility.FromJson<CaptionPlacement>(UnityEngine.JsonUtility.ToJson(own));
            Assert.AreEqual(0.5f, json.trWidth, 1e-4);

            s.ApplyPlacementToAll(own);
            Assert.IsTrue(doc.captionPlacement.trDetached);
            Assert.IsTrue(CaptionPlacements.Effective(doc, doc.manualCaptions[0]).trDetached);
            s.Undo();
            Assert.IsFalse(doc.captionPlacement.trDetached);
            Assert.IsTrue(doc.manualCaptions[1].placement.trDetached);
        }

        [Test] public void OldJson_WithoutPlacement_UsesDefault()
        {
            var d = UnityEngine.JsonUtility.FromJson<ProjectDocument>(
                "{\"manualCaptions\":[{\"id\":\"a\",\"mediaId\":\"m\",\"start\":0,\"end\":1}]}");
            Assert.IsFalse(d.manualCaptions[0].hasPlacement);
            Assert.AreSame(d.captionPlacement, CaptionPlacements.Effective(d, d.manualCaptions[0]));
        }
    }
}
