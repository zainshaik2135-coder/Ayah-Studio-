using System.Collections.Generic;
using AyahStudio.Projects;
using UnityEngine;

namespace AyahStudio.Editor
{
    /// <summary>
    /// Snapshot-based undo/redo for the project document. One entry per completed action:
    /// call <see cref="PushSnapshot"/> once before a mutation (or once at the end of a drag),
    /// never per-frame. Snapshots are deep clones so history is independent of the live doc.
    /// </summary>
    public class UndoRedoStack
    {
        private readonly int _capacity;
        private readonly LinkedList<ProjectDocument> _undo = new LinkedList<ProjectDocument>();
        private readonly LinkedList<ProjectDocument> _redo = new LinkedList<ProjectDocument>();

        public UndoRedoStack(int capacity = 100)
        {
            _capacity = Mathf.Max(1, capacity);
        }

        public bool CanUndo => _undo.Count > 0;
        public bool CanRedo => _redo.Count > 0;

        public void Clear()
        {
            _undo.Clear();
            _redo.Clear();
        }

        /// <summary>Capture the current state before applying a change. Clears redo history.</summary>
        public void PushSnapshot(ProjectDocument current)
        {
            if (current == null) return;
            _undo.AddLast(Clone(current));
            _redo.Clear();
            Trim(_undo);
        }

        /// <summary>Drops the newest undo entry (an edit that was refused after its snapshot).</summary>
        public void DiscardLast()
        {
            if (_undo.Count > 0) _undo.RemoveLast();
        }

        /// <summary>Returns the previous state, or null if nothing to undo.</summary>
        public ProjectDocument Undo(ProjectDocument current)
        {
            if (_undo.Count == 0) return null;
            var previous = _undo.Last.Value;
            _undo.RemoveLast();
            if (current != null) _redo.AddLast(Clone(current));
            Trim(_redo);
            return previous;
        }

        /// <summary>Returns the next state, or null if nothing to redo.</summary>
        public ProjectDocument Redo(ProjectDocument current)
        {
            if (_redo.Count == 0) return null;
            var next = _redo.Last.Value;
            _redo.RemoveLast();
            if (current != null) _undo.AddLast(Clone(current));
            Trim(_undo);
            return next;
        }

        private void Trim(LinkedList<ProjectDocument> list)
        {
            while (list.Count > _capacity) list.RemoveFirst();
        }

        private static ProjectDocument Clone(ProjectDocument doc)
        {
            return JsonUtility.FromJson<ProjectDocument>(JsonUtility.ToJson(doc));
        }
    }
}
