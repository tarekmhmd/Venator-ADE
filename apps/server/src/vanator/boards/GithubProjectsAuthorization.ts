import {
  type GithubProjectsAuthorizeInput,
  type GithubProjectsAuthorizeResult,
} from "@t3tools/contracts";
import { redactGitHubTokens } from "@t3tools/source-control-github/projects";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stream from "effect/Stream";

/** The device-code grant GitHub gives gh; the user has this long to approve it. */
const APPROVAL_TIMEOUT = Duration.minutes(15);
/** How long `start` waits for gh to print the code before it answers without one. */
const CODE_WAIT = Duration.seconds(20);
const PROJECTS_SCOPES = "read:project,project";
const DEFAULT_HOST = "github.com";

export type AuthorizationFlow = GithubProjectsAuthorizeResult;

const IDLE: AuthorizationFlow = {
  state: "idle",
  userCode: null,
  verificationUri: null,
  message: null,
};

const failed = (message: string): AuthorizationFlow => ({ ...IDLE, state: "failed", message });

/**
 * gh prints `! First copy your one-time code: XXXX-XXXX` or, once it has one, `one-time code (XXXX-XXXX)`
 * and then `Open this URL to continue in your web browser: <url>`. Both shapes are read.
 */
const CODE_RE =
  /(?:one-time code|first copy your one-time code:?)\s*\(?([A-Z0-9]{4}-[A-Z0-9]{4})\)?/i;
const URL_RE = /(https:\/\/\S+)/;

export function parseDeviceCodeLine(line: string): { userCode?: string; verificationUri?: string } {
  const code = CODE_RE.exec(line);
  const url = URL_RE.exec(line);
  return {
    ...(code?.[1] === undefined ? {} : { userCode: code[1] }),
    ...(url?.[1] === undefined ? {} : { verificationUri: url[1].replace(/[.,;)]+$/, "") }),
  };
}

export interface AuthorizationDeps {
  readonly spawner: ChildProcessSpawner.ChildProcessSpawner["Service"];
  readonly refreshCredentials: (host: string) => Effect.Effect<void>;
}

export interface GithubProjectsAuthorizer {
  readonly authorize: (input: GithubProjectsAuthorizeInput) => Effect.Effect<AuthorizationFlow>;
  /** Resolves with the flow's terminal state; answers at once when no approval is running. */
  readonly waitFinished: (host: string) => Effect.Effect<AuthorizationFlow>;
}

/**
 * Runs gh's own device-code grant on the server and refreshes the driver's credential once gh
 * reports success. The approval itself happens on GitHub; this only relays the code and the result.
 */
export const makeGithubProjectsAuthorizer = Effect.fn("GithubProjectsAuthorizer.make")(function* (
  deps: AuthorizationDeps,
  scope: Scope.Scope,
) {
  const flows = yield* Ref.make<ReadonlyMap<string, AuthorizationFlow>>(new Map());
  const finals = yield* Ref.make<ReadonlyMap<string, Deferred.Deferred<AuthorizationFlow>>>(
    new Map(),
  );

  const setFlow = (host: string, flow: AuthorizationFlow) =>
    Ref.update(flows, (current) => new Map(current).set(host, flow));

  // Starts gh and reports its progress: the code as soon as gh prints it, then the final state.
  const superviseGh = Effect.fn("GithubProjectsAuthorizer.superviseGh")(function* (
    host: string,
    pending: (flow: AuthorizationFlow) => Effect.Effect<void>,
    finish: (flow: AuthorizationFlow) => Effect.Effect<void>,
  ) {
    const child = yield* deps.spawner.spawn(
      ChildProcess.make(
        "gh",
        ["auth", "refresh", "--hostname", host, "--scopes", PROJECTS_SCOPES],
        {
          extendEnv: true,
          env: {
            GH_PROMPT_DISABLED: "1",
            GH_DEBUG: "",
            GH_ENTERPRISE_TOKEN: "",
            GITHUB_ENTERPRISE_TOKEN: "",
          },
          stdin: "ignore",
          stdout: "pipe",
          stderr: "pipe",
          shell: false,
        },
      ),
    );

    let code: { userCode?: string; verificationUri?: string } = {};
    let tail = "";
    const reader = yield* Stream.merge(child.stdout, child.stderr).pipe(
      Stream.decodeText(),
      Stream.splitLines,
      Stream.runForEach((line) =>
        Effect.suspend(() => {
          tail = (tail + "\n" + line).slice(-400);
          code = { ...code, ...parseDeviceCodeLine(line) };
          if (code.userCode === undefined) return Effect.void;
          return pending({
            state: "pending",
            userCode: code.userCode,
            verificationUri: code.verificationUri ?? `https://${host}/login/device`,
            message: null,
          });
        }),
      ),
      Effect.forkScoped,
    );

    const exitCode = Number(yield* child.exitCode);
    // The reader ends with the pipes; a bounded wait keeps a stuck pipe from holding the flow.
    yield* Fiber.join(reader).pipe(Effect.timeout("2 seconds"), Effect.ignore);

    if (exitCode === 0) {
      // Refresh before reporting success, so the next Projects request already carries the grant.
      yield* deps.refreshCredentials(host);
      return yield* finish({ ...IDLE, state: "authorized" });
    }
    const reason = redactGitHubTokens(tail.trim().split("\n").slice(-3).join(" ")).slice(0, 300);
    return yield* finish(
      failed(
        reason === ""
          ? `GitHub did not grant Projects access (gh exited with ${exitCode}).`
          : `GitHub did not grant Projects access: ${reason}`,
      ),
    );
  });

  const runFlow = Effect.fn("GithubProjectsAuthorizer.runFlow")(function* (
    host: string,
    prompt: Deferred.Deferred<AuthorizationFlow>,
    final: Deferred.Deferred<AuthorizationFlow>,
  ) {
    const pending = (flow: AuthorizationFlow) =>
      setFlow(host, flow).pipe(Effect.andThen(Deferred.succeed(prompt, flow)), Effect.asVoid);
    const finish = (flow: AuthorizationFlow) =>
      setFlow(host, flow).pipe(
        Effect.andThen(Deferred.succeed(prompt, flow)),
        Effect.andThen(Deferred.succeed(final, flow)),
        Effect.asVoid,
      );

    yield* superviseGh(host, pending, finish).pipe(
      Effect.scoped,
      Effect.timeout(APPROVAL_TIMEOUT),
      Effect.catch((error) =>
        finish(
          failed(
            typeof error === "object" &&
              error !== null &&
              "_tag" in error &&
              error._tag === "TimeoutError"
              ? "The GitHub approval expired. Start again to get a new code."
              : "GitHub CLI (gh) is not available on this server, so Projects access cannot be requested from VENATOR.",
          ),
        ),
      ),
    );
  });

  return {
    authorize: Effect.fn("GithubProjectsAuthorizer.authorize")(function* (input) {
      const host = input.host ?? DEFAULT_HOST;
      if (input.action === "status") {
        return (yield* Ref.get(flows)).get(host) ?? IDLE;
      }
      const existing = (yield* Ref.get(flows)).get(host);
      if (existing?.state === "pending" && existing.userCode !== null) return existing;

      const prompt = yield* Deferred.make<AuthorizationFlow>();
      const final = yield* Deferred.make<AuthorizationFlow>();
      yield* Ref.update(finals, (current) => new Map(current).set(host, final));
      yield* setFlow(host, { ...IDLE, state: "pending" });
      yield* runFlow(host, prompt, final).pipe(Effect.forkIn(scope));
      const first = yield* Deferred.await(prompt).pipe(Effect.timeoutOption(CODE_WAIT));
      return first._tag === "Some" ? first.value : { ...IDLE, state: "pending" as const };
    }),
    waitFinished: Effect.fn("GithubProjectsAuthorizer.waitFinished")(function* (host) {
      const final = (yield* Ref.get(finals)).get(host);
      if (final === undefined) return (yield* Ref.get(flows)).get(host) ?? IDLE;
      return yield* Deferred.await(final);
    }),
  } satisfies GithubProjectsAuthorizer;
});
