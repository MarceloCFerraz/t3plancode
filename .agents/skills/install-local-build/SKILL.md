---
name: install-local-build
description: Build a macOS desktop app from this checkout and replace the T3 Code app the developer is running with it, keeping threads and a rollback copy. Use after finishing a feature when the developer wants to run it day to day, or asks to "build and install", "update my T3", or "replace my running app".
---

# Build and install a local macOS build

The developer runs a fork build as their everyday T3 Code (`/Applications/T3 Code (Beta).app`). After a feature is done and verified, this rebuilds the app and swaps it in.

Installing restarts T3 Code, which ends the session you are running in. **Ask the developer before step 3**, and say so in the same message.

## 1. Build

From the checkout you want to ship (usually your feature worktree, with `vp i` already run):

```sh
. .agents/skills/install-local-build/scripts/build-env.sh
vp run dist:desktop:dmg:arm64
```

The DMG lands in `release/T3PlanCode-<version>-arm64.dmg`. It takes about two minutes and is unsigned.

`build-env.sh` fixes the traps that break this build on a machine with version-manager shims. Each one was hit for real:

- **Node.** The build wants the exact `engines.node` from `package.json`. Install it with `fnm install <version>` if it is missing.
- **pnpm.** electron-builder spawns `pnpm` itself. An asdf `pnpm` shim fails to report a version, and pnpm's own wrapper script has no shebang, so macOS refuses to spawn it (`spawn ENOEXEC`). The script links pnpm's native binary from the corepack cache instead.
- **Python.** node-gyp rebuilds `node-pty` and needs a real `python3`. An asdf shim with no version set fails with "Could not find any Python installation".
- **Rust.** The resource monitor needs rustc 1.95 or newer. Run `rustup update stable` if the build warns. The app still builds without it, just with no process telemetry.

## 2. Check before installing

- `vp run check:changed` passes, apart from i18n when you skipped catalog generation on purpose.
- You walked the feature in the dev app (`test-t3-app`).

## 3. Install, with the developer's go-ahead

```sh
.agents/skills/install-local-build/scripts/install-local-build.sh release/T3PlanCode-<version>-arm64.dmg
```

The script:

1. Takes a read-only, integrity-checked backup of `~/.t3/userdata/statev2.sqlite` into `~/t3-backups/`. Projects and threads live there, not in the app, so the swap does not touch them. The backup is insurance.
2. Copies the app out of the DMG into `~/t3-backups/staged-<stamp>/`.
3. Starts a detached swap, because the agent's own process dies with the app. The swap quits the app by bundle id and waits for it to exit, without force-killing it. It then moves every installed app with that bundle id to `~/t3-backups/<App> before-<stamp>.app`, so a renamed build never sits beside the old one, then installs the new app and relaunches it.

Tell the developer before running it that the app will restart, and give them the rollback line the script prints. The next session can confirm the result from `~/t3-backups/install-<stamp>.log`.

## Rules

- Never write to `~/.t3/userdata`. The backup reads it read-only, through SQLite's online backup.
- Never force-kill T3 Code. If it does not quit within 90 seconds, the swap changes nothing and logs why.
- Keep at least one previous app in `~/t3-backups/`. Delete old ones only when the developer asks.
- A turn that is already running keeps its old process. Settings and server changes apply from the next session.
