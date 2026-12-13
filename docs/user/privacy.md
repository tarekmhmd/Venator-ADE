# VENATOR privacy

VENATOR runs on your computer. Your projects, conversations, and settings are stored in VENATOR's data folder on your machine (`~/.venator`), not on a VENATOR server. VENATOR has no account system of its own.

## What stays on your computer

- Conversations, projects, thread groups, and settings.
- Desktop control audit records (a hash-chained local log of what an agent did on your desktop).
- The VENATOR Chrome profile, if you turn on [Chrome control](./chrome.md). Chrome manages its own session data. Treat screenshots and page content as sensitive. The separate browser import wizard can request permission to import browser data.
- Usage and limit readings for your agents, shown in the usage strip. VENATOR reads an agent's own sign-in to ask that provider for your limits only after you allow it (**Settings → Providers**, or the checkbox when you first find your projects, which starts unchecked).

## What leaves your computer

- Your prompts and files go to the agent providers you sign in to (Claude, Codex, and others), under their own terms and your own accounts.
- Server product analytics are disabled by default. An operator must set all three of `T3CODE_TELEMETRY_ENABLED=true`, `T3CODE_TELEMETRY_HOST` and `T3CODE_TELEMETRY_KEY`. Set `DO_NOT_TRACK=1` to suppress those events. Diagnostics, provider requests and optional remote connections have separate controls.

## Computer use and browsers

- Agent desktop control (Windows) is off until you turn it on, asks for approval according to its permission level, and records each action locally. **Global Stop** halts it at once.
- Your embedded browser and agent tabs in it have none of your Chrome sign-ins.
- Agents reach your installed Google Chrome only when you turn on **Control installed Google Chrome**. Pages an agent opens there can see the accounts you are signed in to, so grant it for tasks you want done in those accounts.

For contribution and private reporting guidance, see [github.com/tarekmhmd/Venator-ADE](https://github.com/tarekmhmd/Venator-ADE).
