# Control your installed Google Chrome

VENATOR has two browsers. The **embedded browser** is the one inside the app: it has none of your sign-ins, and agents use it by default. **Your installed Google Chrome** is the one you use every day. Agents can drive it with the same `preview_*` tools (open, navigate, snapshot, click, type, scroll, hover, keys, screenshots, upload, download), but only after you turn it on.

## Turn it on

**Settings → Integrations → Devices → Control installed Google Chrome**. Agents then see a `chrome` profile in `preview_status` and open a tab in Chrome with `preview_open` and `profileId: "chrome"`. A tab keeps its profile. With the switch off, asking for `chrome` returns an error that says so.

## How VENATOR connects

VENATOR tries these in order:

1. **A debugging address you enter** in the setting (loopback addresses only, such as `http://127.0.0.1:9222`).
2. **Your everyday Chrome profile**, if you allowed remote debugging at `chrome://inspect/#remote-debugging` (Chrome 144 and later) while Chrome is open.
3. **A VENATOR Chrome profile.** VENATOR starts your installed Chrome with its own profile folder under its data directory. Sign in to the sites you want once; it stays signed in on this computer.

Chrome 136 and later ignore remote debugging on the default profile, so option 3 is the dependable one, and your everyday profile is attached only when you allow it in option 2.

## What VENATOR does not do

- It never copies or logs cookies, passwords, or tokens, and stores none of them in its database.
- It never closes tabs it did not open and never clears a Chrome profile.
- Global Stop disconnects it. Chrome itself keeps running.
- A tab in Chrome cannot be resized by the agent, and desktop approvals for sensitive sites still apply.
