# Inside VENATOR

This guide covers the source build on the standalone branch. It distinguishes the inherited T3 Code runtime from changes made for VENATOR. The project is unofficial and independent of T3 Tools, Inc.

## From a message to a result

```mermaid
flowchart LR
  UI[Web or Electron] <-->|WebSocket| S[Node server]
  S --> O[Orchestration v2]
  O <--> DB[(Thread projections and events)]
  O --> A[Provider adapter]
  A <--> P[CLI or SDK]
  A --> M[MCP invocation context]
  M --> D[Desktop checkpoint]
  M --> B[Preview checkpoint]
  D --> W[Windows MCP]
  B --> C[Embedded browser or Chrome]
  D --> L[(Local policy and audit store)]
  B --> L
  O --> T[Child task]
  T --> O
```

1. Choose a project and provider instance in the composer. Verify the account shown next to the model. A subscription, a CLI login and an API key can have different limits and permissions.
2. The inherited [orchestrator](../apps/server/src/orchestration-v2/Orchestrator.ts) starts a run. The provider adapter streams messages and tool events through the server. Thread projections supply the timeline and updates to other connected clients.
3. Delegated work gets a child thread and a separate execution history. Open **Subagents** in the panel menu to inspect it. A shared checkout exposes the same files to parent and child. Coordinate writes or use an isolated checkout.
4. The [MCP caller context](../apps/server/src/mcp/McpInvocationContext.ts) carries the actual thread and its governing policy thread. VENATOR uses the nearest non-subagent ancestor for desktop level and screenshot consent. Approvals and audit records stay attached to the acting child. This rule covers desktop policy. Provider permissions remain separate.
5. A pending approval interrupts the action. Review the target and requested operation. A completed turn can still contain failed tool calls. Inspect **Activity**, the diff and actual output before accepting a change.

## What VENATOR adds

| Area      | Implementation and boundary                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace | [Layout presets](../apps/web/src/components/chat/PanelLayoutControls.tsx) combine the existing chat, file panel and terminal. Back to chat restores the chat layout. The [Activity panel](../apps/web/src/components/activity/ActivityPanel.tsx) derives pending approvals, tasks, tool results and changed files from thread state. A file listed as changed can include an existing working tree change.                      |
| Usage     | [Usage service](../apps/server/src/usage/UsageService.ts) scans allowed sources and caches summaries. VENATOR adds account attribution and [account rows](../apps/web/src/components/usage/UsageAccountRows.tsx). Shared or ambiguous sources may be estimated. The [strip](../apps/web/src/components/usage/UsageStrip.tsx) consumes pushed limits. Compact and Detailed change presentation, Used and Left change the metric. |
| History   | Import threads copies selected sessions into VENATOR. Keep the original session store intact. Organize threads in groups independently of Git branches. Drag onto a group heading to move a thread.                                                                                                                                                                                                                             |
| Tools     | VENATOR adds policy checkpoints, the Windows bridge and an installed Chrome profile alongside the inherited preview infrastructure.                                                                                                                                                                                                                                                                                             |

## Permissions and records

**Start conservatively.** New threads can default to Full access. Choose a supervised mode before the first prompt. This setting is distinct from Windows desktop access and Chrome control under **Settings → Devices**.

The [desktop classifier](../apps/server/src/vanator/policy/classify.ts) returns allow, ask or refuse. Read asks before actions. Write permits eligible actions on listed apps. Execute also permits eligible launches. Full relaxes the allowlist rule. Sensitive targets, consent and other mandatory restrictions are evaluated separately. The [checkpoint](../apps/server/src/vanator/policy/PolicyCheckpoint.ts) handles approval requests and timeouts. Global Stop interrupts work. Verify application state afterward because completed actions can persist.

[Windows integration](../apps/server/src/vanator/desktop/windowsMcpInstall.ts) uses Git and uv to provision a pinned Windows-MCP revision and managed Python 3.14. First setup needs network access. The bridge excludes its PowerShell, process, filesystem, registry and scrape tools. Provider shell permissions still require separate attention.

The [policy store](../apps/server/src/vanator/policy/VanatorStore.ts) uses vanator.sqlite under the state directory. Linked row hashes help detect breaks in recorded history. Someone controlling the host and database could replace the entire chain. Keep the database, logs and screenshots private. Activity is a live view of a turn, separate from the audit database.

[Browser policy](../apps/server/src/vanator/policy/PreviewCheckpoint.ts) applies to agent preview operations. [Installed Chrome](../apps/server/src/preview/InstalledChrome.ts) can attach to a configured loopback address, an explicitly available everyday Chrome profile or a managed profile. Chrome keeps that profile's website sessions. Use a dedicated profile for demonstrations. Disable access after use. See [Chrome setup](user/chrome.md).

## Accounts and data

Sign in through the selected provider's supported flow. Keep separate configuration directories for independent accounts where the adapter supports them. Confirm provider terms before adding accounts. Avoid sharing a profile between accounts or rotating identities around service limits. Never put keys in a repository, sample environment file or screenshot.

Usage history access can span an entire provider home. Inspect each source in the consent dialog. Limits reflect provider windows. Token counts come from recorded usage. API-equivalent prices may differ from a subscription invoice and may be unavailable for custom models. A blank chart can mean no authorized source, an empty time range or a missing transcript.

Server product events default to off. See [privacy](user/privacy.md) and [telemetry](user/telemetry.md) for independent controls. Optional provider calls, remote services, model metadata updates, speech models and browser requests can still use the network.

## Operating boundaries

Internal @t3tools packages, t3 executable compatibility, T3CODE settings and historical database fields allow existing adapters and clients to coexist. The local workspace does not require a hosted T3 account. Mobile, marketing, relay and store deployment sources remain inherited surfaces pending separate release review. The upstream trademark policy applies to inherited marks. Avoid shipping those assets as VENATOR.
