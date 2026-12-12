// @effect-diagnostics nodeBuiltinImport:off extendsNativeError:off globalTimers:off globalDate:off -- Finds, starts and probes the user's Chrome in Promise code that Playwright's connect call awaits, outside the Effect runtime.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as NodeChildProcess from "node:child_process";
import * as NodeFSP from "node:fs/promises";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";

/**
 * `endpoint`: a debugging address the user configured. `user-session`: the user's everyday Chrome
 * profile, which Chrome 144+ exposes once "Allow remote debugging" is on at chrome://inspect.
 * `managed`: a Chrome that VENATOR started on its own local profile, which the user signs in to once.
 */
export type InstalledChromeMode = "endpoint" | "user-session" | "managed";

export interface InstalledChromeConnection {
  readonly endpoint: string;
  readonly mode: InstalledChromeMode;
}

export interface InstalledChromeStatus {
  readonly enabled: boolean;
  readonly executable: string | null;
  readonly version: string | null;
  readonly userSessionAvailable: boolean;
  readonly managedRunning: boolean;
  readonly connected: boolean;
  readonly mode: InstalledChromeMode | null;
}

export class InstalledChromeUnavailableError extends Error {
  override readonly name = "InstalledChromeUnavailableError";
}

interface HostPaths {
  readonly platform: NodeJS.Platform;
  readonly env: NodeJS.ProcessEnv;
  readonly homeDir: string;
}

export const DEVTOOLS_ACTIVE_PORT_FILE = "DevToolsActivePort";
const CHROME_START_TIMEOUT_MS = 25_000;
const PORT_PROBE_TIMEOUT_MS = 1_500;

export const chromeExecutableCandidates = ({ platform, env, homeDir }: HostPaths) => {
  switch (platform) {
    case "win32":
      return [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].flatMap((root) =>
        root ? [NodePath.win32.join(root, "Google", "Chrome", "Application", "chrome.exe")] : [],
      );
    case "darwin":
      return [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        NodePath.posix.join(
          homeDir,
          "Applications",
          "Google Chrome.app",
          "Contents",
          "MacOS",
          "Google Chrome",
        ),
      ];
    default:
      return [
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/opt/google/chrome/chrome",
      ];
  }
};

/** The user's everyday Chrome profile folder. Read only for its DevToolsActivePort file. */
export const chromeUserDataDir = ({ platform, env, homeDir }: HostPaths) => {
  switch (platform) {
    case "win32":
      return env.LOCALAPPDATA
        ? NodePath.win32.join(env.LOCALAPPDATA, "Google", "Chrome", "User Data")
        : undefined;
    case "darwin":
      return NodePath.posix.join(homeDir, "Library", "Application Support", "Google", "Chrome");
    default:
      return NodePath.posix.join(homeDir, ".config", "google-chrome");
  }
};

export const parseDevToolsActivePort = (text: string) => {
  const [portLine, pathLine] = text.split(/\r?\n/);
  const port = Number(portLine?.trim());
  const path = pathLine?.trim();
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return undefined;
  if (!path?.startsWith("/devtools/browser/")) return undefined;
  return { port, path };
};

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

/** Only a Chrome on this machine may be driven; anything else is rejected, not normalized. */
export const normalizeDebuggingEndpoint = (raw: string): string | undefined => {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const withScheme = /^[a-z]+:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (!["http:", "https:", "ws:", "wss:"].includes(url.protocol)) return undefined;
    if (!LOOPBACK_HOSTS.has(url.hostname)) return undefined;
    if (url.username !== "" || url.password !== "") return undefined;
    return url.protocol.startsWith("ws") ? url.toString() : `${url.protocol}//${url.host}`;
  } catch {
    return undefined;
  }
};

const portIsOpen = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = NodeNet.connect({ port, host: "127.0.0.1" });
    const done = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(PORT_PROBE_TIMEOUT_MS, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });

/** The websocket address Chrome wrote for itself, if that Chrome is still listening. */
export const liveDevToolsEndpoint = async (userDataDir: string | undefined) => {
  if (userDataDir === undefined) return undefined;
  const text = await NodeFSP.readFile(
    NodePath.join(userDataDir, DEVTOOLS_ACTIVE_PORT_FILE),
    "utf8",
  ).catch(() => undefined);
  const parsed = text === undefined ? undefined : parseDevToolsActivePort(text);
  if (!parsed || !(await portIsOpen(parsed.port))) return undefined;
  return `ws://127.0.0.1:${parsed.port}${parsed.path}`;
};

export const findChromeExecutable = async (host: HostPaths) => {
  for (const candidate of chromeExecutableCandidates(host)) {
    if (
      await NodeFSP.stat(candidate).then(
        (stat) => stat.isFile(),
        () => false,
      )
    )
      return candidate;
  }
  return null;
};

/** Windows keeps each Chrome version in a folder beside chrome.exe; the newest is the installed one. */
export const installedChromeVersion = async (executable: string) => {
  const entries = await NodeFSP.readdir(NodePath.dirname(executable)).catch(() => []);
  const versions = entries.filter((entry) => /^\d+\.\d+\.\d+\.\d+$/.test(entry));
  return versions.toSorted((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const reachableDebuggingEndpoint = async (endpoint: string) => {
  const url = new URL(endpoint);
  const port = Number(
    url.port || (url.protocol === "https:" || url.protocol === "wss:" ? 443 : 80),
  );
  return portIsOpen(port);
};

export interface ConnectInstalledChromeOptions extends HostPaths {
  /** The profile folder VENATOR starts Chrome on when no running Chrome can be attached to. */
  readonly managedProfileDir: string;
  readonly configuredEndpoint: string;
  /** Starts Chrome without waiting for it to exit. Replaced in tests. */
  readonly spawnChrome?: (executable: string, args: ReadonlyArray<string>) => void;
}

const startChrome = (executable: string, args: ReadonlyArray<string>) => {
  const child = NodeChildProcess.spawn(executable, [...args], {
    detached: true,
    stdio: "ignore",
  });
  child.on("error", () => undefined);
  child.unref();
};

const SETUP_HINT =
  "To use your everyday Chrome, open chrome://inspect/#remote-debugging in it and turn on " +
  '"Allow remote debugging for this browser instance" (Chrome 144 or newer), or start Chrome with ' +
  "--remote-debugging-port and enter its address in Settings > Integrations > Chrome control.";

/**
 * Picks the Chrome to drive, in the order that keeps the user's own sign-ins first: a configured
 * address, then the user's everyday profile when it allows debugging, then VENATOR's own Chrome
 * profile, started if needed. Nothing here reads cookies or passwords; it only finds a port.
 */
export const connectInstalledChrome = async (
  options: ConnectInstalledChromeOptions,
): Promise<InstalledChromeConnection> => {
  if (options.configuredEndpoint.trim() !== "") {
    const endpoint = normalizeDebuggingEndpoint(options.configuredEndpoint);
    if (endpoint === undefined) {
      throw new InstalledChromeUnavailableError(
        "The Chrome debugging address in Settings must point at this computer, such as http://127.0.0.1:9222.",
      );
    }
    if (!(await reachableDebuggingEndpoint(endpoint))) {
      throw new InstalledChromeUnavailableError(
        `Chrome is not listening at ${endpoint}. Start Chrome with --remote-debugging-port, or clear the address in Settings > Integrations > Chrome control.`,
      );
    }
    return { endpoint, mode: "endpoint" };
  }

  const userSession = await liveDevToolsEndpoint(chromeUserDataDir(options));
  if (userSession !== undefined) return { endpoint: userSession, mode: "user-session" };

  const running = await liveDevToolsEndpoint(options.managedProfileDir);
  if (running !== undefined) return { endpoint: running, mode: "managed" };

  const executable = await findChromeExecutable(options);
  if (executable === null) {
    throw new InstalledChromeUnavailableError(
      `Google Chrome is not installed in its standard location. ${SETUP_HINT}`,
    );
  }
  await NodeFSP.mkdir(options.managedProfileDir, { recursive: true });
  // A stale file from a closed Chrome would otherwise be read before the new one writes its own.
  await NodeFSP.rm(NodePath.join(options.managedProfileDir, DEVTOOLS_ACTIVE_PORT_FILE), {
    force: true,
  });
  (options.spawnChrome ?? startChrome)(executable, [
    "--remote-debugging-port=0",
    `--user-data-dir=${options.managedProfileDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "about:blank",
  ]);
  const deadline = Date.now() + CHROME_START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const started = await liveDevToolsEndpoint(options.managedProfileDir);
    if (started !== undefined) return { endpoint: started, mode: "managed" };
    await sleep(400);
  }
  throw new InstalledChromeUnavailableError(
    `Chrome did not start listening for VENATOR within ${CHROME_START_TIMEOUT_MS / 1000} seconds. ${SETUP_HINT}`,
  );
};

export class InstalledChrome extends Context.Service<
  InstalledChrome,
  {
    /** Whether Settings lets agents use the installed Chrome. */
    readonly enabled: Effect.Effect<boolean>;
    /** Finds or starts the Chrome to drive. Rejects with `InstalledChromeUnavailableError`. */
    readonly connect: () => Promise<InstalledChromeConnection>;
    readonly status: Effect.Effect<InstalledChromeStatus>;
    /** The browser layer reports its live attachment so Settings and Global Stop can see and end it. */
    readonly attached: (
      attachment: {
        readonly mode: InstalledChromeMode;
        readonly detach: () => Promise<void>;
      } | null,
    ) => Effect.Effect<void>;
    /** Ends the attachment to Chrome. Chrome itself, and the user's tabs in it, stay open. */
    readonly detach: Effect.Effect<void>;
  }
>()("t3/preview/InstalledChrome") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const host: HostPaths = {
    platform: yield* HostProcess.Platform,
    env: yield* HostProcess.Environment,
    homeDir: yield* HostProcess.HomeDirectory,
  };
  const managedProfileDir = NodePath.join(config.stateDir, "server-browser", "chrome-profile");
  let attachment: {
    readonly mode: InstalledChromeMode;
    readonly detach: () => Promise<void>;
  } | null = null;

  const readSettings = serverSettings.getSettings.pipe(
    Effect.map((settings) => ({
      enabled: settings.enableAgentChromeControl,
      endpoint: settings.chromeRemoteDebuggingEndpoint,
    })),
    Effect.orElseSucceed(() => ({ enabled: false, endpoint: "" })),
  );

  const enabled = readSettings.pipe(Effect.map((settings) => settings.enabled));

  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());

  const connect = async () => {
    const settings = await runPromise(readSettings);
    return connectInstalledChrome({
      ...host,
      managedProfileDir,
      configuredEndpoint: settings.endpoint,
    });
  };

  const status = Effect.gen(function* () {
    const settings = yield* readSettings;
    const probe = yield* Effect.promise(async () => {
      const executable = await findChromeExecutable(host);
      return {
        executable,
        version: executable === null ? null : await installedChromeVersion(executable),
        userSessionAvailable: (await liveDevToolsEndpoint(chromeUserDataDir(host))) !== undefined,
        managedRunning: (await liveDevToolsEndpoint(managedProfileDir)) !== undefined,
      };
    });
    return {
      enabled: settings.enabled,
      ...probe,
      connected: attachment !== null,
      mode: attachment?.mode ?? null,
    } satisfies InstalledChromeStatus;
  });

  const attached = (next: typeof attachment) =>
    Effect.sync(() => {
      attachment = next;
    });

  const detach = Effect.promise(async () => {
    const current = attachment;
    attachment = null;
    await current?.detach().catch(() => undefined);
  });

  return InstalledChrome.of({ enabled, connect, status, attached, detach });
});

export const layer = Layer.effect(InstalledChrome, make);

/** For tests of code that needs the service but never drives Chrome. */
export const layerDisabled = Layer.succeed(
  InstalledChrome,
  InstalledChrome.of({
    enabled: Effect.succeed(false),
    connect: () => Promise.reject(new InstalledChromeUnavailableError("Chrome control is off.")),
    status: Effect.succeed({
      enabled: false,
      executable: null,
      version: null,
      userSessionAvailable: false,
      managedRunning: false,
      connected: false,
      mode: null,
    }),
    attached: Effect.fn("InstalledChrome.attached")(function* () {}),
    detach: Effect.void,
  }),
);
