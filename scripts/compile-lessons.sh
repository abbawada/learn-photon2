#!/bin/zsh
# Compile every lesson's code for the Photon 2 (PLATFORM=p2) with the local Particle toolchain.
# usage: scripts/compile-lessons.sh [build-dir]
set -u
ROOT=${0:A:h:h}
OUT=${1:-$ROOT/.particle-build}
TC=$HOME/.particle/toolchains
DEVICE_OS=${DEVICE_OS:-6.4.1}
export PATH="$TC/gcc-arm/10.2.1/bin:$TC/buildtools/1.1.1:$PATH"
rm -rf "$OUT"
EXPORT_DIR="$OUT" npx --prefix "$ROOT" vitest run tests/export-lessons.test.ts --root "$ROOT" >/dev/null || { echo "export failed"; exit 1; }
fail=0
for app in "$OUT"/*(/); do
  name=${app:t}
  log="$app/build.log"
  # run make from inside the project: the Particle Makefile greps ./project.properties
  if (cd "$app" && make -s -f "$TC/buildscripts/1.17.2/Makefile" compile-user PLATFORM=p2 \
      DEVICE_OS_PATH="$TC/deviceOS/$DEVICE_OS" APPDIR="$app" PARTICLE_CLI_PATH="$HOME/bin/particle") >"$log" 2>&1; then
    bin=$(ls "$app"/target/p2/*.bin 2>/dev/null | head -1)
    warn=$(grep -c "warning:" "$log")
    echo "OK    $name  $(stat -f%z "$bin") bytes  ($warn warnings)"
  else
    echo "FAIL  $name  (see $log)"
    grep -E "error|Error" "$log" | head -5
    fail=1
  fi
done
exit $fail
