#!/bin/sh
# Reproducibly builds Assets/AyahStudio/Plugins/Android/AyahMediaPicker.aar from
# src/ using the Android SDK and JDK shipped with the Unity 6 install.
# Run from anywhere: sh Tools/android-picker/build-aar.sh
set -e

UNITY_ROOT="/c/Program Files/Unity/Hub/Editor/6000.0.85f2/Editor/Data/PlaybackEngines/AndroidPlayer"
ANDROID_JAR="$UNITY_ROOT/SDK/platforms/android-36/android.jar"
UNITY_CLASSES="$UNITY_ROOT/Variations/il2cpp/Development/Classes/classes.jar"
JAVAC="$UNITY_ROOT/OpenJDK/bin/javac.exe"
JAR="$UNITY_ROOT/OpenJDK/bin/jar.exe"

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT=$(CDPATH= cd -- "$HERE/../.." && pwd)
OUTPUT_DIR="$PROJECT/Assets/AyahStudio/Plugins/Android"

[ -f "$ANDROID_JAR" ] || { echo "android.jar not found: $ANDROID_JAR" >&2; exit 1; }
[ -f "$UNITY_CLASSES" ] || { echo "Unity classes.jar not found: $UNITY_CLASSES" >&2; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

"$JAVAC" -Xlint:-options -source 8 -target 8 \
    -bootclasspath "$ANDROID_JAR" -classpath "$UNITY_CLASSES" \
    -d "$WORK/classes" "$HERE/src/com/ayahstudio/picker/MediaPickerProxyActivity.java"
(cd "$WORK/classes" && "$JAR" cf ../classes.jar .)

mkdir -p "$OUTPUT_DIR"
cp "$HERE/AndroidManifest.xml" "$WORK/AndroidManifest.xml"
# No R.txt: AGP's AarToClassTransform NPEs on a zero-byte one and we reference no resources.
(cd "$WORK" && "$JAR" cfM "$OUTPUT_DIR/AyahMediaPicker.aar" \
    AndroidManifest.xml classes.jar)

echo "built: $OUTPUT_DIR/AyahMediaPicker.aar"
