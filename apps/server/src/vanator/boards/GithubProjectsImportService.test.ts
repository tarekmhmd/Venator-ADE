import { describe, expect, it } from "@effect/vitest";
import { AuthSessionId, SourceControlProviderKind } from "@t3tools/contracts";
import type { GitHubProjectsTransportCall } from "@t3tools/source-control-github/projects";
import * as Effect from "effect/Effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Layer from "effect/Layer";

import * as SourceControlBuiltInDrivers from "../../sourceControl/builtInDrivers.ts";
import * as BoardService from "./BoardService.ts";
import * as BoardTest from "./BoardService.testkit.ts";
import * as GithubProjectsImportService from "./GithubProjectsImportService.ts";

const session = { sessionId: AuthSessionId.make("gh-projects-session"), subject: "owner" };

type Handler = (call: GitHubProjectsTransportCall) => { status: number; body: unknown };

// Only the driver capability the service reads is faked.
function makeTestLayer(handler: Handler) {
  const drivers = SourceControlBuiltInDrivers.fromInstances([
    {
      sourceControl: { kind: SourceControlProviderKind.make("github") },
      graphql: (_host: string, call: GitHubProjectsTransportCall) =>
        Effect.sync(() => handler(call)),
    } as never,
  ]);
  return GithubProjectsImportService.layer.pipe(
    Layer.provideMerge(BoardTest.layer),
    Layer.provide(Layer.succeed(SourceControlBuiltInDrivers.SourceControlDrivers, drivers)),
    Layer.provide(NodeServices.layer),
  );
}

const sampleProjectNode = {
  id: "PVT_kwDOA1",
  number: 7,
  title: "Platform Roadmap",
  url: "https://github.com/orgs/acme/projects/7",
  closed: false,
  shortDescription: "Q4 platform deliverables",
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-02T00:00:00Z",
  owner: {
    id: "O_1",
    __typename: "Organization",
    login: "acme",
    name: "Acme Corp",
    avatarUrl: "https://avatars.githubusercontent.com/u/1",
  },
};

const sampleFields = {
  pageInfo: { hasNextPage: false, endCursor: null },
  nodes: [
    {
      __typename: "ProjectV2SingleSelectField",
      id: "PVTF_status",
      name: "Status",
      dataType: "SINGLE_SELECT",
      options: [
        { id: "opt_todo", name: "To Do", color: "BLUE", description: null },
        { id: "opt_custom", name: "Needs Triage", color: "YELLOW", description: null },
        { id: "opt_done", name: "Done", color: "GREEN", description: null },
      ],
    },
  ],
};

const sampleViews = {
  pageInfo: { hasNextPage: false, endCursor: null },
  nodes: [
    {
      id: "PVTV_1",
      name: "Board",
      number: 1,
      layout: "BOARD_LAYOUT",
      filter: null,
      groupByFields: { nodes: [] },
      sortByFields: { nodes: [] },
    },
  ],
};

const sampleItems = {
  pageInfo: { hasNextPage: false, endCursor: null },
  nodes: [
    {
      id: "PVTI_1",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      content: {
        __typename: "Issue",
        id: "I_1",
        number: 42,
        title: "Add GitHub Projects import",
        url: "https://github.com/acme/repo/issues/42",
        state: "OPEN",
        repository: { id: "R_1", nameWithOwner: "acme/repo", url: "https://github.com/acme/repo" },
        labels: { nodes: [{ id: "L_1", name: "backend", color: "000000", description: null }] },
        assignees: { nodes: [{ id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null }] },
        milestone: null,
      },
      fieldValues: {
        nodes: [
          {
            __typename: "ProjectV2ItemFieldSingleSelectValue",
            field: { id: "PVTF_status", name: "Status" },
            optionId: "opt_custom",
            name: "Needs Triage",
          },
        ],
      },
    },
    {
      id: "PVTI_2",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      content: {
        __typename: "RedactedItem",
      },
      fieldValues: { nodes: [] },
    },
    {
      id: "PVTI_3",
      isArchived: true,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      content: {
        __typename: "DraftIssue",
        id: "DI_1",
        title: "Archived draft",
        assignees: { nodes: [] },
      },
      fieldValues: { nodes: [] },
    },
  ],
};

describe("GithubProjectsImportService", () => {
  it.effect("discovers projects and organizations", () => {
    const respond: Handler = (call) => {
      if (call.query.includes("ViewerProjects")) {
        return {
          status: 200,
          body: {
            data: {
              viewer: {
                id: "U_1",
                login: "octocat",
                projectsV2: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [sampleProjectNode],
                },
              },
              rateLimit: { limit: 5000, cost: 1, remaining: 4999, resetAt: "2026-01-01T01:00:00Z" },
            },
          },
        };
      }
      if (call.query.includes("ViewerOrganizations")) {
        return {
          status: 200,
          body: {
            data: {
              viewer: {
                id: "U_1",
                login: "octocat",
                organizations: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      id: "O_1",
                      login: "acme",
                      name: "Acme Corp",
                      avatarUrl: "https://avatars.githubusercontent.com/u/1",
                    },
                  ],
                },
              },
              rateLimit: { limit: 5000, cost: 1, remaining: 4998, resetAt: "2026-01-01T01:00:00Z" },
            },
          },
        };
      }
      return { status: 400, body: { errors: [{ message: "Unexpected query" }] } };
    };

    return Effect.gen(function* () {
      const svc = (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(
        session,
      );
      const result = yield* svc.discover({});
      expect(result.projects).toHaveLength(1);
      expect(result.projects[0]?.title).toBe("Platform Roadmap");
      expect(result.organizations).toHaveLength(1);
      expect(result.organizations[0]?.login).toBe("acme");
    }).pipe(Effect.provide(makeTestLayer(respond)));
  });

  it.effect("previews project structure, suggested columns, and imports into BoardService", () => {
    const respond: Handler = (call) => {
      if (call.query.includes("ProjectStructureById")) {
        const requestedId = String(call.variables?.projectId ?? "PVT_kwDOA1");
        return {
          status: 200,
          body: {
            data: {
              node: {
                ...sampleProjectNode,
                id: requestedId,
                fields: sampleFields,
                views: sampleViews,
              },
              rateLimit: { limit: 5000, cost: 1, remaining: 4997, resetAt: "2026-01-01T01:00:00Z" },
            },
          },
        };
      }
      if (call.query.includes("ProjectItemsPage")) {
        const requestedId = String(call.variables?.projectId ?? "PVT_kwDOA1");
        return {
          status: 200,
          body: {
            data: {
              node: {
                id: requestedId,
                items: sampleItems,
              },
              rateLimit: { limit: 5000, cost: 1, remaining: 4996, resetAt: "2026-01-01T01:00:00Z" },
            },
          },
        };
      }
      return { status: 400, body: { errors: [{ message: "Unexpected query" }] } };
    };

    return Effect.gen(function* () {
      const svc = (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(
        session,
      );
      const preview = yield* svc.preview({ projectId: "PVT_kwDOA1" });
      expect(preview.project.title).toBe("Platform Roadmap");
      expect(preview.suggestedStatusFieldId).toBe("PVTF_status");
      expect(preview.suggestedColumns.map((c) => c.name)).toEqual([
        "To Do",
        "Needs Triage",
        "Done",
      ]);
      expect(preview.items).toHaveLength(3);
      expect(preview.totalItemCount).toBe(3);

      const imported = yield* svc.importProject({ projectId: "PVT_kwDOA1" });
      expect(imported.importedTaskCount).toBe(1);
      expect(imported.skippedItemCount).toBe(2);
      expect(imported.board.source).toBe("github-import");
      expect(imported.board.githubLink?.projectId).toBe("PVT_kwDOA1");
      expect(imported.board.githubLink?.owner).toBe("acme");
      expect(imported.board.githubLink?.host).toBe("github.com");
      expect(imported.board.githubLink?.statusFieldId).toBe("PVTF_status");
      expect(Object.keys(imported.board.githubLink?.columnOptionMap ?? {})).toHaveLength(3);
      expect(imported.board.columns.some((c) => c.name === "Needs Triage")).toBe(true);

      const boards = (yield* BoardService.BoardService).forSession(session);
      const detail = yield* boards.get({ boardId: imported.board.id });
      expect(detail.tasks).toHaveLength(1);
      expect(detail.tasks[0]?.title).toBe("Add GitHub Projects import");
      expect(detail.tasks[0]?.labels).toEqual(["backend"]);
      expect(detail.tasks[0]?.links.githubIssue).toBe("https://github.com/acme/repo/issues/42");
      expect(detail.board.columns.map((c) => c.name)).toEqual(["To Do", "Needs Triage", "Done"]);
      expect(detail.board.columns.find((c) => c.id === detail.tasks[0]?.columnId)?.name).toBe(
        "Needs Triage",
      );
      expect(yield* boards.activity({ boardId: imported.board.id })).toHaveLength(1);

      const duplicate = yield* Effect.flip(svc.importProject({ projectId: "PVT_kwDOA1" }));
      expect(duplicate.code).toBe("already-linked");
      expect(duplicate.existingBoardId).toBe(imported.board.id);
      expect(duplicate.existingBoardName).toBe("Platform Roadmap");

      const readonly = yield* svc.importProject({
        projectId: "PVT_kwDOA2",
        source: "github-readonly",
        includeArchivedItems: true,
      });
      expect(readonly.board.source).toBe("github-readonly");
      expect(readonly.importedTaskCount).toBe(2);
    }).pipe(Effect.provide(makeTestLayer(respond)));
  });

  it.effect("maps unauthorized transport responses to GithubProjectsRpcError", () => {
    const respond: Handler = () => ({
      status: 401,
      body: { message: "Bad credentials" },
    });

    return Effect.gen(function* () {
      const svc = (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(
        session,
      );
      const err = yield* Effect.flip(svc.discover({}));
      expect(err._tag).toBe("GithubProjectsRpcError");
      expect(err.code).toBe("unauthenticated");
    }).pipe(Effect.provide(makeTestLayer(respond)));
  });
});
