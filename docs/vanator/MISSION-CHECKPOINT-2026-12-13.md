# VENATOR mission checkpoint, 2026-12-13

This checkpoint records verified state and the exact remaining work, so a later session can resume without re-deriving it. It is not a completion report. The final delivery report is still outstanding.

## Repository state

- Branch: `venator/standalone`
- HEAD and remote tip: `38b9c4952f1604f54e2d643fbc16d787b9e614b6` (local and remote match, working tree clean)
- Commits since the `ef66eab8` base: 209
- Git policy in force: one file per commit, one push per commit, remote verified after each push. Commit messages are file-specific going forward. Earlier generic messages were not amended.

## CI evidence

| Run           | Head       | Result  | Scope                                                                                                                                          |
| ------------- | ---------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `49057104934` | `5a09e5d3` | success | Ubuntu verification. The symlink launcher tests (`update.test.ts`, 23 tests) pass, and `DesktopCliCommand` and `DesktopCliShim` pass on Linux. |
| `49053210392` | `3194ae4e` | success | Ubuntu, desktop CLI shim and launcher tests added as a CI step.                                                                                |

Later commits (through `38b9c495`) have not been run on CI. Every new head needs its own run before it is certified.

## Local gate

`vp run check:changed ef66eab8` on `5a09e5d3`:

- Passed: unused patches, format, lint, knip, graphql, i18n, typecheck (54 packages), react compiler.
- Failed: test suite, only on Windows-environmental failures. `update.test.ts` (9) and `install.test.ts` (2) fail on symlink `EPERM`. `tunnel.test.ts` (12) fails on `spawnSync /bin/sh ENOENT`. `DesktopCliShim.test.ts` (3) and `DesktopCliCommand.test.ts` (2) fail on the same POSIX cause. Ubuntu CI passes these suites.

## Completed and verified this session

- Hosted service has no default. `VENATOR_HOSTED_APP_URL` is read first, with `T3CODE_HOSTED_APP_URL` as a fallback. Unset means no contact with upstream. Verified by shared tests (36 passing), McpOAuth tests (12 passing), and the server and web typecheck.
- Installer and CLI hints point to the VENATOR repository, not `t3.codes`: SSH tunnel, CLI install, service preflight, web install commands, install and CLI user docs, generated project README. Preflight test passes (4 of 4).
- Thread and prompt links use the local form when no hosted service is configured. Existing hosted links are still recognized when read.
- Web catalogs regenerated for the new setting message (11 commits). `vp run i18n:check` passes.
- Mobile native universal-link claims removed: the `clerk.t3.codes` associated domains and the `app.t3.codes` Android intent filter. Claims now come only from a configured hosted service. Mobile config tests pass (4 of 4).
- Subagent and delegate launches no longer set `approval-required` by default. Permission rules for routine in-workspace work are committed in `.claude/settings.json`.
- Security-audit corrections: telemetry is off by default (`AnalyticsService.ts:151`). `DO_NOT_TRACK` is an environment variable, not an HTTP DNT header.

## Remaining work, in priority order

1. Mobile follow-up: the web `.well-known` association files (`apps/web/public/.well-known/`) and `apps/web/vercel.ts` still serve upstream app identifiers for the upstream hosted site. Decide with the owner whether to remove them. Do not change native bundle identifiers.
2. Approval system (directive section 12): verify persistence across restart and revocation by execution, including child agents. The fix is config-level so far. A runtime test is still missing.
3. Subagent reliability (section 13): run the Windows-MCP control test baseline in `forks/vanator-windows-mcp` (`uv run --extra dev pytest tests/test_control*.py`). Then write reproducible tests for `ControlBlocked` classification and post-action verification. The root cause is still unconfirmed.
4. Rebranding of the remaining references to T3 Code. Classify each one first (see the independence audit in `docs/operations/repository-independence-audit.md`).
5. Logo, icons, README branding, and screenshots. Screenshots must come from an isolated environment, with no personal data.
6. README and documentation: user, developer, architecture (extend `ARCHITECTURE.md`), security (keep the original `SECURITY.md` model).
7. Installer validation against built artifacts, and a fresh-clone validation on Windows and Linux.
8. Final CI on the final delivery commit, then the final delivery report, committed under the one-file policy.

## Owner-only items

- GitHub fork detachment (repository Settings, Danger Zone, "Leave fork network"). Not blocking.
- Public release publication, which needs separate authorization.
- Apple Team ID `ARK85ZXQ4Z` and `com.t3tools.*` bundle identifiers in `apps/mobile/app.config.ts`. These are signing identities tied to upstream. Changing them needs owner direction.

## Next actions

1. Run `vp run check:changed ef66eab8` against HEAD `38b9c495` and record the result here.
2. Dispatch the `VENATOR source verification` workflow on the branch and record the run identifier for the final commit.
3. Continue with item 2 of the remaining work list.
