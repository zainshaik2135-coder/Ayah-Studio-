using System;
using System.Collections.Generic;
using AyahStudio.Projects;

namespace AyahStudio.Editor
{
    /// <summary>What a sub-layer item is. New kinds (text, overlay, effect) are added here and in <see cref="SubLayers.Items"/>.</summary>
    public enum SubItemKind
    {
        Audio = 0,
        Caption = 1
    }

    /// <summary>A read-only view of one item on a sub-layer (below the fixed media track).</summary>
    public readonly struct SubItem
    {
        public readonly SubItemKind Kind;
        public readonly string Id;
        public readonly double Start;
        public readonly double End;
        public readonly int Layer;

        public SubItem(SubItemKind kind, string id, double start, double end, int layer)
        {
            Kind = kind;
            Id = id;
            Start = start;
            End = end;
            Layer = layer;
        }

        public double Duration => Math.Max(0.0, End - Start);

        /// <summary>The selection lane the editor uses for this kind.</summary>
        public ClipLane Lane => Kind == SubItemKind.Audio ? ClipLane.Audio : ClipLane.Caption;
    }

    /// <summary>
    /// Pure sub-layer rules. Items are placed freely in time (no snapping, start >= 0); two items on
    /// the same layer never overlap: a placement that would overlap opens a NEW layer at that index
    /// and pushes the layers at and below it down. Layer indexes stay contiguous (empty layers close).
    /// </summary>
    public static class SubLayers
    {
        /// <summary>Half-open overlap with a tiny tolerance, so items that merely touch are fine.</summary>
        private const double Epsilon = 1e-6;

        public static List<SubItem> Items(ProjectDocument doc)
        {
            var items = new List<SubItem>();
            if (doc == null) return items;
            if (doc.audioClips != null)
                foreach (var c in doc.audioClips)
                    if (c != null) items.Add(new SubItem(SubItemKind.Audio, c.id, c.timelineStart, c.TimelineEnd, c.layerIndex));
            if (doc.captions != null)
                foreach (var c in doc.captions)
                    if (c != null) items.Add(new SubItem(SubItemKind.Caption, c.id, c.timelineStart, c.timelineEnd, c.layerIndex));
            return items;
        }

        public static int LayerCount(ProjectDocument doc)
        {
            int max = -1;
            foreach (var item in Items(doc)) max = Math.Max(max, item.Layer);
            return max + 1;
        }

        public static bool TryGet(ProjectDocument doc, string id, out SubItem item)
        {
            foreach (var candidate in Items(doc))
                if (candidate.Id == id) { item = candidate; return true; }
            item = default;
            return false;
        }

        public static bool Overlaps(ProjectDocument doc, int layer, double start, double end, string excludeId)
        {
            foreach (var item in Items(doc))
            {
                if (item.Layer != layer || item.Id == excludeId) continue;
                if (start < item.End - Epsilon && item.Start < end - Epsilon) return true;
            }
            return false;
        }

        /// <summary>
        /// The layer a NEW item spanning [start, end) should go on: the first layer free over that span,
        /// or a new layer below the rest. Does not change the document.
        /// </summary>
        public static int FirstFreeLayer(ProjectDocument doc, double start, double end)
        {
            int count = LayerCount(doc);
            for (int layer = 0; layer < count; layer++)
                if (!Overlaps(doc, layer, start, end, null)) return layer;
            return count;
        }

        /// <summary>
        /// Puts an item that was just placed at [start, end) on <paramref name="layer"/> without overlap:
        /// if that layer is taken there, a new layer is inserted at that index. Normalizes afterwards.
        /// </summary>
        public static void Place(ProjectDocument doc, string id, int layer)
        {
            if (!TryGet(doc, id, out var item)) return;
            layer = Math.Max(-1, layer);
            if (layer >= 0 && Overlaps(doc, layer, item.Start, item.End, id))
            {
                ShiftLayersFrom(doc, layer, id);
            }
            else if (layer < 0)
            {
                // Above the first row: everything moves down one, the item takes row 0.
                ShiftLayersFrom(doc, 0, id);
                layer = 0;
            }
            SetLayer(doc, id, layer);
            doc.NormalizeLayers();
        }

        /// <summary>
        /// Moves an item in time and/or to another layer. <paramref name="targetLayer"/> may be -1 (a new
        /// layer above the first) or LayerCount (a new layer below the last). Duration and source trim
        /// are untouched. Refuses only when nothing would change.
        /// </summary>
        public static EditResult Move(ProjectDocument doc, string id, double desiredStart, int targetLayer)
        {
            if (!TryGet(doc, id, out var item)) return EditResult.Refused("Select an item on the timeline first.");
            double start = Math.Max(0.0, desiredStart);
            int count = LayerCount(doc);
            targetLayer = Math.Max(-1, Math.Min(count, targetLayer));
            bool sameTime = Math.Abs(start - item.Start) < 0.001;
            bool sameLayer = targetLayer == item.Layer;
            if (sameTime && sameLayer) return EditResult.Refused("The item is already there.");
            // Moving alone onto a "new" row next to its own (now empty) row is a no-op too.
            bool newRowAbove = targetLayer < 0 && item.Layer == 0;
            bool newRowBelow = targetLayer == count && item.Layer == count - 1;
            if (sameTime && IsAloneOnLayer(doc, item) && (newRowAbove || newRowBelow))
                return EditResult.Refused("The item is already there.");

            SetStart(doc, id, start);
            Place(doc, id, targetLayer);
            return EditResult.Done(id);
        }

        private static bool IsAloneOnLayer(ProjectDocument doc, SubItem item)
        {
            foreach (var other in Items(doc))
                if (other.Layer == item.Layer && other.Id != item.Id) return false;
            return true;
        }

        private static void ShiftLayersFrom(ProjectDocument doc, int layer, string exceptId)
        {
            if (doc.audioClips != null)
                foreach (var c in doc.audioClips)
                    if (c != null && c.id != exceptId && c.layerIndex >= layer) c.layerIndex++;
            if (doc.captions != null)
                foreach (var c in doc.captions)
                    if (c != null && c.id != exceptId && c.layerIndex >= layer) c.layerIndex++;
        }

        private static void SetLayer(ProjectDocument doc, string id, int layer)
        {
            if (doc.audioClips != null)
                foreach (var c in doc.audioClips) if (c != null && c.id == id) { c.layerIndex = layer; return; }
            if (doc.captions != null)
                foreach (var c in doc.captions) if (c != null && c.id == id) { c.layerIndex = layer; return; }
        }

        private static void SetStart(ProjectDocument doc, string id, double start)
        {
            if (doc.audioClips != null)
                foreach (var c in doc.audioClips)
                    if (c != null && c.id == id) { c.timelineStart = start; SortAudio(doc); return; }
            if (doc.captions != null)
                foreach (var c in doc.captions)
                    if (c != null && c.id == id)
                    {
                        double duration = c.Duration;
                        c.timelineStart = start;
                        c.timelineEnd = start + duration;
                        return;
                    }
        }

        private static void SortAudio(ProjectDocument doc) =>
            doc.audioClips.Sort((a, b) => a.timelineStart.CompareTo(b.timelineStart));

        public static CaptionSegment FindCaption(ProjectDocument doc, string id)
        {
            if (doc?.captions == null || string.IsNullOrEmpty(id)) return null;
            foreach (var c in doc.captions) if (c != null && c.id == id) return c;
            return null;
        }
    }
}
