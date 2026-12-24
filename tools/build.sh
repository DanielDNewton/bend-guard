#!/bin/bash
# Proves the laws in bend/ and makes hooks/policy.mjs from it. Linux x64, with the
# Bend and Lean of BEND_VERSION on the PATH (tools/fetch-bend.sh downloads them).
#
#   tools/build.sh           prove, then write hooks/policy.mjs
#   tools/build.sh --check   prove, then compare with hooks/policy.mjs
set -euo pipefail

root=$(realpath "$(dirname "$0")/..")
policy=$root/hooks/policy.mjs
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
source "$root/BEND_VERSION"
say() { echo "build.sh: $*"; }
die() { say "$*" >&2; exit 1; }

# ---- the tools

same() { echo "$2  $1" | sha256sum -c --status 2>/dev/null; }
same "$(command -v bend)" "$BEND_BIN" || die "bend on the PATH is not Bend $BEND for Linux x64"
same "$(lean --print-prefix)/lib/lean/libleanshared.so" "$LEAN_LIB" || die "lean on the PATH is not Lean $LEAN for Linux x64"
curl -fsSL --retry 3 -o "$work/esbuild.tgz" "https://registry.npmjs.org/@esbuild/linux-x64/-/linux-x64-$ESBUILD.tgz"
same "$work/esbuild.tgz" "$ESBUILD_TAR" || die "the download is not esbuild $ESBUILD"
tar -xzf "$work/esbuild.tgz" -C "$work" package/bin/esbuild

# ---- the sources

mkdir "$work/bend" "$work/home"
cp -r "$root/bend/core" "$root/bend/laws" "$root/bend/base" "$work/bend"
cd "$work/bend"
find . -name '*.bend' -exec sed -i 's/\r$//' {} + # the same bytes whatever line ends the checkout has
hash=$(find . -name '*.bend' | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -d' ' -f1)

# What would get around a proof: unsafe code, holes, code in another language, and
# imports from the network or from outside these folders. Looked for before Bend
# starts, because Bend fetches imports while it checks.
find . -name '*.bend' -print0 | xargs -0 perl -MCwd=realpath -MFile::Basename -ne '
  BEGIN { $top = realpath(".") }
  sub bad { print "$ARGV:$.: $_[0]\n"; $bad = 1 }
  my $raw = $_;
  s/\x27(?:\\.|[^\x27\\])\x27|"(?:\\.|[^"\\])*"|#.*$/ /g;
  bad("\@unsafe") if /\@unsafe/;
  bad("a hole, or a def without a termination check") if /\?/;
  bad("code in another language") if /.\bimport\b/;
  if ($raw =~ /^import\b/ and $raw !~ /^import Base\s*(#.*)?$/) {
    my ($file) = $raw =~ m{^import (\.\.?/[\w/.-]+\.bend) as \w+\s*(?:#.*)?$};
    my $real = $file && realpath(dirname($ARGV) . "/$file");
    bad("an import of something else than a file in bend/") unless $real && -f $real && index($real, "$top/") == 0;
  }
  close ARGV if eof;
  END { $? = 1 if $bad }
' || die "the sources hold what is not allowed"

# Each law has a proof under its own name; the prefix ties it to the LAWS.bend beside it.
for laws in laws/*/LAWS.bend; do
  proof=$(dirname "$laws")/PROOF.bend
  grep -qx 'import ./LAWS.bend as Laws' "$proof" || die "$proof does not import its LAWS.bend as Laws"
  for law in $(sed -n 's/^law \([[:alnum:]_.]*\).*/\1/p' "$laws"); do
    grep -q "^def Laws\.${law//./\\.}[[:space:]]*(" "$proof" || die "$proof has no proof of $law"
  done
done

# ---- the proofs

# Lean builds the second checker here, from the source that comes with Bend: with
# another HOME and without BENDTT, Bend cannot find one that was built before.
export HOME=$work/home BEND_NO_TELEMETRY=1
unset BENDTT

# Only this text counts: no warning beside it, and nothing left to do.
prove() { # <file> <--check-only: Bend's checker, --verdict: the kernel in Lean>
  local start=$SECONDS out
  out=$(cd "$(dirname "$1")" && bend "$(basename "$1")" "$2" 2>&1) || true
  if [ "${out%$'\n'Use --verdict for mathematical validity.}" = 'ALL PROOFS CHECK' ]; then
    echo "ok $1 $2 ($((SECONDS - start)) s)"
  else
    printf 'FAILED %s %s\n%s\n' "$1" "$2" "$(head -n 20 <<<"$out")"
    return 1
  fi
}
export -f prove

echo 'import Base' > ../kernel.bend
prove ../kernel.bend --verdict
for file in laws/*/PROOF.bend base/Policy.bend; do
  printf '%s\n' "$file --check-only" "$file --verdict"
done | xargs -P "$(nproc)" -L 1 bash -c 'prove "$@"' - || die "not proven"

# ---- the module

out=$(cd base && bend Policy.bend -o "$work/compiled.mjs" 2>&1) || true
[ -s "$work/compiled.mjs" ] || die "not compiled: $out"
{
  echo "// The checker of bend-guard, made from the .bend files in bend/ (sha256 $hash) with Bend $BEND and esbuild $ESBUILD. To make it again: tools/build.sh"
  "$work/package/bin/esbuild" --minify --format=esm --charset=utf8 < "$work/compiled.mjs"
} > "$work/policy.mjs"
size=$(stat -c %s "$work/policy.mjs")
[ "$size" -lt 1048576 ] || die "policy.mjs has $size bytes; Claude Code loads a module of less than 1 MiB"

if [ "${1:-}" = --check ]; then
  cmp "$work/policy.mjs" "$policy" || die "hooks/policy.mjs is not what bend/ gives; run tools/build.sh"
  say "hooks/policy.mjs is what bend/ gives ($size bytes)"
else
  cp "$work/policy.mjs" "$policy"
  say "wrote hooks/policy.mjs ($size bytes)"
fi
