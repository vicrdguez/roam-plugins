#!/bin/sh
# Test the designs in disposable plugin roots. Never run patch in the checkout.
set -eu
here=$(CDPATH='' cd "$(dirname "$0")" && pwd)
# The old commit has Skiff at the repository root, where the shared packages also are.
root=$(git -C "$here" rev-parse --show-toplevel)
[ -d "$root/node_modules/@earendil-works/pi-roam" ] || { echo 'Run this inside nix develop.' >&2; exit 1; }
work=$(mktemp -d "${TMPDIR:-/tmp}/skiff-design.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
cd "$root"
# Reproduce the pre-implementation control, not today's plugin. Keep the same locked dev SDK.
git archive 42b289f52b034b67e88703106e0e974ba7b9e782 -- '*.ts' '*.tsx' '*.json' docs '*.md' test/plugin.ts > "$work/base.tar"
tar -xf "$work/base.tar" -C "$work"
rm "$work/base.tar"
ln -s "$root/node_modules" "$work/node_modules"
cd "$work"
apply() { patch -s --batch --fuzz=0 -p1 < "$here/$1.patch"; }
unset BASELINE
case ${1:?select an experiment} in
  astra) apply astra; set -- test/peer.probe.ts ;;
  opus|challenge|combined)
    mkdir -p probe/control
    cp -R *.ts *.tsx *.json docs *.md probe/control/
    apply opus
    case $1 in
      opus) set -- --test-force-exit probe/delegation.test.ts probe/revision.test.ts ;;
      challenge) apply challenge; set -- --test-force-exit probe/counterexample.test.ts ;;
      combined) apply combined; set -- --test-force-exit probe/hybrid.test.ts test/full.test.ts ;;
    esac ;;
  control) apply scenarios; export BASELINE=1; set -- test/stalled.test.ts ;;
  fanout) apply scenarios; set -- test/digest.test.ts ;;
  escalation) apply scenarios; apply escalation; set -- test/stalled.test.ts ;;
  *) echo 'Unknown experiment' >&2; exit 1 ;;
esac
node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=30000 "$@"
