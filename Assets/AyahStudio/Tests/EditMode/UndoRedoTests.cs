using NUnit.Framework;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.Tests.EditMode
{
    public class UndoRedoTests
    {
        private static ProjectDocument Doc(string name)
        {
            return new ProjectDocument { metadata = new ProjectMetadata { id = "x", name = name } };
        }

        [Test]
        public void Undo_RestoresPreviousSnapshot()
        {
            var stack = new UndoRedoStack();
            var live = Doc("before");
            stack.PushSnapshot(live);
            live.metadata.name = "after";

            var restored = stack.Undo(live);
            Assert.AreEqual("before", restored.metadata.name);
            Assert.IsTrue(stack.CanRedo);
        }

        [Test]
        public void Redo_ReappliesChange()
        {
            var stack = new UndoRedoStack();
            var live = Doc("before");
            stack.PushSnapshot(live);
            live.metadata.name = "after";
            var undone = stack.Undo(live);
            var redone = stack.Redo(undone);
            Assert.AreEqual("after", redone.metadata.name);
        }

        [Test]
        public void NewPush_ClearsRedo()
        {
            var stack = new UndoRedoStack();
            var live = Doc("a");
            stack.PushSnapshot(live);
            live.metadata.name = "b";
            stack.Undo(live);
            Assert.IsTrue(stack.CanRedo);
            stack.PushSnapshot(live);
            Assert.IsFalse(stack.CanRedo);
        }

        [Test]
        public void Snapshots_AreIndependentClones()
        {
            var stack = new UndoRedoStack();
            var live = Doc("original");
            stack.PushSnapshot(live);
            live.metadata.name = "mutated";
            var restored = stack.Undo(live);
            Assert.AreEqual("original", restored.metadata.name);
        }

        [Test]
        public void Capacity_TrimsOldest()
        {
            var stack = new UndoRedoStack(2);
            var live = Doc("0");
            for (int i = 0; i < 5; i++)
            {
                stack.PushSnapshot(live);
                live.metadata.name = (i + 1).ToString();
            }
            Assert.IsTrue(stack.CanUndo);
            stack.Undo(live);
            stack.Undo(live);
            Assert.IsFalse(stack.CanUndo);
        }

        [Test]
        public void EmptyStack_UndoReturnsNull()
        {
            var stack = new UndoRedoStack();
            Assert.IsNull(stack.Undo(Doc("a")));
            Assert.IsFalse(stack.CanUndo);
        }
    }
}
