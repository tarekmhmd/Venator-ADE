import { describe, expect, it } from "vite-plus/test";

import {
  chromeExecutableCandidates,
  chromeUserDataDir,
  normalizeDebuggingEndpoint,
  parseDevToolsActivePort,
} from "./InstalledChrome.ts";

describe("parseDevToolsActivePort", () => {
  it("reads the port and browser path Chrome writes for itself", () => {
    expect(parseDevToolsActivePort("9222\n/devtools/browser/abc-123\n")).toEqual({
      port: 9222,
      path: "/devtools/browser/abc-123",
    });
    expect(parseDevToolsActivePort("51234\r\n/devtools/browser/x")).toEqual({
      port: 51234,
      path: "/devtools/browser/x",
    });
  });

  it("rejects a file that is not Chrome's", () => {
    expect(parseDevToolsActivePort("")).toBeUndefined();
    expect(parseDevToolsActivePort("not-a-port\n/devtools/browser/x")).toBeUndefined();
    expect(parseDevToolsActivePort("0\n/devtools/browser/x")).toBeUndefined();
    expect(parseDevToolsActivePort("70000\n/devtools/browser/x")).toBeUndefined();
    expect(parseDevToolsActivePort("9222\n/somewhere/else")).toBeUndefined();
  });
});

describe("normalizeDebuggingEndpoint", () => {
  it("accepts only this computer's addresses", () => {
    expect(normalizeDebuggingEndpoint("http://127.0.0.1:9222")).toBe("http://127.0.0.1:9222");
    expect(normalizeDebuggingEndpoint("localhost:9222")).toBe("http://localhost:9222");
    expect(normalizeDebuggingEndpoint(" http://[::1]:9333/ ")).toBe("http://[::1]:9333");
    expect(normalizeDebuggingEndpoint("ws://127.0.0.1:9222/devtools/browser/abc")).toBe(
      "ws://127.0.0.1:9222/devtools/browser/abc",
    );
  });

  it("refuses remote hosts, credentials, other schemes, and blanks", () => {
    expect(normalizeDebuggingEndpoint("http://192.168.1.5:9222")).toBeUndefined();
    expect(normalizeDebuggingEndpoint("http://example.com:9222")).toBeUndefined();
    expect(normalizeDebuggingEndpoint("http://user:pw@127.0.0.1:9222")).toBeUndefined();
    expect(normalizeDebuggingEndpoint("file:///etc/passwd")).toBeUndefined();
    expect(normalizeDebuggingEndpoint("   ")).toBeUndefined();
  });
});

describe("Chrome locations", () => {
  it("finds the Windows install and the everyday profile folder", () => {
    const host = {
      platform: "win32",
      homeDir: "C:\\Users\\a",
      env: {
        PROGRAMFILES: "C:\\Program Files",
        LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local",
      },
    } as const;
    expect(chromeExecutableCandidates(host)).toEqual([
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Users\\a\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe",
    ]);
    expect(chromeUserDataDir(host)).toBe("C:\\Users\\a\\AppData\\Local\\Google\\Chrome\\User Data");
  });

  it("covers macOS and Linux", () => {
    expect(chromeUserDataDir({ platform: "darwin", homeDir: "/Users/a", env: {} })).toBe(
      "/Users/a/Library/Application Support/Google/Chrome",
    );
    expect(chromeUserDataDir({ platform: "linux", homeDir: "/home/a", env: {} })).toBe(
      "/home/a/.config/google-chrome",
    );
    expect(
      chromeExecutableCandidates({ platform: "linux", homeDir: "/home/a", env: {} }),
    ).toContain("/usr/bin/google-chrome");
  });
});
