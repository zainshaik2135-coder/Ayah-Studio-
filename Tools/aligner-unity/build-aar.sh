#!/bin/sh
# AI Captions library for Unity: copies the aligner app's Kotlin + Quran assets (one source of truth), builds
# Assets/AyahStudio/Plugins/Android/AyahAligner.aar. "sh Tools/aligner-unity/build-aar.sh test" also runs the JVM tests.
set -e
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
APP="$HERE/../v3-aligner-app/app/src/main"
OUT="$HERE/../../Assets/AyahStudio/Plugins/Android"
E="/c/Program Files/Unity/Hub/Editor/6000.0.85f2/Editor/Data/PlaybackEngines/AndroidPlayer"
SYNC="$HERE/lib/src/synced"
rm -rf "$SYNC"; mkdir -p "$SYNC/kotlin/com/ayahstudio/aligner" "$SYNC/assets"
for f in AudioDecoder Cleaner Fft Hearing Level Matcher MfaAligner MfaRefine NanoModel Quran Skipped TajweedModel WhisperMel WordMatcher; do
    cp "$APP/kotlin/com/ayahstudio/aligner/$f.kt" "$SYNC/kotlin/com/ayahstudio/aligner/"
done
cp "$APP/assets/quran-uthmani.json" "$APP/assets/v3_ref.bin" "$APP/assets/tokens.txt" "$APP/assets/quran-plain.txt" "$APP/assets/tajweed_v2.onnx" "$SYNC/assets/"
cd "$HERE"
HERE=$(pwd -W)
TASKS=":lib:assembleRelease"; [ "$1" = test ] && TASKS=":lib:testDebugUnitTest $TASKS"
"$E/OpenJDK/bin/java.exe" -cp "$E/Tools/gradle/lib/gradle-launcher-9.3.1.jar" org.gradle.launcher.GradleMain $TASKS
# Repacked without the empty R.txt: Unity's AGP fails on a zero-byte one (see android-decoder/build-aar.sh).
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
(cd "$W" && "$E/OpenJDK/bin/jar.exe" xf "$HERE/lib/build/outputs/aar/lib-release.aar" && rm -rf R.txt META-INF \
    && "$E/OpenJDK/bin/jar.exe" cfM aligner.aar AndroidManifest.xml classes.jar proguard.txt assets)
cp "$W/aligner.aar" "$OUT/AyahAligner.aar"
ls -la "$OUT/AyahAligner.aar"
