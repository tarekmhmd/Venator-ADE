import { normalizeHost } from "@t3tools/source-control-core/server/pullRequestUtils";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as GitHubRequestPolicy from "../server/GitHubRequestPolicy.ts";
import type {
  GitHubProjectsTransportCall,
  GitHubProjectsTransportResult,
} from "./githubProjectsClient.ts";

type GraphQlError = { readonly type?: unknown; readonly message?: unknown };

function graphQlErrorsOf(body: unknown): ReadonlyArray<GraphQlError> | undefined {
  if (typeof body !== "object" || body === null) return undefined;
  const errors = (body as Record<string, unknown>)["errors"];
  return Array.isArray(errors) ? (errors as ReadonlyArray<GraphQlError>) : undefined;
}

/**
 * One GraphQL send under the shared request policy, so it spends the same credential, quota and
 * rate-limit pause as every other GitHub read. Refusals come back as their HTTP status for the
 * Projects client to classify.
 */
export const makeProjectsGraphQl = Effect.gen(function* () {
  const httpClient = yield* HttpClient.HttpClient;
  const policy = yield* GitHubRequestPolicy.GitHubRequestPolicy;

  return Effect.fn("GitHubProjects.graphql")(
    function* (hostInput: string, call: GitHubProjectsTransportCall) {
      const host = normalizeHost(hostInput);
      const request = HttpClientRequest.post(GitHubRequestPolicy.gitHubApiUrls(host).graphql).pipe(
        HttpClientRequest.bodyJsonUnsafe({
          query: call.query,
          ...(call.variables === undefined ? {} : { variables: call.variables }),
        }),
      );
      const allowReserve = yield* SourceControlRateLimit.Interactive;
      return yield* policy.request(
        { host, operation: "projects", resource: "graphql", allowReserve },
        (policyHeaders) =>
          Effect.gen(function* () {
            const response = yield* httpClient.execute(
              request.pipe(HttpClientRequest.setHeaders(policyHeaders)),
            );
            const body = yield* response.json.pipe(Effect.orElseSucceed(() => null));
            const graphqlErrors = graphQlErrorsOf(body);
            const meta = { status: response.status, headers: response.headers };

            if (
              GitHubRequestPolicy.isRateLimited({
                ...meta,
                ...(graphqlErrors === undefined ? {} : { graphqlErrors }),
              })
            ) {
              return { _tag: "RateLimited" as const, ...meta };
            }
            if (response.status === 401) return { _tag: "Unauthorized" as const, ...meta };

            const value: GitHubProjectsTransportResult = { status: response.status, body };
            // An app sign-in often cannot read Projects; `withheld` retries as the user.
            const withheld = graphqlErrors?.some(
              (error) =>
                typeof error.message === "string" &&
                /not accessible by integration/i.test(error.message),
            );
            return { _tag: "Ok" as const, value, ...meta, ...(withheld ? { withheld } : {}) };
          }),
      );
    },
    Effect.catchTags({
      GitHubApiAuthenticationError: () =>
        Effect.succeed<GitHubProjectsTransportResult>({ status: 401, body: null }),
      GitHubApiRateLimitError: (error) =>
        Effect.succeed<GitHubProjectsTransportResult>({
          status: 429,
          body:
            error.retryAt === undefined
              ? null
              : {
                  retryAtMs: error.retryAt,
                  rateLimit: {
                    limit: 0,
                    remaining: 0,
                    resetAt: DateTime.formatIso(DateTime.makeUnsafe(error.retryAt)),
                  },
                },
        }),
      SourceControlRateLimitPausedError: (error) =>
        Effect.succeed<GitHubProjectsTransportResult>({
          status: 429,
          body: {
            retryAtMs: error.retryAt,
            rateLimit: {
              limit: 0,
              remaining: 0,
              resetAt: DateTime.formatIso(DateTime.makeUnsafe(error.retryAt)),
            },
          },
        }),
    }),
  );
});
