# Disposable Skiff design experiments

These are snapshots for [the design decision](../../docs/delegation.md), **not patches for the live plugin**. The runner extracts the original source from git commit `42b289f` (requires local history) to a fresh temporary folder, shares the development dependencies, overlays just the selected experiment, uses scripted models and removes the copy. No running Pi, credentials or real model calls are needed. Run from the project root inside `nix develop` after `npm ci --ignore-scripts`.

```sh
sh test/design/run.sh astra       # transcript projection, restart, queued steer, timing
sh test/design/run.sh opus        # peer-owned fact and shared reminder rule, vs control
sh test/design/run.sh challenge   # demonstrates a false clearance in the Opus candidate
sh test/design/run.sh combined    # typed peer-owned blocker, restart, stale key, explicit clearance
sh test/design/run.sh fanout      # async reports vs Code Mode index; retrieve evidence after restart
sh test/design/run.sh control     # missed revision on the current plugin
sh test/design/run.sh escalation  # separate Admin request and ordering experiment
```

A pass confirms the **observation**. In `challenge`, passing means an unrelated message incorrectly released an offer. In `control`, the lead failed to escalate. The experiments do not form one installable implementation. `combined` overlays the Opus experiment and uses its notification; `escalation` separately tests the Admin-only decision path. The latter has no finished page form and waits for delivery without a production timeout. The designs are not migrations for shipped data.

The experiments target the Skiff 0.1.0 source at the time of the decision. They are deliberately outside the normal test glob. If a source change makes an overlay fail, do not patch the checkout: move the desired assertion into the normal tests against the new implementation. The test harness used in part of Opus and `combined` can log a session-reporter error about a missing conversation when a server-side request opens a second worker. Check the real server test (`test/full.test.ts` inside the combined overlay) separately from the in-process harness: it exercises the whole path with an actual worker. These scripted trials test control flow, not model adherence or end-user experience.

If this is a fresh git repository and `flake.nix` is still untracked, use `nix develop "path:$PWD"` so Nix can see the flake without staging files.
