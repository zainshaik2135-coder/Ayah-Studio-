#!/bin/sh
# Linux counterpart of Tools/aligner/pc-nano/build.sh: the SAME Kotlin files, unchanged, for desktop Java. Rerun after ANY aligner change.
#   sh Tools/nano-checker/linux/build.sh      -> ${NANO_HOME:-~/.cache/ayah-nano}/pc-nano.jar, lib/, assets/
# Needs java 17+, curl, unzip, python3. The Android classes AudioDecoder.kt and Quran.kt mention are empty stubs (stubs/), never run.
set -e
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd); T="$HERE/../.."
OUT="${NANO_HOME:-$HOME/.cache/ayah-nano}"; mkdir -p "$OUT/lib" "$OUT/assets"
get() { [ -s "$2" ] || { curl -fsSL --retry 3 -o "$2.part" "$1"; mv "$2.part" "$2"; }; }
MVN=https://repo1.maven.org/maven2
get $MVN/com/microsoft/onnxruntime/onnxruntime/1.32.0/onnxruntime-1.32.0.jar "$OUT/lib/onnxruntime-1.32.0.jar"
get $MVN/org/json/json/20240303/json-20240303.jar "$OUT/lib/json-20240303.jar"
get $MVN/org/jetbrains/kotlin/kotlin-stdlib/2.2.21/kotlin-stdlib-2.2.21.jar "$OUT/lib/kotlin-stdlib-2.2.21.jar"
if [ ! -d "$OUT/kotlinc" ]; then
  get https://github.com/JetBrains/kotlin/releases/download/v2.2.21/kotlin-compiler-2.2.21.zip "$OUT/kotlinc.zip"
  unzip -q "$OUT/kotlinc.zip" -d "$OUT"; rm "$OUT/kotlinc.zip"
fi
S="$T/v3-aligner-app/app/src/main/kotlin/com/ayahstudio/aligner"
set --; for f in AudioDecoder Cleaner Fft Hearing Level Matcher MfaAligner MfaRefine NanoModel Quran Skipped WordMatcher; do set -- "$@" "$S/$f.kt"; done
java -Xmx1500m -cp "$OUT/kotlinc/lib/kotlin-compiler.jar" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -nowarn -no-stdlib -no-reflect -jvm-target 17 \
  -cp "$OUT/lib/onnxruntime-1.32.0.jar:$OUT/lib/json-20240303.jar:$OUT/lib/kotlin-stdlib-2.2.21.jar" -d "$OUT/pc-nano.jar" \
  "$@" "$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity/PassageFinder.kt" "$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity/SoundFinder.kt" "$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity/QuranWriter.kt" "$T/aligner/pc-nano/PcNano.kt" "$HERE/Batch.kt" "$HERE/TryFinder.kt" "$HERE/Fast.kt" "$HERE/Spots.kt" "$HERE/Sound.kt" "$HERE/TryAgain.kt" "$HERE/Gone.kt" "$HERE/stubs/Android.kt" "$HERE/stubs/Media.kt" "$HERE/stubs/Net.kt"
python3 "$HERE/make_assets.py" "$OUT/assets"
ls -la "$OUT/pc-nano.jar"
