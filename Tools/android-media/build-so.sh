#!/bin/sh
# Builds libAyahMedia.so (our JNI bridge over the LGPL FFmpeg from Tools/ffmpeg/build-ffmpeg.sh).
#   sh Tools/android-media/build-so.sh   (then sh Tools/android-decoder/build-aar.sh packs it with FFmpeg's .so)
set -e
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
NDK=$(cygpath -m "$(cygpath -u "$LOCALAPPDATA")/AyahStudio/ndk")
TC="$NDK/toolchains/llvm/prebuilt/windows-x86_64/bin"
FF="$HERE/../ffmpeg/out/arm64-v8a"
[ -f "$FF/lib/libavformat.so" ] || { echo "FFmpeg not built: sh Tools/ffmpeg/build-ffmpeg.sh" >&2; exit 1; }
mkdir -p "$HERE/libs/arm64-v8a"
"$TC/clang.exe" --target=aarch64-linux-android26 --sysroot="$NDK/toolchains/llvm/prebuilt/windows-x86_64/sysroot" \
    -shared -fPIC -O2 -Wall -Wno-unused-parameter -I"$(cygpath -m "$FF/include")" \
    -o "$(cygpath -m "$HERE/libs/arm64-v8a/libAyahMedia.so")" "$(cygpath -m "$HERE/src/ayah_media.c")" \
    -L"$(cygpath -m "$FF/lib")" -lavformat -lavcodec -lswresample -lavutil -llog \
    -Wl,-z,max-page-size=16384 -Wl,--no-undefined
"$TC/llvm-strip.exe" --strip-unneeded "$(cygpath -m "$HERE/libs/arm64-v8a/libAyahMedia.so")"
echo "built: $HERE/libs/arm64-v8a/libAyahMedia.so"
