import { describe, expect, it } from "@effect/vitest";
import * as SourceControlRateLimit from "@t3tools/source-control-core/server/SourceControlRateLimit";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import { HttpClient, HttpClientResponse, type HttpClientRequest } from "effect/http";

import * as GitHubAppSignIn from "../server/GitHubAppSignIn.ts";
import * as GitHubCredentials from "../server/GitHubCredentials.ts";
import * as GitHubQuota from "../server/GitHubQuota.ts";
import * as GitHubRequestPolicy from "../server/GitHubRequestPolicy.ts";
import { makeProjectsGraphQl } from "./authenticatedProjectsTransport.ts";
import { GitHubProjectsClient, toProjectsTransport } from "./githubProjectsClient.ts";

const appSignedOut = Layer.mock(GitHubAppSignIn.GitHubAppSignIn)({
  enabled: false,
  token: () => Effect.succeedNone,
  invalidate: () => Effect.void,
});

function harness(
  respond: (request: HttpClientRequest.HttpClientRequest) => Response,
  options?: { readonly host?: string; readonly token?: string },
) {
  const requests: Array<HttpClientRequest.HttpClientRequest> = [];
  let invalidations = 0;

  const services = Layer.mergeAll(
    Layer.succeed(GitHubCredentials.GitHubCredentials, {
      get: (host) =>
        Effect.succeed({
          host,
          token: Redacted.make(options?.token ?? "secret-token"),
          source: "gh" as const,
          fingerprint: `${host}:${options?.token ?? "secret-token"}`,
        }),
      saved: () => Effect.succeedNone,
      fingerprint: (host, token) => Effect.succeed(`${host}:${token}`),
      invalidate: () =>
        Effect.sync(() => {
          invalidations++;
        }),
    }),
    Layer.succeed(
      HttpClient.HttpClient,
      HttpClient.make((request) => {
        requests.push(request);
        return Effect.succeed(HttpClientResponse.fromWeb(request, respond(request)));
      }),
    ),
    GitHubQuota.layer,
    SourceControlRateLimit.layer,
    appSignedOut,
  );

  const layer = GitHubRequestPolicy.layer.pipe(Layer.provideMerge(services));
  const transport = makeProjectsGraphQl.pipe(
    Effect.flatMap((graphql) =>
      toProjectsTransport((call) => graphql(options?.host ?? "github.com", call)),
    ),
  );
  return { layer, transport, requests, invalidations: () => invalidations };
}

const jsonResponse = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });

const projectSummary = {
  id: "P_1",
  number: 1,
  title: "Website",
  url: "https://github.com/orgs/acme/projects/1",
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-02T00:00:00Z",
  owner: { id: "U_1" },
};

const projectSummaryPayload = (nodes: unknown[], hasNextPage: boolean, endCursor?: string) => ({
  viewer: {
    id: "V_1",
    login: "octocat",
    projectsV2: {
      pageInfo: { hasNextPage, ...(endCursor === undefined ? {} : { endCursor }) },
      nodes,
    },
  },
  rateLimit: null,
});

describe("GitHubProjectsAuthenticatedTransport", () => {
  it.effect("sends authenticated GraphQL requests to api.github.com and parses results", () => {
    const github = harness(() =>
      jsonResponse({ data: projectSummaryPayload([projectSummary], false) }),
    );

    return Effect.gen(function* () {
      const transport = yield* github.transport;
      const client = new GitHubProjectsClient(transport);
      const projects = yield* Effect.promise(() => client.listProjects());

      expect(projects).toHaveLength(1);
      expect(projects[0]?.id).toBe("P_1");
      expect(github.requests).toHaveLength(1);
      expect(github.requests[0]?.url).toBe("https://api.github.com/graphql");
      expect(github.requests[0]?.headers["authorization"]).toBe("Bearer secret-token");
      expect(github.requests[0]?.headers["x-github-api-version"]).toBe("2022-11-28");
    }).pipe(Effect.provide(github.layer));
  });

  it.effect("routes enterprise hosts to /api/graphql", () => {
    const github = harness(
      () => jsonResponse({ data: projectSummaryPayload([projectSummary], false) }),
      { host: "github.acme.test", token: "ent-token" },
    );

    return Effect.gen(function* () {
      const transport = yield* github.transport;
      const client = new GitHubProjectsClient(transport);
      yield* Effect.promise(() => client.listProjects());

      expect(github.requests).toHaveLength(1);
      expect(github.requests[0]?.url).toBe("https://github.acme.test/api/graphql");
      expect(github.requests[0]?.headers["authorization"]).toBe("Bearer ent-token");
    }).pipe(Effect.provide(github.layer));
  });

  it.effect("paginates through multiple pages using the authenticated transport", () => {
    let page = 0;
    const github = harness(() => {
      page++;
      if (page === 1) {
        return jsonResponse({ data: projectSummaryPayload([projectSummary], true, "cursor-1") });
      }
      return jsonResponse({ data: projectSummaryPayload([projectSummary], false) });
    });

    return Effect.gen(function* () {
      const transport = yield* github.transport;
      const client = new GitHubProjectsClient(transport);
      const projects = yield* Effect.promise(() => client.listProjects());

      expect(projects).toHaveLength(2);
      expect(github.requests).toHaveLength(2);
    }).pipe(Effect.provide(github.layer));
  });

  it.effect("invalidates credentials on 401 Unauthorized", () => {
    const github = harness(() => jsonResponse({ message: "Bad credentials" }, { status: 401 }));

    return Effect.gen(function* () {
      const transport = yield* github.transport;
      const client = new GitHubProjectsClient(transport);
      const exit = yield* Effect.exit(Effect.promise(() => client.listProjects()));

      expect(exit._tag).toBe("Failure");
      expect(github.invalidations()).toBeGreaterThan(0);
    }).pipe(Effect.provide(github.layer));
  });

  it.effect("handles GraphQL error responses", () => {
    const github = harness(() =>
      jsonResponse({
        data: null,
        errors: [{ message: "Not found", type: "NOT_FOUND" }],
      }),
    );

    return Effect.gen(function* () {
      const transport = yield* github.transport;
      const client = new GitHubProjectsClient(transport);
      const exit = yield* Effect.exit(Effect.promise(() => client.listProjects()));

      expect(exit._tag).toBe("Failure");
    }).pipe(Effect.provide(github.layer));
  });
});
