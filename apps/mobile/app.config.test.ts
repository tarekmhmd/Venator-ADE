import { afterEach, expect, it, vi } from "vite-plus/test";

import appleAppSiteAssociation from "../web/public/.well-known/apple-app-site-association.json";
import assetLinks from "../web/public/.well-known/assetlinks.json";

// Keep config parsing independent of local env files and build credentials.
vi.mock("../../scripts/lib/public-config.ts", () => ({
  // Mirror the real loader: only defined keys, since the config copies this into process.env.
  loadRepoEnv: () =>
    Object.fromEntries(
      Object.entries({
        APP_VARIANT: process.env.APP_VARIANT,
        VENATOR_APPLE_TEAM_ID: process.env.VENATOR_APPLE_TEAM_ID,
      }).filter(([, value]) => value !== undefined),
    ),
}));

afterEach(() => {
  vi.unstubAllEnvs();
});

async function loadConfig(variant: string | undefined) {
  vi.resetModules();
  vi.stubEnv("APP_VARIANT", variant);
  return (await import("./app.config.ts")).default;
}

it.each(["prod"])("rejects APP_VARIANT=%j before selecting production IDs", async (value) => {
  await expect(loadConfig(value)).rejects.toThrow(
    "APP_VARIANT must be development, preview, or production.",
  );
});

it.each([
  [undefined, "io.github.tarekmhmd.venator"],
  ["production", "io.github.tarekmhmd.venator"],
  ["development", "io.github.tarekmhmd.venator.dev"],
  ["preview", "io.github.tarekmhmd.venator.preview"],
])("keeps the iOS and Android identifiers for APP_VARIANT=%j", async (value, identifier) => {
  const config = await loadConfig(value);
  expect(config.ios?.bundleIdentifier).toBe(identifier);
  expect(config.android?.package).toBe(identifier);
  // With no hosted service configured, this build claims no domain at all.
  expect(config.ios?.associatedDomains).toEqual([]);
  expect(config.android?.intentFilters).toEqual([]);
  // No upstream team is assumed: the Team ID stays unset unless the owner configures one.
  expect(config.ios?.appleTeamId).toBeUndefined();
});

it("publishes no upstream association entries", () => {
  expect(appleAppSiteAssociation.applinks.details).toEqual([]);
  expect(assetLinks).toEqual([]);
});

it("uses the owner-provided Apple Team ID when one is configured", async () => {
  vi.stubEnv("VENATOR_APPLE_TEAM_ID", "ABCDE12345");
  const config = await loadConfig("production");
  expect(config.ios?.appleTeamId).toBe("ABCDE12345");
});

it("rejects a malformed Apple Team ID", async () => {
  vi.stubEnv("VENATOR_APPLE_TEAM_ID", "not-a-team");
  await expect(loadConfig("production")).rejects.toThrow(
    "VENATOR_APPLE_TEAM_ID must be a 10-character Apple Developer Team ID.",
  );
});

it("claims only the host of the hosted service this build is configured to use", async () => {
  vi.stubEnv("VENATOR_HOSTED_APP_URL", "https://hosted.example.test");
  const config = await loadConfig("production");
  expect(config.ios?.associatedDomains).toEqual(["applinks:hosted.example.test"]);
  expect(config.android?.intentFilters?.[0]?.data).toEqual([
    { scheme: "https", host: "hosted.example.test", pathPrefix: "/threads/" },
  ]);
});
