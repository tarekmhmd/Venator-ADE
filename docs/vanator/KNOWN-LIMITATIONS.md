# Known limitations

This list reflects the state of the repository at the time of writing. It is not a complete defect list.

## Approvals

- Persistent tool grants ("Always allow in this project") are stored in code paths but are not offered. They are gated off by `CLAUDE_PERSISTENT_TOOL_GRANTS_ENABLED = false` in `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts`.
- There is no user-facing screen to review or revoke grants yet.
- Prompts can still repeat for commands that no allow rule covers. This is not fully solved.

## Verification status

- Live Claude subagent behavior has been verified only by unit tests against a fake CLI, not against a live provider.
- Windows-MCP runtime validation is unverified. The control test baseline and the reproducible tests for `ControlBlocked` classification are still outstanding, according to [docs/vanator/MISSION-CHECKPOINT-2026-12-13.md](./MISSION-CHECKPOINT-2026-12-13.md).
- Electron multi-window runtime behavior has not been verified in this release.
- CI status: the checkpoint records passing Ubuntu CI for earlier commits. Later commits need their own CI run before they are certified.

## Platform

- Symlink-dependent tests run only on Linux. Windows fails them with `EPERM`.
- POSIX shell-based tests run only on Linux. Windows fails them with `/bin/sh ENOENT`.

## Legal and identity

- Legal pages are drafts pending owner review.
- The project is unofficial. It is not affiliated with the company behind T3 Code.
- Some upstream identifiers remain, including signing identities and some web association files. The checkpoint lists these as owner decisions.

## Hosted service and telemetry

- No hosted service is configured by default. Unset `VENATOR_HOSTED_APP_URL` (or the fallback `T3CODE_HOSTED_APP_URL`) means no contact with upstream.
- Telemetry is off by default (`enabledByDefault = false` in `apps/server/src/telemetry/AnalyticsService.ts`).
- `DO_NOT_TRACK` is an environment variable that disables telemetry when set. It is not an HTTP header.
