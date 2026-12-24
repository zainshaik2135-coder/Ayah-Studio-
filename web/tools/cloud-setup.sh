#!/bin/sh
# Once on a Linux computer in the cloud (from anywhere in the project): everything the website's tests need.
#   sh web/tools/cloud-setup.sh && cd web && node tests/browser.mjs layers
set -e
cd "$(dirname "$0")/../.."
sudo=$([ "$(id -u)" = 0 ] || echo sudo)
need() { command -v "$1" >/dev/null 2>&1; }
need ffmpeg && need git-lfs || { $sudo apt-get update -qq; $sudo apt-get install -y -qq ffmpeg git-lfs; }
if ! need google-chrome; then # the real one: Chromium cannot write H.264, which export needs
  curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
  $sudo apt-get install -y -qq /tmp/chrome.deb
fi
# only the two models the website uses, not the 700 MB of the phone apps
git lfs pull --include="AssetSources/models/hisnlabs-tajweed-v2/onnx/model-int8.onnx,AssetSources/models/modnet/model_quantized.onnx"
python3 -m venv "$HOME/.ayah-venv" 2>/dev/null || { $sudo apt-get install -y -qq python3-venv; python3 -m venv "$HOME/.ayah-venv"; }
"$HOME/.ayah-venv/bin/pip" install -q fonttools brotli numpy onnxruntime
"$HOME/.ayah-venv/bin/python" web/tools/assets.py
cd web && npm ci && npm run check && npm test
