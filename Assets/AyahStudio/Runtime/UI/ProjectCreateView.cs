using System;
using System.Collections.Generic;
using UnityEngine.UIElements;
using AyahStudio.Core;

namespace AyahStudio.UI
{
    public sealed class ProjectCreateView
    {
        private readonly AppRoot _app;
        private readonly UIKit.Modal _modal;
        private readonly TextField _name;
        private readonly Label _error;

        public ProjectCreateView(AppRoot app, VisualElement screen)
        {
            _app = app;
            _modal = new UIKit.Modal(screen, "Create a project");
            // The canvas is no longer chosen here: it is derived from the first clip the
            // user imports (see AspectRatioExtensions.Detect), so a vertical video gets a
            // vertical preview automatically.
            _name = new TextField("Project name") { name = "ProjectName", maxLength = 60 };
            _name.AddToClassList("project-name-input");
            _name.textEdition.placeholder = "e.g. Surah Al-Mulk";
            _modal.Content.Add(_name);
            _error = UIKit.Text("", "validation-error", _modal.Content);
            _name.RegisterValueChangedCallback(_ => _error.text = "");
            _modal.Actions.Add(UIKit.Button("Cancel", _modal.Close, "secondary"));
            _modal.Actions.Add(UIKit.Button("Create project", TryCreate, "primary", "arrow"));
            _modal.FocusFirst();
        }

        private void TryCreate()
        {
            if (string.IsNullOrWhiteSpace(_name.value))
            {
                _error.text = "Please enter a project name.";
                _name.Focus();
                return;
            }
            try
            {
                _app.CreateAndOpen(_name.value.Trim());
                _modal.Close();
            }
            catch (Exception exception)
            {
                UnityEngine.Debug.LogError($"[App] Create failed: {exception.Message}");
                _error.text = "Couldn't create the project. Please try again.";
            }
        }
    }
}
