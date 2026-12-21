using System;
using UnityEngine.UIElements;
using AyahStudio.Editor;

namespace AyahStudio.UI
{
    public sealed class ToolPanelView
    {
        public VisualElement Root { get; }

        public ToolPanelView(ToolType tool, Action close, Func<VisualElement> buildBody = null)
        {
            Root = UIKit.Element("ToolPanel", "tool-panel");
            var header = UIKit.Element("ToolHeader", "tool-header", Root);
            var title = UIKit.Element("ToolTitle", "tool-title-group", header);
            UIKit.Text(Title(tool), "section-title", title);
            header.Add(UIKit.IconButton("Close section", "close", close));
            var scroll = UIKit.Scroll("ToolBody", "tool-body");
            Root.Add(scroll);
            scroll.Add(buildBody != null ? buildBody() : FeatureStatus(tool, scroll));
        }

        private static VisualElement FeatureStatus(ToolType tool, VisualElement parent)
        {
            var card = UIKit.Element("FeatureStatus", "feature-status");
            var icon = UIKit.Element("FeatureIcon", "feature-icon", card);
            icon.Add(UIKit.Icon(IconName(tool)));
            UIKit.Text(Title(tool), "feature-title", card);
            UIKit.Text("Coming soon", "feature-badge", card);
            return card;
        }

        public static string IconName(ToolType tool)
        {
            switch (tool)
            {
                case ToolType.Captions: return "captions";
                case ToolType.Text: return "style";
                case ToolType.Templates: return "templates";
                default: return "media";
            }
        }

        public static string Title(ToolType tool)
        {
            switch (tool)
            {
                case ToolType.Captions: return "Quran captions";
                case ToolType.Text: return "Text";
                case ToolType.Templates: return "Templates";
                default: return tool.ToString();
            }
        }
    }
}
