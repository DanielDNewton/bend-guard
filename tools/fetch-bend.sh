#!/bin/bash
# Downloads Bend and Lean for Linux x64 into a folder and checks their hashes.
#
#   tools/fetch-bend.sh <folder>
#
# Prints the two folders that belong on the PATH, one on each line.
set -euo pipefail

mkdir -p "$1"
dir=$(realpath "$1")
source "$(dirname "$0")/../BEND_VERSION"

get() { # <address> <sha256> <folder>
  curl -fsSL --retry 3 -o "$dir/download" "$1"
  echo "$2  $dir/download" | sha256sum -c --quiet >&2
  mkdir -p "$dir/$3"
  tar --warning=no-unknown-keyword -xf "$dir/download" -C "$dir/$3" --strip-components=1
  rm "$dir/download"
}

get "https://github.com/bendlang/bend/releases/download/v$BEND/bend-$BEND-linux-x64.tar.gz" "$BEND_TAR" bend
get "https://github.com/leanprover/lean4/releases/download/v$LEAN/lean-$LEAN-linux.tar.zst" "$LEAN_TAR" lean
printf '%s\n' "$dir/bend/bin" "$dir/lean/bin"
