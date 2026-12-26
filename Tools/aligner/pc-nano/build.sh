#!/bin/sh
# Compiles the phone aligner's own Kotlin + PcNano.kt -> %LOCALAPPDATA%/AyahStudio/nano-test/pc-nano.jar. Rerun after ANY aligner change.
set -e
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -W); T="$HERE/../.."
E="C:/Program Files/Unity/Hub/Editor/6000.0.85f2/Editor/Data/PlaybackEngines/AndroidPlayer"
G=$(cygpath -m ~/.gradle); M="$G/caches/modules-2/files-2.1"; K=$(ls -d "$G"/wrapper/dists/gradle-9.3.1-all/*/gradle-9.3.1/lib)
OUT="$(cygpath -m "$LOCALAPPDATA")/AyahStudio/nano-test"; mkdir -p "$OUT/lib"
cp "$M"/com.microsoft.onnxruntime/onnxruntime/1.32.0/*/onnxruntime-1.32.0.jar "$M"/org.json/json/20240303/*/json-20240303.jar "$K/kotlin-stdlib-2.2.21.jar" "$OUT/lib/"
CP=$(ls "$K"/kotlin-*2.2.21.jar "$K"/kotlinx-coroutines-core-jvm-*.jar "$K"/annotations-*.jar | tr '\n' ';')
S="$T/v3-aligner-app/app/src/main/kotlin/com/ayahstudio/aligner"
set --; for f in AudioDecoder Cleaner Fft Hearing Level Matcher MfaAligner MfaRefine NanoModel Quran Skipped WordMatcher; do set -- "$@" "$S/$f.kt"; done
"$E/OpenJDK/bin/java.exe" -Xmx700m -cp "$CP" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -nowarn -no-stdlib -no-reflect -jvm-target 17 \
  -cp "$E/SDK/platforms/android-36/android.jar;$OUT/lib/onnxruntime-1.32.0.jar;$OUT/lib/json-20240303.jar;$OUT/lib/kotlin-stdlib-2.2.21.jar" \
  -d "$OUT/pc-nano.jar" "$@" "$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity/PassageFinder.kt" "$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity/SoundFinder.kt" "$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity/QuranWriter.kt" "$HERE/PcNano.kt"
rm -f "$OUT"/results/*.heard  # words heard by the older code
ls -la "$OUT/pc-nano.jar"
