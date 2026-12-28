# Pi Roam plugins

Each folder in `plugins/` is one Pi Roam plugin with its own version, changelog and release tags. People install a plugin by its folder, not the whole repository. Read a plugin's `README.md` before changing it, and its `docs/` if it has them. For Roam's own rules, read the docs `pi:writing-plugins` and `pi:plugins`.

## Commands

Nix provides Node, npm, the npm packages and every command. Don't run `npm install` or add npm scripts.

```sh
nix run .#check -- skiff   # types, lint and Roam's plugin rules
nix run .#test -- skiff    # server tests, then page tests
nix run .#fmt -- skiff     # format
nix flake check -L         # everything, in a clean copy
nix run .#lock             # update the root and plugin locks after editing package.json
```

Leave out `-- skiff` to cover every plugin. `nix develop` opens a shell with the tools.

- While you work, run `check` and `test` for the plugin you changed. Run `nix flake check -L` before a release.
- The flake sees only files git tracks. `git add` new files, including lockfiles, before running checks.
- `check` warns that `devDependencies` has no `@earendil-works/pi-roam`. That is expected: the root `package.json` has it.
- The commands copy the npm packages into `node_modules`. Don't replace the copy with a link to `/nix/store`: Roam's plugin builds become so slow that tests time out.

## The running Pi

The owner's Pi may load plugins straight from this checkout. An edit goes live at the next Apply, and so does every other pending edit. Install, remove or apply plugins in the running Pi only when asked. To try a plugin safely, use a throwaway Pi:

```sh
pi-roam --dir /tmp/try-pi --port 0
pi-roam plugin install "$PWD/plugins/skiff" --yes --dir /tmp/try-pi
pi-roam stop --dir /tmp/try-pi
```

Sessions in one checkout share its files and branch. Use a git worktree to work on two plugins at once.

## Add a plugin

1. From the repository root, write Roam's starter. The `--dir` of a Pi that doesn't exist keeps it out of the running one.
   ```sh
   pi-roam plugin new plugins/hello --name vicrdguez.hello --description "Says hello." --dir /tmp/no-pi
   ```
2. Remove what the root already provides:
   ```sh
   rm plugins/hello/biome.json plugins/hello/.gitignore
   ```
   In `plugins/hello/package.json`, delete `scripts` and `devDependencies`, set `name` to `@vicrdguez/roam-hello`, and add `"private": true` and `"license": "MIT"`. Copy the root `LICENSE` into `plugins/hello/`: people install the folder alone. Material under another license, such as a font, keeps its own license file beside it.
3. Replace the starter counter with the plugin, and the Develop section of its README with the commands above.
4. `git add plugins/hello`, then run `fmt`, `check` and `test` for it. The flake finds the plugin by its folder.

Choose the `name` in `plugin.json` carefully. Roam stores settings and data under it, so renaming a released plugin loses them. Changing stored data after a release needs a migration: read `pi:data`.

## Release one plugin

Each plugin is released alone. The others keep their versions, and the repository has none.

1. Choose the version. See what changed with `git diff skiff-v0.3.0 -- plugins/skiff`, using the plugin's latest tag.
2. Set it in both `plugins/skiff/plugin.json` and `plugins/skiff/package.json`. `check` fails if they differ.
3. In `plugins/skiff/CHANGELOG.md`, put the changes under a `## [0.4.0]` heading. Roam reads that format to show what's new.
4. Commit, then run `nix flake check -L`. Don't tag if it fails.
5. Tag that commit as `<folder>-v<version>`: `git tag skiff-v0.4.0`.

Push commits and tags, or publish, only when asked. Never move a tag that was pushed.

After a version bump the running Pi can show "needs install". For a plugin without dependencies the new version already runs after Apply, and restarting Pi clears the label.

## Rules that aren't obvious

- **No npm `workspaces`.** npm would move a plugin's dependencies to the root, and Roam refuses to build a plugin installed by its folder when they are outside it.
- **No `.npmrc`.** Roam refuses a git source that has one.
- **Runtime dependencies** must be real files in the plugin's own `node_modules`. Pin them in the plugin's `package.json`, run `nix run .#lock` and commit its `package-lock.json`. The flake installs them without Roam (a peer dependency).
