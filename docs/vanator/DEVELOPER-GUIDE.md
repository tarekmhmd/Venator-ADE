# VENATOR developer guide

How to run, check, and test VENATOR from a source checkout. For contribution rules, read [CONTRIBUTING.md](../../CONTRIBUTING.md). For setup details, read [Run from source](../../README.md#run-from-source) and [docs/operations/00_development.md](../operations/00_development.md).

## Tooling

- The workspace is a pnpm workspace (`packageManager` in the root `package.json`). Node is pinned by `engines` in the same file.
- Scripts are run with the `vp` task runner. In the root `package.json`, scripts are invoked as `vp run <script>`. CONTRIBUTING.md writes the same commands as `pnpm exec vp run <script>`; use either form.
- Use an isolated data directory for any run that starts a server. Never run a test server against a live profile. See [VALIDATION-ISOLATION.md](./VALIDATION-ISOLATION.md) and set `T3CODE_TELEMETRY_ENABLED=false` for validation runs.

## Run the app

- `vp run dev`: server and web together.
- `vp run dev:desktop`: Electron shell.
- `vp run dev:server` and `vp run dev:web`: one side only.
- `vp run dev --home-dir <path>` points the run at a separate home directory (flags go directly after the task name, see `docs/operations/00_development.md`).

## Check a change

Before you push, run the gate against the base commit:

```sh
vp run check:changed <base-commit>
```

`scripts/check-changed.ts` runs the fast checks CI uses for changed files: formatting and lint of changed files, knip, i18n catalogs, typecheck of affected packages and their dependents, the test files beside changed files, and cross-file checks. Without a ref, it compares against the closest merge base with a remote `main`. Uncommitted and untracked files count. Options include `--compact` and `--concurrency 1`.

`AGENTS.md` asks contributors not to run repo-wide checks (`vp check`, `vp run -r test`, `vp run -r typecheck`) unless asked, because CI owns the full suite.

Other checks named in CONTRIBUTING.md, when they apply to your change:

```sh
vp run icons:check:venator
vp run i18n:check
vp run typecheck
vp run build:desktop
```

## Typecheck

`vp run typecheck` runs `effect-tsgo tsrs --noEmit` in each package (`vp run tc` is the same command). Effect diagnostic severities, such as `nodeBuiltinImport`, are set in `tsconfig.effect.json`.

## Test

- Run tests for one file or a set of files by passing a file name fragment to Vitest through the `vp` runner, for example `vp test run <name-fragment>`. Vitest matches the fragment against test file paths.
- Add `-t "<name>"` to run only tests whose names match, for large files (from `AGENTS.md`).
- Per-package test scripts exist, for example `apps/server` runs `vp test run`. Run them from the package directory for a faster loop.
- Full suites are `vp run test` at the root, which CI runs. Do not run it locally unless asked.
- Scenario proofs use `vp run scenarios:prove`. See [docs/internals/15_testing.md](../internals/15_testing.md) for test rules.

## Lint and format

- `vp lint` runs the linter with the repository's configuration (`vp run lint` adds `--report-unused-disable-directives`).
- `vp fmt` formats and `vp fmt --check` checks formatting.
- Custom rules live in `oxlint-plugin-t3code/`, registered in `oxlint-plugin-t3code/index.ts`. Enablement is in `vite.config.ts`.

### Rules that matter for VENATOR

Each rule below is registered in `oxlint-plugin-t3code/index.ts`.

- **`t3code/no-em-dash-copy`**: no em dashes in strings and JSX text under `apps/*/src` and `packages/*/src`, excluding test files (`vite.config.ts`). Use a period, comma, colon, or parentheses. Comments are not checked. This applies to product copy and to any user-facing text you write.
- **`t3code/namespace-node-imports`**: Node built-ins are imported as namespaces with a fixed alias (for example `NodeFS`, `NodePath`).
- **`nodeBuiltinImport`** (an Effect diagnostic, set to `error` in `tsconfig.effect.json`): use Effect's `FileSystem`, `Path`, and related services instead of `node:fs` and other built-ins in `src`. A file that must use a built-in carries a `// @effect-diagnostics nodeBuiltinImport:off -- <reason>` comment (the repository's local adapters, such as `apps/desktop/src/app/DesktopAppActivation.ts`, use this form with a reason). Mobile's `tsconfig.json` turns this diagnostic off.
- **`t3code/no-global-process-runtime`**: do not read `process.platform` or `process.arch`. Use `HostProcess.Platform` or `HostProcess.Architecture` from `@t3tools/shared/HostProcess`, and provide the runtime reference explicitly in tests.
- **`t3code/no-test-timeout-or-unreasoned-skip`**: no per-test timeouts or retries, and no `skip`, `only`, or `todo` without a tracking reference. A skipped test needs a comment above it of the form `// quarantine: #1234 <why>`. A GitHub issue URL also satisfies the rule.
- **`t3code/no-real-time-wait-in-tests`**, **`t3code/no-polling-loop-in-tests`**, **`t3code/no-wall-clock-in-tests`**: tests drain async work with events, not sleeps, polling, or wall-clock time (see `docs/internals/15_testing.md`).
- **`t3code/no-low-value-comments`**: comments must add information. `regression:` and `quarantine:` markers in tests are the exception.

## Related

- [ARCHITECTURE-OVERVIEW.md](./ARCHITECTURE-OVERVIEW.md) for the code map.
- [SECURITY-MODEL.md](./SECURITY-MODEL.md) before changing desktop policy, approvals, or telemetry.
- [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md) for areas that are not verified in this release.
