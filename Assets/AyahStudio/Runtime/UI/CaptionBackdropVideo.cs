using System;
using UnityEngine;
using UnityEngine.Video;

namespace AyahStudio.UI
{
    /// <summary>
    /// A muted, looping video shown behind captions of an AUDIO recitation. It follows play/pause
    /// and lands on the matching moment after a scrub; it never drives the clock. Separate from the
    /// timeline transport so the chosen recitation stays the only thing on the caption timeline.
    /// </summary>
    public sealed class CaptionBackdropVideo : IDisposable
    {
        private GameObject _host;
        private VideoPlayer _player;
        private string _path;
        private bool _ready;

        public RenderTexture Texture { get; private set; }

        public void Open(Transform parent, string path)
        {
            if (path == _path) return;
            Dispose();
            _path = path;
            if (string.IsNullOrEmpty(path)) return;
            _host = new GameObject("AyahStudio CaptionBackdropVideo");
            _host.transform.SetParent(parent, false);
            _player = _host.AddComponent<VideoPlayer>();
            _player.playOnAwake = false;
            _player.isLooping = true;
            _player.audioOutputMode = VideoAudioOutputMode.None;
            _player.renderMode = VideoRenderMode.RenderTexture;
            _player.source = VideoSource.Url;
            _player.url = path;
            _player.prepareCompleted += OnPrepared;
            _player.errorReceived += (_, message) => Debug.LogWarning("[AyahVideo] Backdrop video failed: " + message);
            _player.Prepare();
        }

        private void OnPrepared(VideoPlayer player)
        {
            int w = (int)Mathf.Max(2, player.width), h = (int)Mathf.Max(2, player.height);
            float scale = Mathf.Min(1f, 1280f / Mathf.Max(w, h));
            Texture = new RenderTexture(Mathf.Max(2, (int)(w * scale)), Mathf.Max(2, (int)(h * scale)), 0);
            Texture.Create();
            player.targetTexture = Texture;
            _ready = true;
            player.Pause();
        }

        /// <summary>Follow the caption clock: play while it plays, otherwise rest on the same moment.</summary>
        public void Drive(bool playing, double mediaSeconds)
        {
            if (!_ready || _player == null) return;
            if (playing)
            {
                if (!_player.isPlaying) _player.Play();
                return;
            }
            if (_player.isPlaying) _player.Pause();
            double length = _player.length;
            if (length <= 0.1) return;
            double target = mediaSeconds % length;
            if (Math.Abs(_player.time - target) > 0.25) _player.time = target;
        }

        public void Dispose()
        {
            _ready = false;
            _path = null;
            if (_player != null) _player.prepareCompleted -= OnPrepared;
            if (_host != null) UnityEngine.Object.Destroy(_host);
            _host = null;
            _player = null;
            if (Texture != null) UnityEngine.Object.Destroy(Texture);
            Texture = null;
        }
    }
}
