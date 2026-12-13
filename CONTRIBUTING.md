# Contributing to VENATOR

Use the [VENATOR repository](https://github.com/tarekmhmd/Venator-ADE). Check the base repository before you submit a pull request. GitHub may preselect the parent project while the fork link exists.

## Work locally

Follow the [source setup](README.md#run-from-source). Use an isolated data directory and a disposable project for UI work. Never run a test server against a live profile. For an unfamiliar change, start with a failing example or a short reproduction.

- Web surfaces live in apps/web. Check keyboard navigation, narrow layouts and the Electron shell. Keep user-facing text in the translation system. Run the local GT generator in each affected app and update all languages.
- Put cross-client contracts in packages/contracts. Preserve wire compatibility and test reconnection and older clients.
- Exercise provider calls with test doubles first. For usage changes, cover denied sources, shared homes, missing prices and multiple accounts. For agent actions, test rejection, cancellation and approval as well as success.
- Preserve third-party notices. Keep sample data fictional and inspect screenshots for email, paths, hostnames and account details. Never send live state, pairing URLs or provider secrets with a report.

## Check the change

Use the actual base commit in the last command. Run the impacted package tests from their workspace directories for a faster iteration cycle.

```sh
pnpm exec vp run icons:check:venator
pnpm exec vp run i18n:check
pnpm exec vp run typecheck
pnpm exec vp run build:desktop
pnpm exec vp run check:changed <base-commit>
```

Review every diff. For this branch, stage one path, inspect the cached diff and verify exactly one staged file. Commit and push that file alone. Compare the branch SHA from git ls-remote with HEAD before touching the next file. Stop on a failure. Do not squash or force-push.

Describe the behavior, affected platforms, checks actually run and any unresolved failures. Keep sensitive reports private using the [reporting guide](.github/SECURITY.md).
