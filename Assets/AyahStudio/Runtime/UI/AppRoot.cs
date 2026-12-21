using System;
using System.IO;
using UnityEngine;
using UnityEngine.UIElements;
using AyahStudio.Core;
using AyahStudio.Projects;

namespace AyahStudio.UI
{
    public class AppRoot : MonoBehaviour
    {
        public ProjectRepository Repository { get; private set; }
        public VisualElement Root { get; private set; }

        private UIDocument _document;
        private PanelSettings _panelSettings;
        /// <summary>The app's panel (theme, text settings): off-screen text rendering copies it.</summary>
        public PanelSettings Panel => _panelSettings;
        private StyleSheet _styleSheet;
        private HomeView _home;
        private EditorView _editor;
        private GameObject _ownedCamera;
        private Rect _safeArea;
        private Vector2Int _screenSize;
        private Vector4 _insets;

        /// <summary>
        /// Live safe-area insets in UI pixels, ordered (left, top, right, bottom). The app
        /// background always bleeds to every bezel; views apply these to their own content rows
        /// so nothing sits under a notch while no black frame is drawn around the screen.
        /// </summary>
        public Vector4 Insets => _insets;

        private void Awake()
        {
            if (Camera.main == null)
            {
                _ownedCamera = new GameObject("Main Camera");
                _ownedCamera.tag = "MainCamera";
                var camera = _ownedCamera.AddComponent<Camera>();
                camera.clearFlags = CameraClearFlags.SolidColor;
                camera.backgroundColor = DesignTokens.Background;
                camera.orthographic = true;
                _ownedCamera.AddComponent<AudioListener>();
            }
        }

        private void OnEnable()
        {
            if (Repository == null)
                Repository = new ProjectRepository(Path.Combine(Application.persistentDataPath, "AyahStudio"));
            if (_document == null) BuildDocument();
            _document.enabled = true;
            Root = _document.rootVisualElement;
            Root.AddToClassList("app");
            if (!Root.styleSheets.Contains(_styleSheet)) Root.styleSheets.Add(_styleSheet);
            Root.RegisterCallback<GeometryChangedEvent>(OnRootGeometryChanged);
            Root.Clear();
            if (_editor != null) Root.Add(_editor.Root);
            else ShowHome();
        }

        private void BuildDocument()
        {
            _styleSheet = Resources.Load<StyleSheet>("AyahStudio");
            var template = Resources.Load<PanelSettings>("AyahPanelSettings");
            if (_styleSheet == null || template == null || template.themeStyleSheet == null)
                throw new InvalidOperationException("AyahStudio UI styles or runtime panel settings are missing.");

            _panelSettings = Instantiate(template);
            _panelSettings.name = "AyahStudio Runtime Panel";

            var child = new GameObject("AyahStudio UI");
            child.SetActive(false);
            child.transform.SetParent(transform, false);
            _document = child.AddComponent<UIDocument>();
            _document.panelSettings = _panelSettings;
            child.SetActive(true);
        }

        private void OnRootGeometryChanged(GeometryChangedEvent evt)
        {
            Root.EnableInClassList("compact", evt.newRect.width < 600);
            ApplySafeArea();
        }

        private void ApplySafeArea()
        {
            if (Screen.width <= 0 || Screen.height <= 0) return;
            _safeArea = Screen.safeArea;
            _screenSize = new Vector2Int(Screen.width, Screen.height);
            float scaleX = Root.resolvedStyle.width / Screen.width;
            float scaleY = Root.resolvedStyle.height / Screen.height;

            float left = _safeArea.xMin * scaleX;
            float right = (Screen.width - _safeArea.xMax) * scaleX;
            float top = (Screen.height - _safeArea.yMax) * scaleY;
            float bottom = _safeArea.yMin * scaleY;

            // Floors only when the device reports nothing: phones with rounded corners or
            // visible navigation bars often report a zero inset while the physical bezel still
            // covers the outermost pixels. These are content nudges, not a frame - the root is
            // never padded, so the background reaches every edge of the screen.
            if (left <= 0f) left = MinSideInset;
            if (right <= 0f) right = MinSideInset;
            if (top <= 0f) top = MinTopInset;
            if (bottom <= 0f) bottom = MinBottomInset;

            _insets = new Vector4(left, top, right, bottom);
            PublishInsets();
        }

        private void PublishInsets()
        {
            _home?.ApplySafeInsets(_insets);
            _editor?.ApplySafeInsets(_insets);
        }

        private const float MinSideInset = 6f;
        private const float MinTopInset = 0f;
        private const float MinBottomInset = 6f;

        private void ClearView()
        {
            _editor?.FlushSave();
            _editor?.Dispose();
            _editor = null;
            _home = null;
            Root.Clear();
        }

        public void ShowHome()
        {
            ClearView();
            _home = new HomeView(this);
            Root.Add(_home.Root);
            _home.ApplySafeInsets(_insets);
        }

        /// <summary>
        /// Creates a project with a neutral square canvas. The canvas is re-derived from the
        /// first video imported into it, so the create form no longer asks for a ratio.
        /// </summary>
        public void CreateAndOpen(string name)
        {
            OpenEditor(Repository.CreateProject(name, AspectRatio.Square1x1));
        }

        public void OpenProject(string id)
        {
            try
            {
                OpenEditor(Repository.OpenProject(id));
            }
            catch (Exception error)
            {
                Debug.LogError($"[App] Failed to open project {id}: {error.Message}");
                UIKit.Notice(_home?.Root ?? Root, "Couldn't open project", "The project could not be read. Its saved files have not been changed.");
            }
        }

        public void OpenEditor(ProjectDocument document)
        {
            ClearView();
            _editor = new EditorView(this, document);
            _editor.ApplySafeInsets(_insets);
            Root.Add(_editor.Root);
        }

        public void DeleteProject(string id)
        {
            Repository.DeleteProject(id);
            ShowHome();
        }

        public void SaveProject(ProjectDocument document) => Repository.SaveProject(document);

        private void Update()
        {
            _editor?.Tick(Time.unscaledDeltaTime);
            if (Root != null && (_safeArea != Screen.safeArea || _screenSize.x != Screen.width || _screenSize.y != Screen.height))
                ApplySafeArea();
        }

        private void OnApplicationPause(bool paused)
        {
            if (Application.platform == RuntimePlatform.Android)
            {
                // Shade, app switch or screen lock on device: stop everything, remember the intent.
                if (paused) _editor?.OnAppPause();
                else _editor?.OnAppResume();
                return;
            }
            if (!paused) return;
            _editor?.CancelResize();
            _editor?.FlushSave();
        }

        private void OnApplicationFocus(bool focused)
        {
            if (Application.platform == RuntimePlatform.Android) return;
            // Desktop/Editor parity: losing the window pauses, regaining it re-seeks and resumes
            // only if it was playing (item 15).
            if (!focused)
            {
                _editor?.CancelResize();
                _editor?.OnAppPause();
            }
            else _editor?.OnAppResume();
        }

        private void OnApplicationQuit() => _editor?.FlushSave();

        private void OnDisable()
        {
            _editor?.CancelResize();
            _editor?.FlushSave();
            if (Root != null)
            {
                Root.UnregisterCallback<GeometryChangedEvent>(OnRootGeometryChanged);
                Root.Clear();
            }
            if (_document != null) _document.enabled = false;
        }

        private void OnDestroy()
        {
            _editor?.Dispose();
            if (_panelSettings != null) Destroy(_panelSettings);
            if (_ownedCamera != null) Destroy(_ownedCamera);
        }
    }
}
