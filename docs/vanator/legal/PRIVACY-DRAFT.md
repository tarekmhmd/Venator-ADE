# VENATOR privacy notice (DRAFT — requires owner legal review before publication)

> Status: draft. It describes verified behavior of the open-source VENATOR source tree. It is not
> legal advice, and it must not be published until the project maintainer has reviewed it.

## Who this covers

VENATOR is an independent open-source project maintained by Tarek Mohamed. It is a derivative of
T3 Code. VENATOR does not operate a hosted service, and this notice does not describe any company's
hosted service. Build-time or deployment-specific hosted services are configured by whoever
deploys them, and they carry their own notices.

## What VENATOR stores on your machine

- Projects, threads, settings and usage history live in the local data directory (`~/.t3` unless
  `--base-dir` or `T3CODE_HOME` changes it). They are not sent to the VENATOR maintainers.
- Credentials for model providers you configure are handled by those providers' tools on your
  machine. VENATOR does not copy provider passwords, cookies, or tokens into its databases or logs.

## Telemetry and feedback (verified in source)

- **Server product analytics are off by default** (`apps/server/src/telemetry/AnalyticsService.ts`).
  They run only when all of `T3CODE_TELEMETRY_ENABLED=true`, `T3CODE_TELEMETRY_HOST` and
  `T3CODE_TELEMETRY_KEY` are set.
- `DO_NOT_TRACK=1` is an **environment variable**. When set, it disables server telemetry and takes
  precedence over the enable flag. It is not an HTTP `DNT` request header, and VENATOR does not read
  an HTTP header for this purpose.
- Feedback is off by default. Feedback submitted through the app is stored locally unless
  telemetry is explicitly enabled and configured.
- Remote connection diagnostics (T3 Connect, when configured) are separate features with their own
  opt-outs described in `docs/user/telemetry.md`.

## Network destinations

VENATOR contacts only the destinations you configure or use: model providers you enable, the
hosted service address you configure with `VENATOR_HOSTED_APP_URL` (none by default), and any
Windows-MCP or MCP servers you install. VENATOR has no default hosted-service address.

## Mobile app

No VENATOR mobile app is published yet. Source builds of the mobile app follow the same rules: data
stays on the device and the server you pair with, unless you configure an optional service.

## Children, retention, rights, transfers, changes

- **Open items for owner review:** age requirements, data retention periods for local data,
  how users exercise rights over locally stored data, and whether any optional service is offered
  to residents of specific jurisdictions.
- No contact details, addresses, or jurisdictions are included here, because none have been
  confirmed for VENATOR. Do not publish a contact address until the owner supplies one.
