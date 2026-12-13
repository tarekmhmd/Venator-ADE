<p align="center">
  <img src="assets/venator/venator-universal-1024.png" alt="VENATOR" width="88">
</p>

<h1 align="center">VENATOR</h1>

<p align="center">Work with coding agents in chat, open the IDE beside a running task, and review what each agent did.</p>

<p align="center">
  <a href="LICENSE"><img alt="Source license MIT" src="https://img.shields.io/badge/source-MIT-375a7f"></a>
  <a href="package.json"><img alt="Node 26.14.0" src="https://img.shields.io/badge/Node-26.14.0-28744c"></a>
  <a href="CONTRIBUTING.md"><img alt="Distribution from source" src="https://img.shields.io/badge/distribution-source-535b68"></a>
</p>

**VENATOR is a local-first agent workspace for desktop and web.** It combines built-in Windows computer use, control of installed Google Chrome, guided onboarding and drag-and-drop thread groups. Open independent desktop windows for parallel work. Keep the chosen model, account and remaining usage visible while you work.

[Run from source](#run-from-source) · [Feature tour](#feature-tour) · [Architecture](docs/VENATOR.md) · [Permissions](#control-and-privacy) · [Contribute](CONTRIBUTING.md)

![VENATOR IDE showing an agent review, TypeScript editor, file tree, usage strip and integrated terminal](docs/assets/venator/ide.png)

_An isolated Atlas project running in VENATOR. The screenshots below come from actual sessions. Solid bars conceal account and machine information._

VENATOR is an unofficial derivative of [T3 Code](https://github.com/pingdotgg/t3code). T3 Tools, Inc. does not maintain, endorse or sponsor it. This branch is for source evaluation. No signed release is advertised.

VENATOR is an independent open-source project. Tarek Mohamed is its Founder, Lead Developer and Maintainer. The official repository is [tarekmhmd/Venator-ADE](https://github.com/tarekmhmd/Venator-ADE). The original T3 Code copyright and license notices are kept in [LICENSE](LICENSE) and the third-party notices listed in [third-party-licenses.config.json](third-party-licenses.config.json).

## Multi-Window

Pop a thread out of the main workspace into its own window and keep working in the others. Use **Pop out into window** from a thread's menu. Desktop also offers **File → New Window** (**Ctrl+Alt+Shift+N** on Windows) for an independent window. Thread pop-out windows are controlled by **Thread pop-out windows** in Settings → Labs.

![Main VENATOR window with a thread popped out into a separate window](docs/assets/venator/multi-window-popouts.png)

_An isolated demo session: the main workspace with a thread in its own pop-out window._

## Feature tour

### Start with the tools you choose

Onboarding detects installed agents, offers project discovery and explains access before the first prompt. Usage history, desktop access and Chrome control are separate choices. Skip discovery to start with an empty workspace.

![First-run agent setup with optional usage, computer use and Chrome switches](docs/assets/venator/onboarding.png)

### Move between chat, IDE and multiple windows

Ask a question in chat. Open **Layout presets → Open IDE layout** to inspect code and run a terminal beside the conversation. Select **Back to chat layout** to restore the previous arrangement.

![An agent responding with a release checklist in the main workspace](docs/assets/venator/workspace.png)

On desktop, use **File → New Window** or **Ctrl+Alt+Shift+N** on Windows. The left rail opens a new window or focuses one already open. Windows share the environment. Opening another window does not isolate files or provider accounts.

![The native Windows switcher listing two Electron windows on a new profile](docs/assets/venator/windows.jpg)

### Customize the workspace

| Entry point                      | What you can do                                                                                                                                                                    |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Left rail                        | Jump to Background, Themes, Appearance, Layout, Keyboard shortcuts, General settings or Profiles & agents. Adjust the chat background image, opacity and overlay.                  |
| Command palette → Open Codex CLI | Open an integrated CLI terminal when Codex is available. Complete any required provider login there.                                                                               |
| Import threads                   | Select Claude Code, Codex, Pi or T3 Code history. Continue a supported native session or copy it into a new conversation. T3 Code imports are copy-only.                           |
| Project files                    | The Windows trash tool checks the workspace boundary and policy before moving eligible items to the Recycle Bin. This applies to the dedicated tool, not arbitrary shell commands. |

### Organize threads and follow execution

Create a group from the sidebar, select conversations or drag a thread onto a group heading. The example shows **Release review** after a second thread was dropped into it. On the right, **Activity** shows the file read and Node assertion from the latest task. Import threads from supported session sources without starting over.

![Grouped threads beside Activity with tool calls and a changed file](docs/assets/venator/grouping.png)

### Delegate a review

A parent agent can assign a scoped task to a child. Open **Subagents** to check its state and inspect the result in context. In this example a reviewer suggested testing an interrupted map download.

![Completed child task in the Subagents panel](docs/assets/venator/subagents.png)

<details>
<summary>See the review in the parent conversation</summary>

![Completed review and previous agent history](docs/assets/venator/review.png)

</details>

### Understand usage by provider and account

The usage strip shows provider limits below the composer. Switch between **Used** and **Left**, or open **Detailed** for reset times. The model picker and account rows distinguish provider instances when identity data is available. Shared transcript sources can make attribution approximate.

| Compact limits                                               | Detailed limits                                                                             |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| ![Session and weekly limits](docs/assets/venator/limits.png) | ![Detailed limits with reset times and redacted identity](docs/assets/venator/detailed.png) |

![Workspace with the usage limits popup open](docs/assets/venator/workspace-usage-limits.png)

![Compact usage limits for Claude, Claude_2, OpenCode and Antigravity](docs/assets/venator/usage-limits-compact.png)

**Usage → Tokens** breaks down input, output and caching over time. **Cost** gives an API-equivalent estimate. The example uses one isolated demo session. It is neither a benchmark nor an invoice.

![Token history and model breakdown for the demo](docs/assets/venator/history.png)

<details>
<summary>View the cost breakdown and provider consent dialog</summary>

![API-equivalent cost estimate for the same session](docs/assets/venator/cost.png)

![Usage access choices before session scanning](docs/assets/venator/usage.png)

</details>

## Control and privacy

**Check the permission selector before sending a prompt.** New threads can start in Full access. Choose Supervised for work that needs review. Desktop and Chrome access start off and have their own controls.

| Capability               | How it works                                                                                                                                                                                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Built-in computer use    | On Windows, enable **Agent desktop control** in Settings → Devices. Review the app allowlist, sensitive targets, desktop level and screenshot consent. The integration uses a separately provisioned Windows-MCP bridge.                                                         |
| Installed Chrome         | Enable **Control installed Google Chrome** to make the Chrome profile available to agent browser tools. Use a dedicated profile for repeat visits. Chrome can keep sign-ins across restarts. The embedded browser has separate storage. [Setup and caveats](docs/user/chrome.md) |
| Delegation and approvals | Desktop level and screenshot consent follow the nearest non-subagent ancestor. Approvals and audit entries identify the acting child. Use Global Stop to interrupt work and inspect the resulting state.                                                                         |
| History and privacy      | The local desktop audit store links records by hash. The Activity panel summarizes the latest turn. Provider calls, browser actions and optional usage scans have distinct data boundaries. [Privacy](docs/user/privacy.md)                                                      |

![Device settings with desktop and Chrome controls off, app allowlist and sensitive targets](docs/assets/venator/devices.png)

## Run from source

Use Git, **Node.js 26.14.0** and **pnpm 12.26.0**. Windows x64 is the desktop target exercised here. Use a short checkout path on Windows. The first install needs network access. A supported provider login is needed to run an agent. Desktop control also needs uv and Git for the pinned bridge. Installed Chrome is optional.

```sh
git clone --branch venator/standalone https://github.com/tarekmhmd/Venator-ADE.git
cd Venator-ADE
pnpm install --frozen-lockfile
pnpm exec vp run build:desktop
node apps/server/dist/bin.mjs --host 127.0.0.1 --base-dir ../venator-demo-data --no-browser
```

Open the one-time pairing URL printed by the server. Keep it private. Use a data directory outside the checkout for ongoing work. To run the Electron application instead, stop the demo server and run the following from the repository root.

```sh
pnpm exec vp run start:desktop
```

1. Choose an installed agent or start without one. Sign in through the provider's supported flow.
2. Add a disposable project. Confirm the model, account and permission mode.
3. Ask the agent to explain one file without editing it. Inspect **Activity**, then try the IDE preset.
4. Open **Usage** only if you want to authorize reading provider history. Review which sources are enabled.

### Configuration and troubleshooting

- Local startup needs no cloud configuration. See [.env.example](.env.example). Set `VENATOR_HOME` for desktop data or use the explicit server `--base-dir`. Legacy `T3CODE_*` settings remain for compatibility.
- Product analytics are off by default. [Diagnostics](docs/user/telemetry.md) documents separate controls. Keep provider keys in supported credential stores.
- If the browser asks to pair again, use a fresh URL for the same server and port. If usage looks empty, check source permissions, date range and account selection.
- For a missing Chrome profile, verify the switch and installation. For Windows control, check uv availability and first-run connectivity. Avoid granting broad access to work around a failed operation.

### Develop and verify

```sh
pnpm exec vp run dev
pnpm exec vp run icons:check:venator
pnpm exec vp run typecheck
pnpm exec vp run lint
pnpm exec vp test run scripts/build-desktop-artifact.test.ts
pnpm exec vp run check:changed ef66eab8
```

Run development and validation commands separately. The final example compares the standalone work with its starting revision and needs that history. See [contributing](CONTRIBUTING.md) and [implementation notes](docs/VENATOR.md).

### Scope and limitations

The inherited Node server coordinates provider adapters, thread state and client updates. VENATOR extends that foundation with desktop policy, installed Chrome, account-aware usage, window management and workspace controls. Some adapters rely on external CLIs or services. The Windows installer, macOS, Linux distribution, hosted relay and mobile store builds need separate validation. Legacy identifiers and some upstream UI text remain. Windows symlink tests require suitable filesystem privileges.

Guides: [installation](docs/vanator/INSTALLATION.md), [permissions and subagent approvals](docs/vanator/PERMISSIONS.md), [security model](docs/vanator/SECURITY-MODEL.md), [architecture overview](docs/vanator/ARCHITECTURE-OVERVIEW.md), [developer guide](docs/vanator/DEVELOPER-GUIDE.md), [troubleshooting](docs/vanator/TROUBLESHOOTING.md), and [known limitations](docs/vanator/KNOWN-LIMITATIONS.md).

### License and acknowledgments

The [MIT source license](LICENSE) preserves the original copyright of T3 Tools, Inc. and the project's history. See the [upstream trademark policy](TRADEMARK.md). Before distributing a binary, review [third-party notices](third-party-licenses.config.json), bundled libraries, fonts and provider SDK terms. The source license does not grant rights to upstream marks or third-party services.
