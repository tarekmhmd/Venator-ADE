# VENATOR architecture overview

VENATOR extends upstream T3 Code and keeps its architecture. This page is a map for developers. For the detailed design of the upstream system, read [docs/internals/01_architecture.md](../internals/01_architecture.md).

## Monorepo layout

| Path             | Contents                                                                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/server`    | Effect-TS server. Hosts orchestration, provider adapters, auth, and the VENATOR modules under `src/vanator`.                                                                                                                                                         |
| `apps/web`       | React and Vite client, served to the desktop shell and browsers.                                                                                                                                                                                                     |
| `apps/desktop`   | Electron shell (Electron 44 is pinned in its `package.json`). Owns windows, the native menu, and IPC.                                                                                                                                                                |
| `apps/mobile`    | Expo app. `apps/mobile-nitro` is also present.                                                                                                                                                                                                                       |
| `apps/marketing` | Astro site.                                                                                                                                                                                                                                                          |
| `apps/docs`      | Documentation site (Blume config and theme).                                                                                                                                                                                                                         |
| `packages/*`     | Shared libraries, including `contracts` (cross-client wire types), `shared`, `client-runtime`, `provider-core`, `provider-fx`, `effect-acp`, `effect-codex-app-server`, the `source-control-*` and `issue-tracker-*` packages, and the `secret-provider-*` packages. |

Package scopes remain `@t3tools/*` for compatibility (see [UPSTREAM_TOUCHPOINTS.md](./UPSTREAM_TOUCHPOINTS.md)).

## Orchestration and provider adapters

Agent sessions run through the orchestration-v2 layer in `apps/server/src/orchestration-v2`. Each provider has an adapter in `apps/server/src/orchestration-v2/Adapters/`:

- `ClaudeAdapterV2.ts` drives Claude through the Claude Agent SDK. It maps runtime modes to Claude permission modes, builds the approval prompts, and installs the `PreToolUse` delete guard.
- `CodexAdapterV2.ts` drives Codex. It turns Codex command, file-change, and permission requests into provider approval prompts.
- Other providers have adapter files in the same folder (for example `AntigravityAdapterV2.ts`), and several have test kits named `*.testkit.ts`.

Approvals flow from the provider to the server, which asks the user for a decision and returns it to the provider. The choices are the provider approval options: approve once, allow for the session, allow for the project, and decline. Persistent project approvals are gated off in this release. See [PERMISSIONS.md](./PERMISSIONS.md) and [SECURITY-MODEL.md](./SECURITY-MODEL.md).

## VanatorStore and migrations

VENATOR's own policy state lives in SQLite, in `vanator.sqlite` under the server's state directory.

- `apps/server/src/vanator/policy/VanatorStore.ts` is the store. It holds the desktop action audit (`appendAction`, `verifyChain`), desktop levels, consents, sensitive lists, and tool grants.
- `apps/server/src/vanator/policy/vanatorMigrations.ts` runs the migrations with Effect's `Migrator`. Migrations are registered in an ordered list and applied in that order.
- `apps/server/src/vanator/policy/migrations/` holds the migration files:
  - `001_Initial.ts` creates `desktop_actions`, `desktop_policy`, and `consents`.
  - `002_SensitiveOrigins.ts` alters `desktop_policy`.
  - `003_ToolGrants.ts` creates `tool_grants` and the append-only `tool_grant_events`.

To add a migration, add a numbered file in `migrations/` and register it in the ordered list in `vanatorMigrations.ts`. Keep the numbers in sequence.

## Thread pop-out windows

A thread can open in its own window.

- `apps/web/src/threadPopoutStore.ts` is a Zustand store (`useThreadPopoutStore`) that tracks open pop-outs by key, with the window name the desktop app uses to find each one.
- `apps/desktop/src/window/DesktopWindow.ts` creates the Electron windows. It tracks pop-out windows by frame name, lets the renderer allow a named pop-out (`allowThreadPopout`), and reveals an existing one (`revealThreadPopout`).

The web side decides what to show; the desktop side owns the native window and its security settings.

## Further reading

- [docs/internals/01_architecture.md](../internals/01_architecture.md): ownership boundaries, durable intent, turn completion, and desktop process isolation.
- [docs/internals/03_providers.md](../internals/03_providers.md): provider model.
- [docs/VENATOR.md](../VENATOR.md): VENATOR architecture notes.
