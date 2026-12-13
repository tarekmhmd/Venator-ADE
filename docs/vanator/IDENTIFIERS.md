# VENATOR identifiers: what changed and what is retained

VENATOR is an open-source fork of T3 Code. User-facing branding is VENATOR. Some internal and
platform identifiers are kept on purpose, because renaming them would break installed software,
user data, authentication, or integrations. This page lists both sets and the reason for each.

## Changed to VENATOR

| Identifier                  | Where                                          | New value                                          |
| --------------------------- | ---------------------------------------------- | -------------------------------------------------- |
| iOS bundle ID (production)  | `apps/mobile/app.config.ts`                    | `io.github.tarekmhmd.venator`                      |
| iOS bundle ID (preview/dev) | `apps/mobile/app.config.ts`                    | `io.github.tarekmhmd.venator.preview` / `.dev`     |
| Android package (all)       | `apps/mobile/app.config.ts`                    | same values as the iOS bundle IDs                  |
| Mobile display names        | `apps/mobile/app.config.ts`                    | `VENATOR`, `VENATOR Preview`, `VENATOR Dev`        |
| Apple Team ID               | `app.config.ts`, Xcode project, mobile CI      | owner-provided `VENATOR_APPLE_TEAM_ID`; no default |
| Associated-domain claims    | `apps/web/public/.well-known/*`, mobile config | empty by default; configurable per deployment      |

Changing a mobile bundle ID creates a new app on a device. Data stored on a device under the upstream
ID does not carry over. Server data is not affected: it lives in the server data directory, not in the
mobile app container.

## Retained for compatibility

| Identifier                                                             | Where                                                                         | Why it is kept                                                                                                          |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `com.t3tools.t3code` (macOS bundle identifier)                         | Desktop build, Keychain access, passkeys                                      | Existing installs and their Keychain items are keyed to it. Changing it orphans them and breaks passkey continuity.     |
| `ABC1234567.com.t3tools.t3code.webauthn` (keychain group)              | `apps/desktop/src/preview/Passkeys.test.ts` and passkey code                  | The access group is tied to the bundle ID and the signing team; changing it breaks existing passkeys.                   |
| `/Library/Managed Preferences/com.t3tools.t3code.plist`                | `packages/shared/src/managedPolicyFile.ts` (macOS managed-preferences lookup) | Enterprise MDM profiles deploy this exact path. Changing it silently drops administrator policy.                        |
| `com.t3tools.T3Code.desktop`, `com.t3tools.T3Code.Development.desktop` | Linux desktop entry, `apps/desktop/src/app/DesktopEarlyElectronStartup.ts`    | The desktop entry name is the identity the Linux shell uses for the app; changing it breaks shortcuts and URL handlers. |
| `com.t3tools.T3Code` (XDG data path, `open-url` handler)               | Linux URL handler and tests                                                   | Existing installs register their handler under this path; changing it leaves stale handlers.                            |
| `com.t3tools.t3code.metainfo.xml`                                      | `apps/desktop/resources/linux`                                                | AppStream component ID; package catalogs index it.                                                                      |
| `com.t3tools.SnapShot`, `/com/t3tools/SnapShot`                        | `apps/desktop/src/snapShot/linuxCaptureSession.ts`, GNOME extension           | DBus names that the SnapShot GNOME extension and the Niri capture service expose and call. Both sides must match.       |
| `snap-shot@t3.codes`                                                   | GNOME extension UUID                                                          | GNOME identifies installed extensions by UUID; changing it orphans an installed extension.                              |
| `t3code://`, `t3code-dev://`, `t3code-preview://`                      | Deep-link schemes (mobile and desktop)                                        | Existing links, pairing QR codes, and OS URL-scheme registrations use these schemes.                                    |
| `t3` command name and `@t3tools/*` package scopes                      | CLI, npm workspace packages                                                   | Scripts and integrations invoke `t3`. Package scopes are internal and renaming them is a large, unnecessary change.     |
| `T3CODE_*` environment variables                                       | Server, desktop, mobile, CI                                                   | Existing user configuration and CI secrets use these names. VENATOR-named variables are read where introduced.          |
| `~/.t3` data directory                                                 | Server data and settings                                                      | Existing user data lives here. Moving it would strand data; a migration would be required first.                        |
| `t3code_web_channel` cookie                                            | Web app channel selection                                                     | Existing browser sessions depend on this cookie name.                                                                   |
| `t3-thread://` protocol                                                | Desktop thread links                                                          | Internal protocol with saved links that reference it.                                                                   |
| Android intent extra keys (`com.t3tools.t3code.*`)                     | Android launch-intent handling                                                | Persisted launch state keyed by these strings; changing them re-delivers stale intents.                                 |
| Upstream attribution: `pingdotgg/t3code`, copyright, license           | `LICENSE`, attribution in docs                                                | Required by the license. Historical references to the upstream project are retained for attribution.                    |

## Rule for future changes

Rename an identifier only when no installed software, stored user data, credential, signing identity,
or external integration depends on it. Otherwise add a VENATOR-named alias, read both forms, and
document the migration before removing the legacy one.
