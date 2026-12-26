#!/bin/sh
# The checker as ONE HTML file that runs Nano in the browser, opened by a double click. Rerun after ANY aligner change.
#   sh Tools/nano-checker/web/build.sh <out.html>      after linux/build.sh (Kotlin compiler); needs java 17+, maven, npm, python3 + onnx
# nano.js = the phone app's own Kotlin compiled to JavaScript by TeaVM; java/ = the few stand-ins (ONNX Runtime -> onnxruntime-web).
set -e
PAGE="$(cd "$(dirname "${1:-.}")" && pwd)/$(basename "${1:-nano-checker.html}")"  # set -- below reuses $1
W=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd); T="$W/../.."; B="${NANO_WEB:-$HOME/.cache/ayah-nano-web}"; H="${NANO_HOME:-$HOME/.cache/ayah-nano}"; N="$T/../AssetSources/models/cohere-transcribe-2.0-nano/phone"
S="$T/v3-aligner-app/app/src/main/kotlin/com/ayahstudio/aligner"; U="$T/aligner-unity/lib/src/main/kotlin/com/ayahstudio/aligner/unity"; mkdir -p "$B/assets"; cp "$W/pom.xml" "$B/"; cd "$B"
[ -d node_modules/onnxruntime-web ] || { npm init -y >/dev/null; npm i --no-audit --no-fund onnxruntime-web@1.31.1 >/dev/null; }
[ -d lib ] || mvn -q -B dependency:copy-dependencies -DoutputDirectory=lib
[ -s dec/decoder.onnx ] || python3 "$W/decoder.py" "$N/decoder.onnx" dec
python3 "$T/nano-checker/linux/make_assets.py" "$B/assets"
rm -rf target; mkdir -p target/classes; L=$(ls lib/*.jar | tr '\n' ':'); C="$B/target/classes"
javac -nowarn --release 17 -cp "$L" -d "$C" "$W"/java/ai/onnxruntime/*.java "$W/java/org/teavm/classlib/java/text/TNormalizer.java"
set --; for f in AudioDecoder Cleaner Fft Hearing Level Matcher MfaAligner MfaRefine NanoModel Quran Skipped WordMatcher; do set -- "$@" "$S/$f.kt"; done
java -Xmx1500m -cp "$H/kotlinc/lib/kotlin-compiler.jar" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -nowarn -no-stdlib -no-reflect -jvm-target 17 -cp "$C:lib/json-20240303.jar:lib/kotlin-stdlib-2.2.21.jar" -d "$C" \
  "$@" "$U/PassageFinder.kt" "$U/SoundFinder.kt" "$U/QuranWriter.kt" "$T/aligner/pc-nano/PcNano.kt" "$T/nano-checker/linux/stubs/Android.kt" "$T/nano-checker/linux/stubs/Media.kt" "$T/nano-checker/linux/stubs/Net.kt"
javac -nowarn --release 17 -cp "$C:$L" -d "$C" "$W/java/web/Main.java"
mvn -q -B org.teavm:teavm-maven-plugin:0.14.1:compile; cp target/js/nano.js nano.js
python3 "$W/build.py" "$B" "$PAGE"
