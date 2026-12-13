# Troubleshooting

## Node or pnpm version does not match

Symptom: install or scripts fail, or report an unexpected Node version.

Fix: the required versions are Node 26.14.0 and pnpm 12.26.0, pinned in `package.json` (`engines` and `packageManager`). Let Vite+ provide Node by running `vp` commands from the repository root. Then run `vp i` again.

## `vp` is not on PATH

Symptom: `vp: command not found`.

Fix: install Vite+ as described in [docs/operations/00_development.md](../operations/00_development.md). Open a new terminal after installing so PATH updates apply. On Windows, the install command is `irm https://vite.plus/ps1 | iex` in PowerShell.

## Repository checkout fails on Windows paths

Symptom: errors while checking out `.repos/`.

Fix: clone with long paths enabled: `git clone -c core.longpaths=true <repository-url>`.

## Symlink `EPERM` errors in tests (Windows)

Symptom: `update.test.ts`, `install.test.ts`, or other suites fail with `EPERM` when creating symlinks.

Cause: creating symlinks on Windows needs elevated rights or Developer Mode. This repository does not enable Developer Mode and does not require it. The symlink-dependent suites run on Linux CI.

Fix: run these suites on Linux (CI or WSL). Do not change system-wide security or permission settings only to make these tests pass.

## POSIX-only test failures on Windows (`/bin/sh` ENOENT)

Symptom: `spawnSync /bin/sh ENOENT` in `tunnel.test.ts`, `DesktopCliShim.test.ts`, or `DesktopCliCommand.test.ts`.

Cause: these tests run POSIX shell commands. Windows has no `/bin/sh`.

Fix: run these suites on Linux (CI or WSL). The Windows failures are environmental. Ubuntu CI passes these suites.

## Where logs are

- The server writes a local NDJSON trace file, `server.trace.ndjson`, under `<home>/userdata/logs/`. `<home>` is set by `--home-dir` or `T3CODE_HOME`. Linked worktree dev runs use `<worktree>/.t3/userdata/logs/`, and plain-clone dev runs use `~/.t3/dev/logs/`.
- Event-loop stalls are appended to `event-loop-stalls.ndjson` beside the trace file.
- Pretty stdout logs are not stored locally, except for SSH-managed launches.
- To summarize traces: `t3 trace summary --since 30m --limit 40`. Set `T3CODE_TRACE_FILE` to point at a copied trace file.

See [docs/operations/04_observability.md](../operations/04_observability.md).

## Dev server ports

Read the actual ports from the `[dev-runner]` output. `T3CODE_PORT_OFFSET` and `T3CODE_DEV_INSTANCE` change them.

## Pairing page does not authenticate

Open the pairing URL printed by the dev runner. The bare origin does not authenticate a new browser.
