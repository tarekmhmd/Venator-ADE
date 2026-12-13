# Repository independence audit

This audit records which upstream references remain in VENATOR, why each one stays or what would change it. It was produced by searching the tree at `venator/standalone` and reading the code paths the search found. Counts are from `git grep`, so they include tests, translations and generated text.

## Summary

- VENATOR runs independently: the build, tests and release workflow all run from this repository, and release publishing only targets the repository named by `T3CODE_DESKTOP_UPDATE_REPOSITORY` or `GITHUB_REPOSITORY`. Nothing falls back to `pingdotgg/t3code`.
- Most upstream text is a technical identifier (package scopes, `T3CODE_*` environment variables, `~/.t3` state paths). Renaming these breaks existing installs and user configuration, so they are kept.
- About 560 user-facing strings still say "T3 Code". Changing them means updating the translation catalogs too, so this is staged work, not a single change.
- Two runtime couplings to upstream remain (see below). They need an owner decision before changing.

## Classification

| Reference                                                                                               | Count (approx.) | Class                                            | Decision                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@t3tools/*` package scopes, `t3` CLI binary, `apps/server` package name `t3`                           | many            | Required technical compatibility                 | Keep. Renaming changes import paths and the installed command name.                                                                                                                                        |
| `T3CODE_*` environment variables                                                                        | many            | Required technical compatibility                 | Keep. Documented in `.env.example`.                                                                                                                                                                        |
| `~/.t3` state directory, `t3code` profile names                                                         | many            | Required technical compatibility                 | Keep. Existing user data lives there. `DesktopLegacyLocalStorage.ts` migrates older profiles.                                                                                                              |
| "T3 Code" in user-facing copy (desktop dialogs, startup recovery, CLI messages, web strings)            | ~560            | Obsolete upstream branding                       | Replace with "VENATOR" in staged commits. Each change also needs catalog updates under `apps/web/src/i18n/translations`.                                                                                   |
| "Bring conversations from ... T3 Code" in the import dialog                                             | 1 feature       | Legitimate reference                             | Keep. T3 Code is a real import source.                                                                                                                                                                     |
| `DesktopLegacyLocalStorage` `"T3 Code (Alpha)"`, `"t3code"` profile names                               | 2               | Required technical compatibility                 | Keep. Needed to migrate older installs.                                                                                                                                                                    |
| `https://github.com/tarekmhmd/Venator-AGE/releases` (startup recovery)                                  | 1               | VENATOR-specific                                 | Already correct.                                                                                                                                                                                           |
| `apps/server/src/triage/TriageService.ts` `T3CODE_REPOSITORY_URL = https://github.com/pingdotgg/t3code` | 1               | **Unnecessary upstream coupling**                | Clones and queries `pingdotgg/t3code` tags and `main` to triage issues. Owner decision needed: point at VENATOR's repository, or remove the feature for VENATOR. Not changed here.                         |
| `apps/server/src/speech/LocalSpeechSynthesis.ts` downloads `pingdotgg/audio.cpp` release assets         | 1               | **Upstream runtime dependency**                  | Downloads a binary from another organization's release. Recorded as a supply-chain dependency. Owner decision needed: mirror the asset under VENATOR's control, or disable the download. Not changed here. |
| `apps/server/src/provider/CodexInstallation.ts` downloads `openai/codex` release archives               | 1 block         | Legitimate dependency                            | Keep. Pinned to a specific release version.                                                                                                                                                                |
| Documentation links to `pingdotgg/t3code` (`docs/user`, `docs/internals`, `.agents/skills`, `evals`)    | ~100            | Obsolete upstream references                     | Update individually in documentation commits.                                                                                                                                                              |
| `WorkflowInbox.tsx` guide URL and `bootError.ts` issue URL pointing at `pingdotgg/t3code`               | 2               | Obsolete upstream branding                       | Replace with VENATOR's repository in a staged commit.                                                                                                                                                      |
| Mobile app identifiers (`apps/mobile`, `apps/mobile-nitro`)                                             | many            | Required technical compatibility                 | Not shipped by this change. Keep until mobile builds are validated.                                                                                                                                        |
| `infra/relay`, `infra/task-cache`                                                                       | ~90             | Unnecessary upstream infrastructure (unverified) | Not validated for VENATOR's use. Left intact; owner decision whether they are needed.                                                                                                                      |

## Licensing

The inherited code remains under the upstream MIT license. Copyright and license notices in `LICENSE` and the third-party license files must be preserved. VENATOR-specific documentation should state that it is a derivative of T3 Code. The license is not changed by this audit.

## Remaining actions that need an owner decision

1. Triage target: keep `T3CODE_REPOSITORY_URL` for the upstream T3 product, or point it at VENATOR.
2. Speech asset source: mirror `pingdotgg/audio.cpp` assets under VENATOR's control, or disable the download.
3. Fork detachment from `pingdotgg/t3code`: owner-only action in the GitHub web UI (Settings, Danger Zone, "Leave fork network").
4. Whether `infra/relay` and `infra/task-cache` are part of VENATOR's supported surface.
