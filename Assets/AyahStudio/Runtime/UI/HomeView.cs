using System;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    public sealed class HomeView
    {
        public VisualElement Root { get; }
        private readonly AppRoot _app;
        private readonly VisualElement _projects;
        private readonly VisualElement _content;
        private readonly Label _count;

        public HomeView(AppRoot app)
        {
            _app = app;
            Root = UIKit.Element("HomeView", "screen home");
            var scroll = UIKit.Scroll("HomeScroll", "home-scroll");
            Root.Add(scroll);
            var content = UIKit.Element("HomeContent", "home-content", scroll);
            _content = content;

            var brand = UIKit.Element("Brand", "brand-row", content);
            UIKit.Element("BrandMark", "brand-mark", brand);
            UIKit.Text("AYAH STUDIO", "brand-name", brand);

            var hero = UIKit.Element("Hero", "home-hero", content);
            hero.Add(UIKit.Button("New project", ShowCreate, "primary new-project", "plus"));

            var heading = UIKit.Element("ProjectsHeading", "section-heading", content);
            UIKit.Text("Your projects", "section-title", heading);
            _count = UIKit.Text("", "count-badge", heading);
            _projects = UIKit.Element("RecentProjects", "project-list", content);
            Refresh();
        }

        /// <summary>
        /// Keeps the page background edge to edge while the scrolling content clears any notch
        /// or navigation bar. Ordered (left, top, right, bottom).
        /// </summary>
        public void ApplySafeInsets(Vector4 insets)
        {
            // Base 40px page gutter is in the stylesheet; this only ADDS the device inset, so a
            // notch pushes the text further in and a plain rectangle adds nothing extra.
            _content.style.paddingLeft = HomeGutter + insets.x;
            _content.style.paddingRight = HomeGutter + insets.z;
            _content.style.paddingTop = HomePaddingTop + insets.y;
            _content.style.paddingBottom = HomeGutter + insets.w;
        }

        private const float HomeGutter = 20f;
        private const float HomePaddingTop = 28f;

        public void Refresh()
        {
            _projects.Clear();
            var recent = _app.Repository.ListRecent();
            _count.text = recent.Count.ToString();
            if (recent.Count == 0)
            {
                var empty = UIKit.Element("EmptyState", "library-empty", _projects);
                var icon = UIKit.Element("EmptyIcon", "empty-icon", empty);
                icon.Add(UIKit.Icon("media"));
                UIKit.Text("No projects yet", "empty-title", empty);
                return;
            }
            foreach (var entry in recent) BuildRow(entry);
        }

        private void BuildRow(ProjectIndexEntry entry)
        {
            var card = UIKit.Element("Project_" + entry.id, "project-card", _projects);
            var thumbnail = UIKit.Element("CanvasRatio", "project-thumbnail", card);
            float ratio = entry.aspectRatio.WidthOverHeight();
            var frame = UIKit.Element("RatioFrame", "ratio-frame", thumbnail);
            frame.style.width = ratio >= 1f ? 40f : 36f * ratio;
            frame.style.height = ratio >= 1f ? 40f / ratio : 36f;
            frame.Add(UIKit.Icon("play"));
            var info = UIKit.Element("ProjectInfo", "project-info", card);
            UIKit.Text(entry.name, "project-name", info).tooltip = entry.name;
            var meta = UIKit.Element("ProjectMetadata", "project-meta", info);
            UIKit.Text(entry.aspectRatio.DisplayName(), "ratio-badge", meta);
            UIKit.Text(DateTimeOffset.FromUnixTimeMilliseconds(entry.updatedAtUnixMs).LocalDateTime.ToString("MMM d, yyyy"), "small muted", meta);
            var actions = UIKit.Element("ProjectActions", "project-actions", card);
            actions.Add(UIKit.IconButton("Open " + entry.name, "arrow", () => _app.OpenProject(entry.id)));
            var delete = UIKit.IconButton("Delete " + entry.name, "trash", () => ConfirmDelete(entry));
            delete.AddToClassList("delete-button");
            actions.Add(delete);
        }

        private void ShowCreate() => new ProjectCreateView(_app, Root);

        private void ConfirmDelete(ProjectIndexEntry entry)
        {
            var modal = new UIKit.Modal(Root, "Delete project?");
            UIKit.Text(entry.name, "delete-project-name", modal.Content);
            UIKit.Text("This removes the project and its local media. This cannot be undone.", "body muted modal-description", modal.Content);
            var error = UIKit.Text("", "validation-error", modal.Content);
            modal.Actions.Add(UIKit.Button("Cancel", modal.Close, "secondary"));
            modal.Actions.Add(UIKit.Button("Delete project", () =>
            {
                try
                {
                    _app.DeleteProject(entry.id);
                    modal.Close();
                }
                catch (Exception exception)
                {
                    UnityEngine.Debug.LogError($"[App] Delete failed: {exception.Message}");
                    error.text = "Couldn't delete the project. Please try again.";
                }
            }, "danger"));
            modal.FocusFirst();
        }
    }
}
