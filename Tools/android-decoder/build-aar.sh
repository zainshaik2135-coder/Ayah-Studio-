#!/bin/sh
# Reproducibly builds Assets/AyahStudio/Plugins/Android/AyahDecoder.aar from
# src/ using the Android SDK and JDK shipped with the Unity 6 install.
# Run from anywhere: sh Tools/android-decoder/build-aar.sh
set -e

UNITY_ROOT="/c/Program Files/Unity/Hub/Editor/6000.0.85f2/Editor/Data/PlaybackEngines/AndroidPlayer"
ANDROID_JAR="$UNITY_ROOT/SDK/platforms/android-36/android.jar"
JAVAC="$UNITY_ROOT/OpenJDK/bin/javac.exe"
JAR="$UNITY_ROOT/OpenJDK/bin/jar.exe"

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT=$(CDPATH= cd -- "$HERE/../.." && pwd)
OUTPUT_DIR="$PROJECT/Assets/AyahStudio/Plugins/Android"
NATIVE_SO="$HERE/../android-native/libs/arm64-v8a/libAyahSurface.so"

[ -f "$ANDROID_JAR" ] || { echo "android.jar not found: $ANDROID_JAR" >&2; exit 1; }
[ -f "$NATIVE_SO" ] || { echo "libAyahSurface.so not found; run Tools/android-native/build-so.sh first" >&2; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# No Unity classes.jar on the classpath: the bridge never imports com.unity3d.*.
"$JAVAC" -Xlint:-options -source 8 -target 8 \
    -bootclasspath "$ANDROID_JAR" \
    -d "$WORK/classes" "$HERE"/src/com/ayahstudio/decoder/*.java
(cd "$WORK/classes" && "$JAR" cf ../classes.jar .)

mkdir -p "$OUTPUT_DIR"
cp "$HERE/AndroidManifest.xml" "$WORK/AndroidManifest.xml"
# AGP merges an AAR's native libs from its "jni/" folder (NOT "jniLibs/" — that name
# is only for project source sets; AGP leaves unknown AAR paths unmerged).
mkdir -p "$WORK/jni/arm64-v8a"
cp "$NATIVE_SO" "$WORK/jni/arm64-v8a/libAyahSurface.so"
# Our LGPL FFmpeg (Tools/ffmpeg/build-ffmpeg.sh) + its JNI bridge (Tools/android-media/build-so.sh). Optional:
# without them AyahMedia.available() is false and every caller uses MediaCodec.
MEDIA_SO="$HERE/../android-media/libs/arm64-v8a/libAyahMedia.so"
FF_LIB="$HERE/../ffmpeg/out/arm64-v8a/lib"
if [ -f "$MEDIA_SO" ] && [ -f "$FF_LIB/libavformat.so" ]; then
    cp "$MEDIA_SO" "$WORK/jni/arm64-v8a/"
    for lib in avutil swresample swscale avcodec avformat; do
        [ -f "$FF_LIB/lib$lib.so" ] && cp "$FF_LIB/lib$lib.so" "$WORK/jni/arm64-v8a/"
    done
    echo "with FFmpeg: $(ls "$WORK/jni/arm64-v8a" | tr '\n' ' ')"
else
    echo "WITHOUT FFmpeg (not built)"
fi
# No R.txt: AGP's AarToClassTransform NPEs on a zero-byte one and we reference no resources.
(cd "$WORK" && "$JAR" cfM "$OUTPUT_DIR/AyahDecoder.aar" \
    AndroidManifest.xml classes.jar jni)

echo "built: $OUTPUT_DIR/AyahDecoder.aar"
