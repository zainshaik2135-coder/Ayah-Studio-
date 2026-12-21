#!/bin/sh
# Builds Assets/AyahStudio/Plugins/Android/libs/arm64-v8a/libAyahSurface.so from src/
# with the NDK shipped inside the Unity 6 install plus the Android SDK cmake/ninja.
# Run from anywhere: sh Tools/android-native/build-so.sh
set -e

UNITY_ROOT="/c/Program Files/Unity/Hub/Editor/6000.0.85f2/Editor/Data/PlaybackEngines/AndroidPlayer"
NDK="$UNITY_ROOT/NDK"
CMAKE="/c/Users/cyber/AppData/Local/Android/Sdk/cmake/3.22.1/bin/cmake.exe"
NINJA="/c/Users/cyber/AppData/Local/Android/Sdk/cmake/3.22.1/bin/ninja.exe"

HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PROJECT=$(CDPATH= cd -- "$HERE/../.." && pwd)
# Canonical output; build-aar.sh embeds this into the AAR's jniLibs (Unity does not
# package loose .so files under Plugins/Android without importer settings).
OUTPUT_DIR="$HERE/libs/arm64-v8a"
BUILD_DIR="$HERE/build/arm64-v8a"

[ -d "$NDK" ] || { echo "NDK not found: $NDK" >&2; exit 1; }
[ -x "$CMAKE" ] || { echo "cmake not found: $CMAKE" >&2; exit 1; }
[ -x "$NINJA" ] || { echo "ninja not found: $NINJA" >&2; exit 1; }

"$CMAKE" -S "$HERE" -B "$BUILD_DIR" -G Ninja \
    -DCMAKE_MAKE_PROGRAM="$NINJA" \
    -DCMAKE_TOOLCHAIN_FILE="$NDK/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI=arm64-v8a \
    -DANDROID_PLATFORM=android-23 \
    -DCMAKE_BUILD_TYPE=Release
"$CMAKE" --build "$BUILD_DIR"

mkdir -p "$OUTPUT_DIR"
cp "$BUILD_DIR/libAyahSurface.so" "$OUTPUT_DIR/libAyahSurface.so"
echo "built: $OUTPUT_DIR/libAyahSurface.so"
