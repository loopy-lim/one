#!/bin/sh
set -eu

REPO_ROOT="$(cd "$(dirname "$0")/../../../.." && pwd)"
MANIFEST="$REPO_ROOT/crates/one-core/Cargo.toml"
OUT_DIR="${BUILT_PRODUCTS_DIR:-$REPO_ROOT/apps/mobile/ios/build}"
mkdir -p "$OUT_DIR"

PLATFORM="${PLATFORM_NAME:-iphonesimulator}"
ARCH_LIST="${ARCHS:-$(uname -m)}"

TARGETS=""
if [ "$PLATFORM" = "iphoneos" ]; then
  TARGETS="aarch64-apple-ios"
else
  for arch in $ARCH_LIST; do
    case "$arch" in
      arm64) TARGETS="$TARGETS aarch64-apple-ios-sim" ;;
      x86_64) TARGETS="$TARGETS x86_64-apple-ios" ;;
    esac
  done
  if [ -z "$TARGETS" ]; then
    TARGETS="aarch64-apple-ios-sim"
  fi
fi

LIBS=""
COUNT=0
for target in $TARGETS; do
  cargo build --manifest-path "$MANIFEST" --release --lib --target "$target"
  LIBS="$LIBS $REPO_ROOT/target/$target/release/libone_core.a"
  COUNT=$((COUNT + 1))
done

if [ "$COUNT" -gt 1 ]; then
  lipo -create $LIBS -output "$OUT_DIR/libone_core.a"
else
  cp $LIBS "$OUT_DIR/libone_core.a"
fi
