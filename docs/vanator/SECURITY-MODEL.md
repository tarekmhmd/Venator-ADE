# VENATOR security model

This document describes what VENATOR does to limit what its agents can do on a user's machine, what it records, and what it does not promise. It is written for users deciding whether to run VENATOR and for reviewers checking its boundaries.

For reporting a vulnerability, follow [.github/SECURITY.md](../../.github/SECURITY.md). The repository-level [SECURITY.md](../../SECURITY.md) defines the trust model inherited from T3 Code, including the principal table and what counts as a real finding. This document does not change either of them.

## Core assumptions

- **Local-first.** VENATOR runs as a server under the user's OS account and stores its state on that machine. Its data lives under the server's state directory (`~/.t3/userdata` by default, see [UPSTREAM_TOUCHPOINTS.md](./UPSTREAM_TOUCHPOINTS.md)).
- **Not a sandbox.** As [SECURITY.md](../../SECURITY.md) states for T3 Code environments, the server runs agents and terminals with the privileges of the OS user. Desktop policy and approvals reduce what an agent does, but they do not confine the account.
- **Providers receive what agents send.** Prompts and tool results are sent to the model provider the user configures (Claude or Codex). What that provider does with them is governed by that provider, not by VENATOR.

## Telemetry

- Product analytics is **off by default**. `apps/server/src/telemetry/AnalyticsService.ts` sets `enabledByDefault = false`, and telemetry is sent only when `T3CODE_TELEMETRY_ENABLED` is set to true.
- Telemetry also needs an ingest key and host configured, and a managed policy that does not deny telemetry.
- `DO_NOT_TRACK` is an environment variable. When it is set, `AnalyticsService.ts` sends nothing, even if `T3CODE_TELEMETRY_ENABLED` is true. It is not an HTTP header.
- Unset `VENATOR_HOSTED_APP_URL` (or `T3CODE_HOSTED_APP_URL`) means no hosted service is contacted. See [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md).

## Desktop action audit

Every desktop action is recorded in the `desktop_actions` table of `vanator.sqlite` (created in `apps/server/src/vanator/policy/migrations/001_Initial.ts`, written by `VanatorStore.appendAction` in `apps/server/src/vanator/policy/VanatorStore.ts`).

- Each row stores the time, thread, provider instance, tool, mode, risk class, a digest of the arguments, target process, decision, floor rule, approver, outcome, `prev_hash`, and `row_hash`. The raw arguments are not stored; the row holds `args_digest`, a SHA-256 over a key-sorted JSON form of the arguments.
- Rows form a hash chain. `row_hash` is a SHA-256 over the row's fields and `prev_hash`. The first row links to a fixed genesis value. `appendAction` reads the latest row's hash and writes the new row with that value as `prev_hash`.
- `VanatorStore.verifyChain` walks the table in order and returns the id of the first row whose `prev_hash` or `row_hash` does not verify, or nothing if the chain is intact.

What the chain does and does not give you:

- It makes silent in-place edits to earlier rows detectable when `verifyChain` runs.
- It does not prevent deletion or rewriting. Anyone who can write the SQLite file can recompute hashes from the changed row forward. The chain is not anchored to any external store, so it is tamper-evident, not tamper-proof.

## Desktop policy levels

Each thread has a desktop level. The default is `read` (`VanatorStore.getLevel`). The levels are `read`, `write`, `execute`, and `full` (`DesktopLevel` in `packages/contracts/src/desktopApprovalRequest.ts`). Classification is in `apps/server/src/vanator/policy/classify.ts`.

- **read**: observation calls (for example snapshot, screenshot, display inventory) are allowed. Action calls require approval.
- **write**: action calls are allowed only against allowlisted applications. Launch calls require approval.
- **execute**: action and launch calls are allowed only against allowlisted applications.
- **full**: action calls are allowed on any target. Floor rules still apply.

Floor rules are checks that prompt or deny regardless of level. Examples in `classify.ts` include screenshot consent, password fields, sensitive applications, the host application, and destructive shortcuts. Moving files outside the workspace to the Recycle Bin always asks, even at `full`.

### Screenshot consent

A screenshot, or a snapshot taken with vision enabled, requires consent for the thread (`screenshot_consent` floor rule). Consent is stored per scope; the only scope defined today is `screenshots` (`ConsentScope` in `VanatorStore.ts`).

### Sensitive applications and origins

- Sensitive applications are listed in the desktop policy and checked by the classifier.
- Sensitive origins (web hosts) are stored in `desktop_policy` (added by `002_SensitiveOrigins.ts`). A built-in list covers common mail, payment, and account hosts. `sensitiveOrigins.ts` describes this list as accident prevention, not a boundary.
- Users can edit both lists through `DesktopPolicyService`.

## Destructive operation checks

- **Claude adapter.** `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts` installs a `PreToolUse` hook. It passes shell commands (Bash and PowerShell tool inputs) to `classifyDeleteCommand` from `@t3tools/shared/deleteGuard`. A command the guard denies is blocked, and the denial tells the agent to use the `files_trash` MCP tool, which moves files to the Recycle Bin with approval, or to ask the user for deletes outside the workspace.
- **Codex adapter.** `apps/server/src/vanator/codexCli/codexDeleteGuardHook.ts` applies the same classifier as a Codex hook. If the guard fails, the hook reports `VENATOR delete guard failed`.
- Per [PERMISSIONS.md](./PERMISSIONS.md), destructive-operation checks prompt or deny, and a session allow rule does not bypass them.

## Approvals

- Under the `approval-required` runtime mode, each tool call that needs a decision produces a prompt. Claude offers Approve, Always allow this session, Always allow in this project, and Decline (`ClaudeAdapterV2.ts`). Codex approval requests are mapped to the same provider approval decision shape in `CodexAdapterV2.ts`.
- **Persistent approvals are not offered in this release.** The code path for "Always allow in this project" is gated by `CLAUDE_PERSISTENT_TOOL_GRANTS_ENABLED = false` in `ClaudeAdapterV2.ts`. While the gate is off, "always" choices fall back to session approval. Codex "always" choices are mapped to session scope.
- The `tool_grants` and `tool_grant_events` tables (`003_ToolGrants.ts`) exist in the schema, but no user-facing screen exists yet to review or revoke grants. See [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md).

## Windows-MCP pinning

The Windows desktop tools come from a fork of the upstream Windows-MCP project, pinned to a single commit in `apps/server/src/vanator/desktop/windowsMcpInstall.ts`:

- The pinned commit is `4419f336bee208196c200d221d600a90969f7bf8`. The installer installs it into `<t3-home>/tools/windows-mcp/<commit>` on first use.
- The checkout is verified against the pinned commit before it touches the working tree.
- Dependencies are installed with `uv sync --locked`. The installer clears ambient Git and uv settings that could point it at another repository or index.
- The installer excludes the `PowerShell`, `Process`, `FileSystem`, `Registry`, and `Scrape` tools. Shell, file, and registry actions stay with VENATOR's own tools and provider modes.
- The installer reads Windows-MCP's settings from VENATOR, not from `~/.windows-mcp/config.toml`, so that file cannot turn control off or change the server.

Changing the pinned commit changes which tools are excluded. The file notes that exclusions and telemetry are version-dependent, so a pin change needs review.

## What is not guaranteed

- **No sandbox.** An agent running at `full` or with an allow rule can do what the OS account can do, within the limits above.
- **No tamper-proof audit.** The hash chain detects in-place edits, not deletion or full rewrites.
- **Lists are not a boundary.** Sensitive application and origin lists reduce accidents. They do not stop a determined or misdirected agent.
- **Prompts can repeat.** Persistent approvals are off, and commands not covered by an allow rule prompt again.
- **Provider behavior is out of scope.** VENATOR does not control what a model provider does with content it receives.
- **Runtime behavior is partly unverified.** Windows-MCP runtime validation and Electron multi-window behavior are listed as unverified in [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md).
- **Legal pages are drafts** pending owner review (see [KNOWN-LIMITATIONS.md](./KNOWN-LIMITATIONS.md)).
- **Telemetry settings do not cover other network use.** Setting `DO_NOT_TRACK` stops analytics; it does not stop provider traffic or any other request the user's agents make.
