using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// Clip transition: how the cut INTO the selected video clip looks (flash, dip to black, glitch) and how long it takes.
    /// Preview and export draw it through the effects pipeline. One sheet visit = at most one undo step.
    /// </summary>
    public sealed partial class EditorView
    {
        private void ShowClipTransition()
        {
            var clip = ClipEditing.Find(_document, _state.selectedClipId, out var lane);
            if (clip == null || lane != ClipLane.Video)
            {
                UIKit.Notice(Root, "Transition", "Select a clip on the video track first.");
                return;
            }
            if (_document.videoClips.IndexOf(clip) <= 0)
            {
                UIKit.Notice(Root, "Transition", "The first clip has no clip before it. Select the clip after a cut.");
                return;
            }
            PausePlayback();

            bool recorded = false;
            void Change(System.Action edit)
            {
                if (!recorded) { RecordUndo(); recorded = true; }
                edit();
                MarkDirty();
                UpdateUndoRedo();
            }

            var modal = new UIKit.Modal(Root, "Transition");
            UIKit.Text("Into this clip", "st-label", modal.Content);
            var kinds = UIKit.Element("TransitionKinds", "st-swatches", modal.Content);
            var head = UIKit.Element("TransitionHead", "st-labels", modal.Content);
            UIKit.Text("Length", "st-label", head);
            var value = UIKit.Text(string.Empty, "st-value", head);
            var slider = new Slider(ClipTransitions.MinLength * 10f, ClipTransitions.MaxLength * 10f) { name = "TransitionLength" };
            slider.AddToClassList("st-slider");
            modal.Content.Add(slider);

            void Show()
            {
                int k = ClipTransitions.ShaderKind(clip.transition);
                int i = 0;
                foreach (var b in kinds.Children()) b.EnableInClassList("st-tab-on", i++ == k);
                value.text = clip.transitionLength.ToString("0.0") + " s";
                slider.SetValueWithoutNotify(clip.transitionLength * 10f);
                slider.SetEnabled(k > 0);
            }
            void Kind(string label, string stored)
            {
                var b = UIKit.Button(label, () => { Change(() => clip.transition = stored); Show(); }, "st-pill el-option");
                b.name = "Transition_" + (stored.Length == 0 ? "none" : stored);
                kinds.Add(b);
            }
            Kind("None", string.Empty);
            for (int i = 0; i < ClipTransitions.Kinds.Length; i++) Kind(ClipTransitions.Labels[i], ClipTransitions.Kinds[i]);
            slider.RegisterValueChangedCallback(e =>
            {
                float v = Mathf.Round(e.newValue) / 10f;
                if (Mathf.Approximately(v, clip.transitionLength)) return;
                Change(() => clip.transitionLength = v);
                Show();
            });
            modal.Actions.Add(UIKit.Button("Done", modal.Close, "primary"));
            Show();
            modal.AfterClose += () => { if (recorded) RefreshAfterEdit(); };
        }
    }
}
