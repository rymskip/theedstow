#!/usr/bin/env bash
set -euo pipefail

# libfuse links the MFMount framework that the macFUSE system install
# provides. Link against a stub of it, declaring the functions MFMount.h does
# under the install name the shipped framework carries.
case "$target_platform" in
  osx-64) arch=x86_64 ;;
  osx-arm64) arch=arm64 ;;
  *) echo "no MFMount stub for $target_platform" >&2; exit 1 ;;
esac

header="$SRC_DIR/mount/Mount/MFMount.h"
symbols=$(grep -E '^[A-Za-z]' "$header" | grep -v '^typedef' | grep -oE '\bMF[A-Za-z]+\(' | tr -d '(' | sort -u)
if [ -z "$symbols" ]; then
  echo "found no functions in $header" >&2
  exit 1
fi

framework="$SRC_DIR/frameworks/MFMount.framework"
mkdir -p "$framework/Headers"
cp "$header" "$framework/Headers/"
{
  echo "--- !tapi-tbd"
  echo "tbd-version: 4"
  echo "targets: [ $arch-macos ]"
  echo "install-name: '/Library/Filesystems/macfuse.fs/Contents/Frameworks/MFMount.framework/Versions/A/MFMount'"
  echo "current-version: 4"
  echo "exports:"
  echo "  - targets: [ $arch-macos ]"
  echo "    symbols: [ $(printf '_%s, ' $symbols | sed 's/, $//') ]"
  echo "..."
} > "$framework/MFMount.tbd"

cd "$SRC_DIR/library"
# AM_ICONV comes from gettext, which keeps its macros and config.rpath apart
# from aclocal's own directory.
cp "$BUILD_PREFIX/share/gettext/config.rpath" .
# configure.ac names m4/ as its macro directory, which git does not keep.
mkdir -p m4
ACLOCAL_PATH="$BUILD_PREFIX/share/gettext/m4" autoreconf -fi
./configure \
  --prefix="$PREFIX" \
  --disable-static \
  --disable-example \
  --with-libiconv-prefix="$PREFIX" \
  CPPFLAGS="${CPPFLAGS:-} -F$SRC_DIR/frameworks" \
  LDFLAGS="${LDFLAGS:-} -F$SRC_DIR/frameworks"
make -j"${CPU_COUNT}"
make install
rm -f "$PREFIX/lib/libfuse.la"
