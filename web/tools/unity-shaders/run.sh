#!/bin/sh
# Rebuilds src/generated/shaders.json from the app's shaders (needed only after a .shader change). Needs Unity 6000.0.85f2.
# Works in a throwaway project: the app's own project is not opened.  sh web/tools/unity-shaders/run.sh
set -e
root="$(cd "$(dirname "$0")/../../.." && pwd)"; tmp="$(mktemp -d)"; p="$tmp/project"
mkdir -p "$p/Assets/Editor" "$p/Packages" "$p/ProjectSettings"
cp "$root/ProjectSettings/ProjectVersion.txt" "$p/ProjectSettings/"; echo '{"dependencies":{}}' > "$p/Packages/manifest.json"
for f in AyahVideoFx.shader AyahNodeFx.shader AyahTextGlow.shader AyahFx.cginc; do cp "$root/Assets/AyahStudio/Runtime/Media/Resources/$f" "$p/Assets/"; done
cp "$root/web/tools/unity-shaders/ExportGlsl.cs" "$p/Assets/Editor/"
GLSL_OUT="$(cygpath -w "$tmp/glsl")" "/c/Program Files/Unity/Hub/Editor/6000.0.85f2/Editor/Unity.exe" -batchmode -nographics -projectPath "$(cygpath -w "$p")" -executeMethod ExportGlsl.Run -logFile "$(cygpath -w "$tmp/log.txt")"
node "$root/web/tools/gen-from-unity.mjs" "$tmp/glsl"
