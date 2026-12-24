using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Editor;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    /// <summary>
    /// Clip volume: the selected video or audio clip's sound level (0-100 %) and mute. Preview and export
    /// both read <see cref="TimelineClip.Gain"/>. One sheet visit = at most one undo step.
    /// </summary>
    public sealed partial class EditorView
    {
        private void ShowClipVolume()
        {
            var clip = ClipEditing.Find(_document, _state.selectedClipId, out _);
            if (clip == null)
            {
                UIKit.Notice(Root, "Volume", "Select a video or audio clip first.");
                return;
            }
            var asset = _document.FindMedia(clip.mediaAssetId);
            if (asset != null && asset.kind == MediaKind.Image)
            {
                UIKit.Notice(Root, "Volume", "Images have no sound.");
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

            var modal = new UIKit.Modal(Root, "Volume");
            var head = UIKit.Element("VolumeHead", "st-labels", modal.Content);
            UIKit.Text("Clip volume", "st-label", head);
            var value = UIKit.Text(string.Empty, "st-value", head);
            value.name = "VolumeValue";
            var slider = new Slider(0f, 100f) { name = "VolumeBar" };
            slider.AddToClassList("st-slider");
            modal.Content.Add(slider);
            Button mute = null;

            void Show()
            {
                value.text = clip.muted ? "Muted" : Mathf.RoundToInt(clip.volume * 100f) + "%";
                slider.SetValueWithoutNotify(clip.volume * 100f);
                slider.SetEnabled(!clip.muted);
                mute.EnableInClassList("selected", clip.muted);
                var label = mute.Q<Label>();
                if (label != null) label.text = clip.muted ? "Sound on" : "Mute";
            }

            slider.RegisterValueChangedCallback(e =>
            {
                float v = Mathf.Round(e.newValue) / 100f;
                if (Mathf.Approximately(v, clip.volume)) return;
                Change(() => clip.volume = v);
                Show();
            });
            mute = UIKit.Button("Mute", () =>
            {
                Change(() => clip.muted = !clip.muted);
                Show();
            }, "secondary volume-mute", "mute");
            mute.name = "VolumeMute";
            modal.Actions.Add(mute);
            modal.Actions.Add(UIKit.Button("Done", modal.Close, "primary"));
            Show();
            modal.AfterClose += () => { if (recorded) RefreshAfterEdit(); };
        }
    }
}
