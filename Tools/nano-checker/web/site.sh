#!/bin/sh
# The website's Nano: the phone app's Kotlin as JavaScript -> web/src/generated/nanoChain.js (in git: the website's build needs no Java).
#   sh Tools/nano-checker/web/site.sh      after linux/build.sh; rerun after ANY aligner change, then web/tests/nano.check.mjs
set -e
W=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd); B="${NANO_WEB:-$HOME/.cache/ayah-nano-web}"; R="$W/../../.."
sh "$W/build.sh" "$(mktemp -d)/checker.html"
cd "$B"; sed 's/<jsModuleType>NONE/<jsModuleType>ES2015/' pom.xml > pom-site.xml; rm -rf target/js; mvn -q -B -f pom-site.xml org.teavm:teavm-maven-plugin:0.14.1:compile
cp target/js/nano.js "$R/web/src/generated/nanoChain.js"
D="$R/AssetSources/models/cohere-transcribe-2.0-nano/web"; cp dec/decoder.onnx "$D/decoder-graph.bin"; cp dec/recipe.json "$D/decoder-recipe.json"
