# Installation (from source)

VENATOR is distributed from source. This repository does not publish a packaged download, store listing, or release for this guide. Build and run it from a checkout.

## Requirements

- Node.js 26.14.0. This is pinned in the `engines` field of `package.json`.
- pnpm 12.26.0. This is pinned in the `packageManager` field of `package.json`.
- Vite+ (`vp`), which supplies the pinned Node version and runs the workspace scripts.
- Git. On Windows, clone with long paths enabled so `.repos/` checks out cleanly.

## First checkout

Install Vite+ following the instructions in [docs/operations/00_development.md](../operations/00_development.md). Then, from the repository root:

```sh
git clone -c core.longpaths=true <repository-url>
cd <repository-directory>
vp i
vp run dev
```

`vp i` installs dependencies. `vp run dev` starts the server and web app through the dev runner.

On startup the dev runner prints the actual ports and a pairing URL. Open the pairing URL in the browser. The bare origin does not authenticate a new browser.

## Other run targets

These scripts are defined in `package.json`:

- `vp run dev:server` runs only the server.
- `vp run dev:web` runs only the web app.
- `vp run dev:desktop` runs the Electron desktop app.
- `vp run start` runs the built `t3` app package. It needs a prior `vp run build`.

## Checks

- `vp run check:changed` runs the fast checks used by CI on your branch.
- `vp run typecheck` runs typechecking across workspace packages.
- `vp run test` runs the test suites.

## Where state is stored

Development state defaults to `<worktree>/.t3/userdata` in linked worktrees and `~/.t3/dev` in plain clones. See [docs/operations/00_development.md](../operations/00_development.md) for details and overrides.

## Related pages

- [Troubleshooting](./TROUBLESHOOTING.md)
- [Permissions](./PERMISSIONS.md)
- [Known limitations](./KNOWN-LIMITATIONS.md)
