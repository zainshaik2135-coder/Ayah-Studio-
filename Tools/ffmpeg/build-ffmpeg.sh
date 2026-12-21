#!/bin/sh
# Builds FFmpeg (LGPL only: no GPL parts, no x264, nothing non-free) for Android arm64 with the NDK that
# ships with Unity, from Git Bash on Windows. No WSL/MSYS2: the NDK has make and clang.
#   sh Tools/ffmpeg/build-ffmpeg.sh
# Output: Tools/ffmpeg/out/arm64-v8a/{lib,include} (shared libs, linked into libAyahMedia.so).
# Needs the junction %LOCALAPPDATA%\AyahStudio\ndk -> Unity's NDK (configure breaks on spaces in paths):
#   New-Item -ItemType Junction -Path "$env:LOCALAPPDATA\AyahStudio\ndk" -Target "<Unity>\...\AndroidPlayer\NDK"
set -e

VERSION=7.1.1
API=26
WORK="$(cygpath -u "$LOCALAPPDATA")/AyahStudio/ffmpeg"
NDK="$(cygpath -u "$LOCALAPPDATA")/AyahStudio/ndk"
# configure writes test programs to TMPDIR: a Windows-style TEMP breaks it.
export TMPDIR="$WORK/tmp"
mkdir -p "$TMPDIR"
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
OUT="$HERE/out/arm64-v8a"

NDK=$(cygpath -m "$NDK")
TC="$NDK/toolchains/llvm/prebuilt/windows-x86_64/bin"
MAKE="$NDK/prebuilt/windows-x86_64/bin/make.exe"
[ -x "$TC/clang.exe" ] || { echo "NDK junction missing: $NDK" >&2; exit 1; }

mkdir -p "$WORK"
cd "$WORK"
[ -f "ffmpeg-$VERSION.tar.xz" ] || curl -sSLo "ffmpeg-$VERSION.tar.xz" "https://ffmpeg.org/releases/ffmpeg-$VERSION.tar.xz"
[ -d "ffmpeg-$VERSION" ] || tar -xf "ffmpeg-$VERSION.tar.xz"
# In-source build: the NDK's make is a Windows program and cannot read Git Bash (/c/...) paths, so
# configure must see the source as "." .
cd "ffmpeg-$VERSION"

# Decoders/demuxers/parsers: all (open any file). Encoders: only AAC (FFmpeg's own, LGPL) and the phone's
# hardware H.264/HEVC through MediaCodec. Muxers: MP4 family + a few audio containers.
./configure \
    --prefix="$(cygpath -m "$WORK/out")" \
    --target-os=android --arch=aarch64 --cpu=armv8-a --enable-cross-compile \
    --cc="$TC/clang.exe" --cxx="$TC/clang++.exe" --ld="$TC/clang.exe" \
    --ar="$TC/llvm-ar.exe" --nm="$TC/llvm-nm.exe" --ranlib="$TC/llvm-ranlib.exe" --strip="$TC/llvm-strip.exe" \
    --host-cc="$TC/clang.exe" --host-cflags="--target=aarch64-linux-android$API" --host-ldflags="--target=aarch64-linux-android$API" \
    --sysroot="$NDK/toolchains/llvm/prebuilt/windows-x86_64/sysroot" \
    --extra-cflags="--target=aarch64-linux-android$API -O3 -fPIC" \
    --extra-ldflags="--target=aarch64-linux-android$API -Wl,-z,max-page-size=16384" \
    --disable-gpl --disable-nonfree --disable-version3 \
    --enable-shared --disable-static --enable-pic \
    --disable-programs --disable-doc --disable-debug --disable-network \
    --disable-avdevice --disable-postproc --disable-avfilter \
    --enable-jni --enable-mediacodec \
    --disable-encoders --enable-encoder=aac,pcm_s16le,h264_mediacodec,hevc_mediacodec \
    --disable-muxers --enable-muxer=mp4,mov,ipod,adts,wav,matroska \
    --disable-indevs --disable-outdevs --disable-protocols --enable-protocol=file,pipe,fd \
    --disable-bsfs --enable-bsf=aac_adtstoasc,h264_mp4toannexb,hevc_mp4toannexb,extract_extradata,null \
    --disable-symver \
    2>&1 | tail -20
grep -q 'CONFIG_GPL 0' config.h || { echo "NOT LGPL: refusing" >&2; exit 1; }
# Compile with make, but LINK each library ourselves with a response file: through Git Bash -> the NDK's
# Windows make -> clang.exe, the long link lines (libavcodec: ~860 objects) arrive broken.
"$MAKE" -j"$(nproc)" SHELL=sh -k >/dev/null 2>make-errors.log || true
LIBS="libavutil/libavutil.so.59 libswresample/libswresample.so.5 libswscale/libswscale.so.8 libavcodec/libavcodec.so.61 libavformat/libavformat.so.61"
for lib in $LIBS; do
    "$MAKE" -n -B SHELL=sh "$lib" 2>/dev/null | grep "clang.exe -shared" | grep -- "-o $lib" | head -1 > link.tmp
    python - "$lib" <<'PY'
import sys
lib = sys.argv[1]
cmd = open('link.tmp').read().strip().split(' ')
objs = [t for t in cmd if t.endswith('.o')]
i = cmd.index(objs[0])
rsp = lib.split('/')[0] + '.rsp'
open(rsp, 'w').write('\n'.join(objs))
cmd = [t for t in cmd[:i] if not t.endswith('.o')] + ['@' + rsp] + [t for t in cmd[i:] if not t.endswith('.o')]
open('link.tmp', 'w').write(' '.join(cmd) + '\n')
PY
    sh link.tmp
    [ -f "$lib" ] || { echo "link failed: $lib" >&2; exit 1; }
done
"$MAKE" install-headers SHELL=sh >/dev/null
rm -rf "$OUT" && mkdir -p "$OUT/lib"
cp -r "$WORK/out/include" "$OUT/"
for lib in $LIBS; do cp "$lib" "$OUT/lib/$(basename "$lib" | sed 's/\.so\..*/.so/')"; done
"$TC/llvm-strip.exe" --strip-unneeded "$OUT"/lib/*.so
echo "built: $OUT/lib"
ls -la "$OUT/lib"/*.so
