# Isolated validation workflow

This page records how VENATOR runs and captures validation sessions without touching a
developer's live installation or personal data. It also records one isolation incident and
what changed because of it.

## Incident record (2026-12-13)

- An isolated server with `--base-dir` set still resolved the user's home directory and
  imported threads from the live data directory (the `T3CodeDatabaseReader` and
  `T3CodeThreadScanner` modules read `os.homedir()` paths). The isolated instance therefore
  showed existing live data.
- A preview-browser tool saved a screenshot into the live data directory's artifact folder.
  The screenshot showed partial account information. The file was not committed; a repository
  history check confirmed this. The file is discarded and must be removed by the owner.
- A process-level provider-configuration variable was inherited by the isolated server. The
  server then read the owner's provider sign-in status. Captures taken before this fix were
  discarded.

## Required isolation for every validation run

1. Use the dedicated root `C:/vkit/venator-validation/`. Never start a server against the live
   data directory or the live port.
2. Redirect the home directory for the server process: set `USERPROFILE`, `HOME`,
   `HOMEDRIVE` and `HOMEPATH` to a directory under the validation root. `os.homedir()` reads
   these on Windows.
3. Set `T3CODE_HOME` (or pass `--base-dir`) to a directory under the validation root.
4. Point provider configuration at empty validation directories: `CLAUDE_CONFIG_DIR` and
   `CODEX_HOME`. Do not rely on inherited values.
5. Set `T3CODE_TELEMETRY_ENABLED=false` for validation runs.
6. Capture screenshots with headless Playwright in a fresh browser context. Use an output
   directory under the validation root. Do not use the preview-browser tool, because it writes
   artifacts into the live data directory.
7. Pairing tokens are one-time. Restart the server to issue a new token for each capture
   session.
8. Inspect every image before committing it. Reject any image that shows account names, email
   addresses, provider sign-in status, machine names, or absolute personal paths.

## Verification checklist

- The server log lists only paths under the validation root.
- The provider settings page shows no sign-in account.
- The first thread list contains only threads created during the run.

## Limits

- This workflow isolates VENATOR's own data and provider configuration. Real authenticated
  provider sessions are not part of validation. See [README](../../README.md) for the current
  status of provider verification.
