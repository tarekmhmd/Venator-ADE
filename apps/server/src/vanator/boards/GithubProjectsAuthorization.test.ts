import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Sink from "effect/Sink";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";

import {
  makeGithubProjectsAuthorizer,
  parseDeviceCodeLine,
} from "./GithubProjectsAuthorization.ts";

const encoder = new TextEncoder();

function fakeSpawner(options: {
  readonly stdout: ReadonlyArray<string>;
  readonly stderr: ReadonlyArray<string>;
  readonly exitCode: Effect.Effect<ChildProcessSpawner.ExitCode>;
}) {
  return ChildProcessSpawner.make(() =>
    Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: options.exitCode,
        exitStatus: options.exitCode.pipe(
          Effect.map((code) => ({ _tag: "Exited" as const, code })),
        ),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.make(...options.stdout.map((line) => encoder.encode(line + "\n"))),
        stderr: Stream.make(...options.stderr.map((line) => encoder.encode(line + "\n"))),
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    ),
  );
}

describe("parseDeviceCodeLine", () => {
  it("reads the code from the copied-to-clipboard shape", () => {
    expect(parseDeviceCodeLine("! One-time code (05E1-8071) copied to clipboard")).toEqual({
      userCode: "05E1-8071",
    });
  });

  it("reads the code and the verification URL from the prompt shape", () => {
    expect(parseDeviceCodeLine("! First copy your one-time code: 49F7-5443")).toEqual({
      userCode: "49F7-5443",
    });
    expect(
      parseDeviceCodeLine(
        "Open this URL to continue in your web browser: https://github.com/login/device.",
      ),
    ).toEqual({ verificationUri: "https://github.com/login/device" });
  });

  it("ignores lines without a code", () => {
    expect(parseDeviceCodeLine("Press Enter to continue")).toEqual({});
  });
});

describe("GithubProjectsAuthorizer", () => {
  it.effect("returns the code and keeps the approval pending until gh exits", () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const refreshed = yield* Ref.make(0);
      const authorizer = yield* makeGithubProjectsAuthorizer(
        {
          spawner: fakeSpawner({
            stdout: [
              "Open this URL to continue in your web browser: https://github.com/login/device",
            ],
            stderr: ["! One-time code (05E1-8071) copied to clipboard"],
            exitCode: Effect.never,
          }),
          refreshCredentials: () => Ref.update(refreshed, (count) => count + 1),
        },
        scope,
      );
      const started = yield* authorizer.authorize({ action: "start" });
      expect(started).toMatchObject({
        state: "pending",
        userCode: "05E1-8071",
        verificationUri: "https://github.com/login/device",
      });
      const status = yield* authorizer.authorize({ action: "status" });
      expect(status.state).toBe("pending");
      expect(yield* Ref.get(refreshed)).toBe(0);
      yield* Scope.close(scope, Exit.void);
    }),
  );

  it.effect("refreshes the credential and reports authorized when gh exits cleanly", () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const refreshed = yield* Ref.make(0);
      const authorizer = yield* makeGithubProjectsAuthorizer(
        {
          spawner: fakeSpawner({
            stdout: [],
            stderr: [
              "! One-time code (05E1-8071) copied to clipboard",
              "✓ Authentication complete.",
            ],
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
          }),
          refreshCredentials: () => Ref.update(refreshed, (count) => count + 1),
        },
        scope,
      );
      yield* authorizer.authorize({ action: "start" });
      // The credential is refreshed before the flow reports authorized; waitFinished resolves then.
      const final = yield* authorizer.waitFinished("github.com");
      expect(final.state).toBe("authorized");
      expect(yield* Ref.get(refreshed)).toBe(1);
    }),
  );

  it.effect("reports a failed approval without echoing a token", () =>
    Effect.gen(function* () {
      const scope = yield* Scope.make();
      const authorizer = yield* makeGithubProjectsAuthorizer(
        {
          spawner: fakeSpawner({
            stdout: [],
            stderr: ["error: token ghp_abcdefghijklmnopqrstuvwxyz0123456789 was revoked"],
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
          }),
          refreshCredentials: () => Effect.void,
        },
        scope,
      );
      const started = yield* authorizer.authorize({ action: "start" });
      expect(started.state).toBe("failed");
      expect(started.message).toContain("did not grant Projects access");
      expect(started.message).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
    }),
  );
});
