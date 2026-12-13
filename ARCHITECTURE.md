# VENATOR architecture

VENATOR is a pnpm-workspace monorepo. Execution stays in the environment that owns the workspace: the server runs provider processes, terminals, Git, checkpoints, and durable state, while web, desktop, and mobile clients are thin controls over authenticated RPC. See [Architecture](docs/internals/01_architecture.md) and [Inside VENATOR](docs/VENATOR.md) for the inherited runtime's invariants and VENATOR's additions.

## Layout

Workspace membership is declared in `pnpm-workspace.yaml` (`apps/*`, `packages/*`, `evals`, `infra/*`, `oxlint-plugin-t3code`, `scripts`).

```text
apps/
  server/      Node server and `t3` / `venator` CLI (Effect-TS)
  web/         Web client (React, Vite)
  desktop/     Electron desktop shell (productName: VENATOR)
  mobile/      Mobile client (Expo / React Native)
  mobile-nitro/, docs/, marketing/   Inherited apps
packages/
  contracts/             Typed wire boundary between clients and servers
  client-runtime/        Shared connection management and domain state
  provider-*/            Provider adapters (core, ACP, Codex, Muse, OpenCode, Pi, Kiro, Cursor, fx, testing)
  source-control-*/      Source-control integrations and definitions
  secret-provider-*/     Secret-provider core, definitions, and 1Password integration
  effect-*/              Effect-based ACP / Codex app-server bridges
  issue-tracker-*/       Issue-tracker integrations (Jira, Linear)
  shared/, ssh/, tailscale/, audio-cpp/
infra/, native/, evals/, scripts/   Relay infrastructure, native helpers, evaluations, tooling
```

## `apps/server` — Effect-TS server

- The server package is named `t3` in `apps/server/package.json` and publishes both the `t3` and `venator` binaries from `dist/bin.mjs`; legacy names remain for compatibility with inherited adapters and clients.
- It is built on Effect (`effect` from the workspace catalog) and owns provider processes, terminals, Git, checkpoints, durable thread state, and project files.
- Orchestration decides events without doing I/O; an effect worker runs side effects after commit (`apps/server/src/orchestration-v2/Orchestrator.ts`, `apps/server/src/orchestration-v2/EffectWorker.ts`). A command acknowledgement therefore means intent was committed, not that provider, checkpoint, or follow-up work finished.
- Provider adapters stream messages and tool events through the server; thread projections supply the timeline and updates to connected clients over WebSocket. Delegated work runs as a child thread with its own execution history.

## `apps/web` — React/Vite client

- The web app (`@t3tools/web`) is a React 19 application built with Vite (`vp build`; see `apps/web/package.json`) and served by the server or run in a browser against it.
- The same web UI is what the desktop renderer loads; the renderer follows the same client/server boundary and does not substitute its own filesystem or provider credentials for the environment's.
- VENATOR web additions include the chat/IDE layout presets (`apps/web/src/components/chat/PanelLayoutControls.tsx`), the Activity panel (`apps/web/src/components/activity/ActivityPanel.tsx`), the usage strip and account rows (`apps/web/src/components/usage/UsageStrip.tsx`, `apps/web/src/components/usage/UsageAccountRows.tsx`), thread groups and Import threads (`apps/web/src/components/sidebar/SidebarThreadGroup.tsx`, `apps/web/src/components/ImportThreadsDialog.tsx`), and the device settings for desktop and Chrome control (`apps/web/src/components/settings/DesktopControlSettings.tsx`, `apps/web/src/components/settings/ChromeControlSettings.tsx`).

## `apps/desktop` — Electron shell

- The desktop app (`@t3tools/desktop`, `productName: VENATOR`) is an Electron 44 shell (`apps/desktop/package.json`) that bundles and supervises a server and loads the web UI.
- Native modules stay off the Electron main-process startup path; capabilities that can crash or stall run in isolated child processes or workers.
- Desktop additions include independent windows (**File → New Window**, `apps/desktop/src/window/DesktopApplicationMenu.ts`); windows share the environment and do not isolate files or provider accounts.

## `apps/mobile` — Mobile client

- `apps/mobile` (`@t3tools/mobile`) is the Expo/React Native client (`expo start` scripts in `apps/mobile/package.json`); `apps/mobile-nitro` holds its native modules.
- As with the other clients, it connects to a server environment over the shared client runtime and does not own provider processes or project files. Mobile is an inherited surface pending separate release review for VENATOR (see [Inside VENATOR](docs/VENATOR.md)).

## Shared packages

- **`packages/contracts`** is the typed wire boundary between independently versioned clients and servers; subscriptions send only the state a client needs, and socket authentication does not by itself authorize every method.
- **`packages/client-runtime`** owns the connection management and domain state shared by web, desktop, and mobile, so reconnect and multi-environment behavior do not diverge across clients.
- **`packages/provider-*`** keeps provider-specific protocols and quirks behind adapters (for example `provider-core`, `provider-acp`, `provider-opencode`, `provider-pi`, `provider-kiro`, `provider-muse`, `provider-cursor`, `provider-fx`), so orchestration and clients read capabilities rather than provider names.
- **`packages/source-control-*`**, **`packages/secret-provider-*`**, and **`packages/issue-tracker-*`** follow the same pattern for Git forges, secret references (referenced rather than stored raw), and issue trackers.

## VENATOR additions on the server

| Area                                          | Where it lives                                                                                     |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Desktop policy classifier and checkpoints     | `apps/server/src/vanator/policy/classify.ts`, `apps/server/src/vanator/policy/PolicyCheckpoint.ts` |
| Local, hash-linked policy/audit store         | `apps/server/src/vanator/policy/VanatorStore.ts` (`vanator.sqlite` under the state directory)      |
| Windows-MCP bridge provisioning               | `apps/server/src/vanator/desktop/windowsMcpInstall.ts`                                             |
| Browser/preview policy checkpoint             | `apps/server/src/vanator/policy/PreviewCheckpoint.ts`                                              |
| Installed Chrome attachment                   | `apps/server/src/preview/InstalledChrome.ts`                                                       |
| MCP invocation context for policy inheritance | `apps/server/src/mcp/McpInvocationContext.ts`                                                      |
| Account-aware usage                           | `apps/server/src/usage/UsageService.ts`                                                            |

The desktop classifier returns allow, ask, or refuse; pending approvals interrupt the action, approvals and audit records stay attached to the acting (possibly child) thread, and Global Stop interrupts work. The policy inheritance rule (nearest non-subagent ancestor for desktop level and screenshot consent) lives in the MCP invocation context and covers desktop policy only — provider permissions remain separate. See [Inside VENATOR](docs/VENATOR.md).

## Data flow, in brief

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
```

Projects, conversations, settings, and audit records stay in the local data folder on the host machine; prompts and files go directly to the signed-in agent providers. Server product analytics are off by default. See [Privacy](docs/user/privacy.md) and [Product usage data and diagnostics](docs/user/telemetry.md).

## Reading further

- [Inside VENATOR](docs/VENATOR.md) — Message-to-result flow and permission model.
- [Architecture (internals)](docs/internals/01_architecture.md) — Ownership boundaries, durable intent, and checkpoints.
- [Effect services](docs/internals/02_effect-services.md) — How server services are structured.
- [Development runbook](docs/operations/00_development.md) — Running the workspace locally.
