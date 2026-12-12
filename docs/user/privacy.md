# VENATOR privacy

VENATOR runs on your computer. Your projects, conversations, and settings are stored in VENATOR's data folder on your machine (`~/.venator`), not on a VENATOR server. VENATOR has no account system of its own.

## What stays on your computer

- Conversations, projects, thread groups, and settings.
- Desktop control audit records (a hash-chained local log of what an agent did on your desktop).
- The VENATOR Chrome profile, if you turn on [Chrome control](./chrome.md). Its sign-ins live in that Chrome profile folder and nowhere else. VENATOR does not copy, store, or log cookies, passwords, or tokens from any browser.
- Usage and limit readings for your agents, shown in the usage strip. VENATOR reads an agent's own sign-in to ask that provider for your limits only after you allow it (**Settings → Providers**, or the checkbox when you first find your projects, which starts unchecked).

## What leaves your computer

- Your prompts and files go to the agent providers you sign in to (Claude, Codex, and others), under their own terms and your own accounts.
- VENATOR is built from T3 Code and still carries its lightweight product usage events: provider, model name, permission mode, turn outcome, duration, and token counts, under a hashed random install ID. Prompts, responses, file contents, and credentials are never included. See [Product usage data and diagnostics](./telemetry.md) for what is sent and how to turn it off (`DO_NOT_TRACK=1` or `T3CODE_TELEMETRY_ENABLED=false`).

## Computer use and browsers

- Agent desktop control (Windows) is off until you turn it on, asks for approval according to its permission level, and records each action locally. **Global Stop** halts it at once.
- Your embedded browser and agent tabs in it have none of your Chrome sign-ins.
- Agents reach your installed Google Chrome only when you turn on **Control installed Google Chrome**. Pages an agent opens there can see the accounts you are signed in to, so grant it for tasks you want done in those accounts.

Questions or reports: open an issue at [github.com/tarekmhmd/Venator-AGE](https://github.com/tarekmhmd/Venator-AGE).
