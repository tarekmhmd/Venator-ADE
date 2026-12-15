import { describe, expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { AuthSessionId, SourceControlProviderKind, type Board } from "@t3tools/contracts";
import type {
  GitHubProjectsTransportCall,
  GitHubProjectsTransportResult,
} from "@t3tools/source-control-github/projects";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as SourceControlBuiltInDrivers from "../../sourceControl/builtInDrivers.ts";
import * as BoardService from "./BoardService.ts";
import * as BoardTest from "./BoardService.testkit.ts";
import * as GithubProjectsImportService from "./GithubProjectsImportService.ts";
import * as GithubProjectsSyncService from "./GithubProjectsSyncService.ts";

const session = { sessionId: AuthSessionId.make("gh-sync-session"), subject: "owner" };
const ref = (board: Board) => ({ boardId: board.id, version: board.version });

const RATE_LIMIT = {
  limit: 5000,
  cost: 1,
  remaining: 4990,
  resetAt: "2026-01-01T01:00:00Z",
};

interface FakeFieldValue {
  readonly __typename: string;
  readonly field: { readonly id: string; readonly name: string; readonly dataType: string };
  readonly optionId?: string;
  readonly name?: string;
  readonly color?: string;
  readonly text?: string;
  readonly number?: number;
  readonly date?: string;
  readonly iterationId?: string;
  readonly title?: string;
  readonly startDate?: string;
  readonly duration?: number;
  readonly updatedAt?: string;
}

interface FakeRemoteItem {
  id: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
  content:
    | {
        __typename: "Issue";
        id: string;
        number: number;
        title: string;
        body: string;
        url: string;
        state: "OPEN" | "CLOSED";
        stateReason: string | null;
        createdAt: string;
        updatedAt: string;
        closedAt: string | null;
        repository: { id: string; nameWithOwner: string; url: string };
        author: { id: string; login: string; name: string | null; avatarUrl: string | null };
        assignees: {
          nodes: Array<{
            id: string;
            login: string;
            name: string | null;
            avatarUrl: string | null;
          }>;
        };
        labels: {
          nodes: Array<{ id: string; name: string; color: string; description: string | null }>;
        };
        milestone: null;
      }
    | {
        __typename: "DraftIssue";
        id: string;
        title: string;
        body: string;
        createdAt: string;
        updatedAt: string;
        creator: { id: string; login: string; name: string | null; avatarUrl: string | null };
        assignees: {
          nodes: Array<{
            id: string;
            login: string;
            name: string | null;
            avatarUrl: string | null;
          }>;
        };
      }
    | {
        __typename: "PullRequest";
        id: string;
        number: number;
        title: string;
        body: string;
        url: string;
        state: "OPEN" | "CLOSED" | "MERGED";
        isDraft: boolean;
        headRefName: string;
        baseRefName: string;
        createdAt: string;
        updatedAt: string;
        closedAt: string | null;
        mergedAt: string | null;
        repository: { id: string; nameWithOwner: string; url: string };
        author: { id: string; login: string; name: string | null; avatarUrl: string | null };
        assignees: {
          nodes: Array<{
            id: string;
            login: string;
            name: string | null;
            avatarUrl: string | null;
          }>;
        };
        labels: {
          nodes: Array<{ id: string; name: string; color: string; description: string | null }>;
        };
        milestone: null;
      };
  fieldValues: Map<string, FakeFieldValue>;
}

const STATUS_OPTIONS = [
  { id: "opt_todo", name: "To Do", color: "BLUE", description: null },
  { id: "opt_progress", name: "In Progress", color: "YELLOW", description: null },
  { id: "opt_done", name: "Done", color: "GREEN", description: null },
];

const PRIORITY_OPTIONS = [
  { id: "prio_low", name: "Low", color: "GRAY", description: null },
  { id: "prio_high", name: "High", color: "RED", description: null },
];

const ITERATION_ENTRIES = [
  { id: "iter_1", title: "Sprint 1", startDate: "2026-01-01", duration: 14 },
  { id: "iter_2", title: "Sprint 2", startDate: "2026-01-15", duration: 14 },
];

function makeSingleSelectValue(
  fieldId: string,
  fieldName: string,
  optionId: string,
  options: ReadonlyArray<{ id: string; name: string; color: string }>,
): FakeFieldValue {
  const opt = options.find((entry) => entry.id === optionId);
  return {
    __typename: "ProjectV2ItemFieldSingleSelectValue",
    field: { id: fieldId, name: fieldName, dataType: "SINGLE_SELECT" },
    optionId,
    name: opt?.name ?? optionId,
    color: opt?.color ?? "GRAY",
    updatedAt: "2026-01-02T00:00:00Z",
  };
}

function makeFakeGithubServer(options?: { readonly pageSize?: number }) {
  const pageSize = options?.pageSize ?? 2;
  const projectId = "PVT_kwSYNC1";
  let draftCounter = 100;
  let itemUpdatedTick = 10;
  const calls: Array<{
    readonly op: string;
    readonly variables: Record<string, unknown> | undefined;
  }> = [];
  let intercept:
    | ((
        op: string,
        call: GitHubProjectsTransportCall,
      ) => Effect.Effect<GitHubProjectsTransportResult | null>)
    | null = null;

  const nextStamp = () => {
    itemUpdatedTick += 1;
    return `2026-01-03T00:00:${String(itemUpdatedTick).padStart(2, "0")}Z`;
  };

  const items: Array<FakeRemoteItem> = [
    {
      id: "PVTI_issue_1",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      content: {
        __typename: "Issue",
        id: "I_issue_1",
        number: 10,
        title: "Ship sync engine",
        body: "Initial issue body",
        url: "https://github.com/acme/repo/issues/10",
        state: "OPEN",
        stateReason: null,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        closedAt: null,
        repository: { id: "R_1", nameWithOwner: "acme/repo", url: "https://github.com/acme/repo" },
        author: { id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null },
        assignees: { nodes: [{ id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null }] },
        labels: { nodes: [{ id: "L_1", name: "sync", color: "000000", description: null }] },
        milestone: null,
      },
      fieldValues: new Map([
        ["PVTF_status", makeSingleSelectValue("PVTF_status", "Status", "opt_todo", STATUS_OPTIONS)],
        [
          "PVTF_notes",
          {
            __typename: "ProjectV2ItemFieldTextValue",
            field: { id: "PVTF_notes", name: "Notes", dataType: "TEXT" },
            text: "Initial note",
            updatedAt: "2026-01-02T00:00:00Z",
          },
        ],
      ]),
    },
    {
      id: "PVTI_draft_null_status",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      content: {
        __typename: "DraftIssue",
        id: "DI_1",
        title: "Untriaged draft",
        body: "Draft body",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        creator: { id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null },
        assignees: { nodes: [] },
      },
      fieldValues: new Map(),
    },
    {
      id: "PVTI_pr_1",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      content: {
        __typename: "PullRequest",
        id: "PR_1",
        number: 11,
        title: "Wire sync RPCs",
        body: "PR body",
        url: "https://github.com/acme/repo/pull/11",
        state: "OPEN",
        isDraft: false,
        headRefName: "feat/sync",
        baseRefName: "main",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        closedAt: null,
        mergedAt: null,
        repository: { id: "R_1", nameWithOwner: "acme/repo", url: "https://github.com/acme/repo" },
        author: { id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null },
        assignees: { nodes: [] },
        labels: { nodes: [] },
        milestone: null,
      },
      fieldValues: new Map([
        [
          "PVTF_status",
          makeSingleSelectValue("PVTF_status", "Status", "opt_progress", STATUS_OPTIONS),
        ],
      ]),
    },
  ];

  const serializeItem = (item: FakeRemoteItem) => ({
    id: item.id,
    type:
      item.content.__typename === "Issue"
        ? "ISSUE"
        : item.content.__typename === "PullRequest"
          ? "PULL_REQUEST"
          : "DRAFT_ISSUE",
    isArchived: item.isArchived,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    project: { id: projectId },
    content: item.content,
    fieldValues: { nodes: Array.from(item.fieldValues.values()) },
  });

  const identifyOp = (query: string): string => {
    const match = /\b(?:query|mutation)\s+([A-Za-z0-9_]+)/.exec(query);
    return match?.[1] ?? "Unknown";
  };

  const handle = (
    call: GitHubProjectsTransportCall,
  ): Effect.Effect<GitHubProjectsTransportResult> =>
    Effect.gen(function* () {
      const op = identifyOp(call.query);
      calls.push({ op, variables: call.variables });
      if (intercept) {
        const override = yield* intercept(op, call);
        if (override !== null) return override;
      }

      if (op === "ProjectStructureById") {
        return {
          status: 200,
          body: {
            data: {
              node: {
                __typename: "ProjectV2",
                id: projectId,
                number: 7,
                title: "Sync Roadmap",
                shortDescription: "Board sync test project",
                readme: null,
                url: "https://github.com/orgs/acme/projects/7",
                closed: false,
                public: false,
                template: false,
                viewerCanUpdate: true,
                createdAt: "2026-01-01T00:00:00Z",
                updatedAt: "2026-01-02T00:00:00Z",
                owner: { __typename: "Organization", id: "O_1", login: "acme" },
                fields: {
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      __typename: "ProjectV2SingleSelectField",
                      id: "PVTF_status",
                      name: "Status",
                      dataType: "SINGLE_SELECT",
                      options: STATUS_OPTIONS,
                    },
                    {
                      __typename: "ProjectV2Field",
                      id: "PVTF_notes",
                      name: "Notes",
                      dataType: "TEXT",
                    },
                    {
                      __typename: "ProjectV2Field",
                      id: "PVTF_points",
                      name: "Points",
                      dataType: "NUMBER",
                    },
                    {
                      __typename: "ProjectV2Field",
                      id: "PVTF_target",
                      name: "Target Date",
                      dataType: "DATE",
                    },
                    {
                      __typename: "ProjectV2SingleSelectField",
                      id: "PVTF_priority",
                      name: "Priority",
                      dataType: "SINGLE_SELECT",
                      options: PRIORITY_OPTIONS,
                    },
                    {
                      __typename: "ProjectV2IterationField",
                      id: "PVTF_sprint",
                      name: "Sprint",
                      dataType: "ITERATION",
                      configuration: {
                        duration: 14,
                        startDay: 1,
                        iterations: ITERATION_ENTRIES,
                        completedIterations: [],
                      },
                    },
                    {
                      __typename: "ProjectV2Field",
                      id: "PVTF_milestone",
                      name: "Milestone",
                      dataType: "MILESTONE",
                    },
                    {
                      __typename: "ProjectV2Field",
                      id: "PVTF_tracked",
                      name: "Tracked by",
                      dataType: "TRACKED_BY",
                    },
                  ],
                },
                views: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] },
              },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      if (op === "ProjectItemsPage") {
        const after = typeof call.variables?.after === "string" ? call.variables.after : null;
        const start = after === null ? 0 : Number(after.replace("cursor_", ""));
        const slice = items.slice(start, start + pageSize);
        const nextIndex = start + slice.length;
        const hasNextPage = nextIndex < items.length;
        return {
          status: 200,
          body: {
            data: {
              node: {
                __typename: "ProjectV2",
                id: projectId,
                items: {
                  totalCount: items.length,
                  pageInfo: {
                    hasNextPage,
                    endCursor: hasNextPage ? `cursor_${nextIndex}` : null,
                  },
                  nodes: slice.map(serializeItem),
                },
              },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      if (op === "UpdateProjectItemFieldValue") {
        const input = call.variables?.input as {
          itemId: string;
          fieldId: string;
          value: Record<string, unknown>;
        };
        const item = items.find((entry) => entry.id === input.itemId);
        if (!item) {
          return {
            status: 200,
            body: { errors: [{ type: "NOT_FOUND", message: "Item not found" }] },
          };
        }
        const stamp = nextStamp();
        item.updatedAt = stamp;
        if (typeof input.value.singleSelectOptionId === "string") {
          const isStatus = input.fieldId === "PVTF_status";
          item.fieldValues.set(
            input.fieldId,
            makeSingleSelectValue(
              input.fieldId,
              isStatus ? "Status" : "Priority",
              input.value.singleSelectOptionId,
              isStatus ? STATUS_OPTIONS : PRIORITY_OPTIONS,
            ),
          );
        } else if (typeof input.value.text === "string") {
          item.fieldValues.set(input.fieldId, {
            __typename: "ProjectV2ItemFieldTextValue",
            field: { id: input.fieldId, name: "Notes", dataType: "TEXT" },
            text: input.value.text,
            updatedAt: stamp,
          });
        } else if (typeof input.value.number === "number") {
          item.fieldValues.set(input.fieldId, {
            __typename: "ProjectV2ItemFieldNumberValue",
            field: { id: input.fieldId, name: "Points", dataType: "NUMBER" },
            number: input.value.number,
            updatedAt: stamp,
          });
        } else if (typeof input.value.date === "string") {
          item.fieldValues.set(input.fieldId, {
            __typename: "ProjectV2ItemFieldDateValue",
            field: { id: input.fieldId, name: "Target Date", dataType: "DATE" },
            date: input.value.date,
            updatedAt: stamp,
          });
        } else if (typeof input.value.iterationId === "string") {
          const iter = ITERATION_ENTRIES.find((entry) => entry.id === input.value.iterationId);
          item.fieldValues.set(input.fieldId, {
            __typename: "ProjectV2ItemFieldIterationValue",
            field: { id: input.fieldId, name: "Sprint", dataType: "ITERATION" },
            iterationId: input.value.iterationId,
            title: iter?.title ?? input.value.iterationId,
            startDate: iter?.startDate ?? "2026-01-01",
            duration: iter?.duration ?? 14,
            updatedAt: stamp,
          });
        }
        return {
          status: 200,
          body: {
            data: {
              updateProjectV2ItemFieldValue: { projectV2Item: serializeItem(item) },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      if (op === "ClearProjectItemFieldValue") {
        const input = call.variables?.input as { itemId: string; fieldId: string };
        const item = items.find((entry) => entry.id === input.itemId);
        if (!item) {
          return {
            status: 200,
            body: { errors: [{ type: "NOT_FOUND", message: "Item not found" }] },
          };
        }
        item.updatedAt = nextStamp();
        item.fieldValues.delete(input.fieldId);
        return {
          status: 200,
          body: {
            data: {
              clearProjectV2ItemFieldValue: { projectV2Item: serializeItem(item) },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      if (op === "AddProjectDraftIssue") {
        const input = call.variables?.input as { title: string; body?: string };
        draftCounter += 1;
        const stamp = nextStamp();
        const created: FakeRemoteItem = {
          id: `PVTI_draft_${draftCounter}`,
          isArchived: false,
          createdAt: stamp,
          updatedAt: stamp,
          content: {
            __typename: "DraftIssue",
            id: `DI_${draftCounter}`,
            title: input.title,
            body: input.body ?? "",
            createdAt: stamp,
            updatedAt: stamp,
            creator: { id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null },
            assignees: { nodes: [] },
          },
          fieldValues: new Map(),
        };
        items.push(created);
        return {
          status: 200,
          body: {
            data: {
              addProjectV2DraftIssue: { projectItem: serializeItem(created) },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      if (op === "UpdateProjectDraftIssue") {
        const input = call.variables?.input as {
          draftIssueId: string;
          title?: string;
          body?: string;
        };
        const item = items.find(
          (entry) =>
            entry.content.__typename === "DraftIssue" && entry.content.id === input.draftIssueId,
        );
        if (!item || item.content.__typename !== "DraftIssue") {
          return {
            status: 200,
            body: { errors: [{ type: "NOT_FOUND", message: "Draft not found" }] },
          };
        }
        const stamp = nextStamp();
        if (input.title !== undefined) item.content.title = input.title;
        if (input.body !== undefined) item.content.body = input.body;
        item.content.updatedAt = stamp;
        item.updatedAt = stamp;
        return {
          status: 200,
          body: {
            data: {
              updateProjectV2DraftIssue: { draftIssue: item.content },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      if (op === "UpdateProjectIssue") {
        const input = call.variables?.input as { id: string; title?: string; body?: string };
        const item = items.find(
          (entry) => entry.content.__typename === "Issue" && entry.content.id === input.id,
        );
        if (!item || item.content.__typename !== "Issue") {
          return {
            status: 200,
            body: { errors: [{ type: "NOT_FOUND", message: "Issue not found" }] },
          };
        }
        const stamp = nextStamp();
        if (input.title !== undefined) item.content.title = input.title;
        if (input.body !== undefined) item.content.body = input.body;
        item.content.updatedAt = stamp;
        item.updatedAt = stamp;
        return {
          status: 200,
          body: {
            data: {
              updateIssue: { issue: item.content },
              rateLimit: RATE_LIMIT,
            },
          },
        };
      }

      return { status: 400, body: { errors: [{ message: `Unexpected op: ${op}` }] } };
    });

  return {
    projectId,
    items,
    calls,
    setIntercept: (
      next:
        | ((
            op: string,
            call: GitHubProjectsTransportCall,
          ) => Effect.Effect<GitHubProjectsTransportResult | null>)
        | null,
    ) => {
      intercept = next;
    },
    mutationCalls: () =>
      calls.filter(
        (entry) => entry.op !== "ProjectStructureById" && entry.op !== "ProjectItemsPage",
      ),
    clearCalls: () => {
      calls.length = 0;
    },
    handle,
  };
}

function makeTestLayer(
  server: ReturnType<typeof makeFakeGithubServer>,
  filename: string = ":memory:",
) {
  const drivers = SourceControlBuiltInDrivers.fromInstances([
    {
      sourceControl: { kind: SourceControlProviderKind.make("github") },
      graphql: (_host: string, call: GitHubProjectsTransportCall) => server.handle(call),
    } as never,
  ]);
  const baseLayer = BoardTest.layerForFile(filename);
  const driversLayer = Layer.succeed(SourceControlBuiltInDrivers.SourceControlDrivers, drivers);
  return Layer.mergeAll(GithubProjectsImportService.layer, GithubProjectsSyncService.layer).pipe(
    Layer.provideMerge(baseLayer),
    Layer.provide(driversLayer),
  );
}

describe("GithubProjectsSyncService", () => {
  it.effect(
    "imports with pagination, reports unsupported fields, and prevents sync loops on no-op resync",
    () => {
      const server = makeFakeGithubServer({ pageSize: 2 });
      return Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        expect(imported.importedTaskCount).toBe(3);

        const pagesOnImport = server.calls.filter((call) => call.op === "ProjectItemsPage");
        expect(pagesOnImport).toHaveLength(2);
        server.clearCalls();

        const result = yield* syncService.sync({ boardId: imported.board.id });
        expect(result.summary.pulled).toBe(0);
        expect(result.summary.pushed).toBe(0);
        expect(result.summary.createdRemote).toBe(0);
        expect(result.summary.conflicts).toBe(0);
        expect(result.summary.failed).toBe(0);
        expect(result.syncState.status).toBe("idle");
        expect(server.mutationCalls()).toHaveLength(0);
        expect(result.unsupportedFields.map((f) => f.kind)).toEqual(
          expect.arrayContaining(["milestone", "TRACKED_BY"]),
        );

        const status = yield* syncService.status({ boardId: imported.board.id });
        expect(status.linked).toBe(true);
        expect(status.autoSync.enabled).toBe(false);
        expect(status.unsupportedFields.length).toBeGreaterThanOrEqual(2);
      }).pipe(Effect.provide(makeTestLayer(server)));
    },
  );

  it.effect(
    "pushes local edits across issue, draft, status, custom fields, and new tasks without loops",
    () => {
      const server = makeFakeGithubServer({ pageSize: 5 });
      return Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const boards = (yield* BoardService.BoardService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        let detail = yield* boards.get({ boardId: imported.board.id });
        const issueTask = detail.tasks.find((t) => t.githubItemId === "PVTI_issue_1")!;
        const prTask = detail.tasks.find((t) => t.githubItemId === "PVTI_pr_1")!;
        const inProgressCol = detail.board.columns.find((c) => c.name === "In Progress")!;
        const doneCol = detail.board.columns.find((c) => c.name === "Done")!;
        const fieldByName = (name: string) => detail.customFields.find((f) => f.name === name)!.id;

        const notesField = fieldByName("Notes");
        const pointsField = fieldByName("Points");
        const targetField = fieldByName("Target Date");
        const priorityField = fieldByName("Priority");
        const sprintField = fieldByName("Sprint");

        const updatedIssue = yield* boards.updateTask({
          ...ref(detail.board),
          taskId: issueTask.id,
          patch: {
            title: "Ship sync engine v2",
            descriptionMd: "Updated issue description",
            customFields: {
              [notesField]: "Updated note",
              [pointsField]: 5,
              [targetField]: "2026-02-15",
              [priorityField]: "High",
              [sprintField]: "Sprint 2",
            },
          },
        });
        const movedIssue = yield* boards.moveTask({
          ...ref(updatedIssue.board),
          taskId: issueTask.id,
          columnId: inProgressCol.id,
        });
        const updatedPr = yield* boards.updateTask({
          ...ref(movedIssue.board),
          taskId: prTask.id,
          patch: { title: "Local PR title edit" },
        });
        const createdLocal = yield* boards.createTask({
          ...ref(updatedPr.board),
          columnId: doneCol.id,
          title: "Brand new local draft",
          descriptionMd: "Created in VENATOR",
          customFields: { [pointsField]: 3 },
        });
        expect(createdLocal.taskIds).toHaveLength(1);
        server.clearCalls();

        const sync1 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync1.summary.pushed).toBe(1);
        expect(sync1.summary.createdRemote).toBe(1);
        expect(sync1.summary.failed).toBe(0);
        expect(sync1.unsupportedFields.some((f) => f.kind === "pull_request")).toBe(true);

        const remoteIssue = server.items.find((i) => i.id === "PVTI_issue_1")!;
        expect(remoteIssue.content.title).toBe("Ship sync engine v2");
        expect(remoteIssue.content.body).toBe("Updated issue description");
        expect(remoteIssue.fieldValues.get("PVTF_status")?.optionId).toBe("opt_progress");
        expect(remoteIssue.fieldValues.get("PVTF_notes")?.text).toBe("Updated note");
        expect(remoteIssue.fieldValues.get("PVTF_points")?.number).toBe(5);
        expect(remoteIssue.fieldValues.get("PVTF_target")?.date).toBe("2026-02-15");
        expect(remoteIssue.fieldValues.get("PVTF_priority")?.optionId).toBe("prio_high");
        expect(remoteIssue.fieldValues.get("PVTF_sprint")?.iterationId).toBe("iter_2");

        const createdRemote = server.items.find(
          (i) => i.content.title === "Brand new local draft",
        )!;
        expect(createdRemote.fieldValues.get("PVTF_status")?.optionId).toBe("opt_done");
        expect(createdRemote.fieldValues.get("PVTF_points")?.number).toBe(3);

        // Clear a custom field locally and verify ClearProjectItemFieldValue is sent.
        detail = yield* boards.get({ boardId: imported.board.id });
        const issueNow = detail.tasks.find((t) => t.githubItemId === "PVTI_issue_1")!;
        yield* boards.updateTask({
          ...ref(detail.board),
          taskId: issueNow.id,
          patch: {
            customFields: {
              ...issueNow.customFields,
              [notesField]: null,
            },
          },
        });
        server.clearCalls();

        const sync2 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync2.summary.pushed).toBe(1);
        expect(server.calls.some((c) => c.op === "ClearProjectItemFieldValue")).toBe(true);
        expect(remoteIssue.fieldValues.has("PVTF_notes")).toBe(false);

        // Re-sync immediately with no new edits: zero mutations (PR title edit doesn't loop mutations).
        server.clearCalls();
        const sync3 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync3.summary.pushed).toBe(0);
        expect(sync3.summary.createdRemote).toBe(0);
        expect(server.mutationCalls()).toHaveLength(0);
      }).pipe(Effect.provide(makeTestLayer(server)));
    },
  );

  it.effect(
    "pulls remote changes without duplicating tasks, preserves local deletes without deleting remote data, and publishes board refresh",
    () => {
      const server = makeFakeGithubServer({ pageSize: 2 });
      return Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const boards = (yield* BoardService.BoardService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        const detail0 = yield* boards.get({ boardId: imported.board.id });
        const draftTask = detail0.tasks.find((t) => t.githubItemId === "PVTI_draft_null_status")!;
        yield* boards.deleteTask({ ...ref(detail0.board), taskId: draftTask.id });

        // Mutate remote issue and add a brand-new remote draft.
        const remoteIssue = server.items.find((i) => i.id === "PVTI_issue_1")!;
        remoteIssue.content.title = "Remote renamed title";
        remoteIssue.updatedAt = "2026-01-05T00:00:00Z";
        remoteIssue.fieldValues.set(
          "PVTF_status",
          makeSingleSelectValue("PVTF_status", "Status", "opt_done", STATUS_OPTIONS),
        );
        server.items.push({
          id: "PVTI_remote_added",
          isArchived: false,
          createdAt: "2026-01-05T00:00:00Z",
          updatedAt: "2026-01-05T00:00:00Z",
          content: {
            __typename: "DraftIssue",
            id: "DI_remote_added",
            title: "Created on GitHub",
            body: "Pulled cleanly",
            createdAt: "2026-01-05T00:00:00Z",
            updatedAt: "2026-01-05T00:00:00Z",
            creator: { id: "U_1", login: "octocat", name: "Octocat", avatarUrl: null },
            assignees: { nodes: [] },
          },
          fieldValues: new Map([
            [
              "PVTF_status",
              makeSingleSelectValue("PVTF_status", "Status", "opt_progress", STATUS_OPTIONS),
            ],
          ]),
        });

        const pull = yield* Stream.toPull(boards.subscribe());
        yield* pull;
        server.clearCalls();

        const sync1 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync1.summary.pulled).toBe(2);
        expect(sync1.summary.skipped).toBe(1);
        expect(server.mutationCalls()).toHaveLength(0);
        expect(server.items.some((i) => i.id === "PVTI_draft_null_status")).toBe(true);
        expect(yield* pull).toEqual([{ kind: "refresh" }]);

        const detail1 = yield* boards.get({ boardId: imported.board.id });
        expect(detail1.tasks).toHaveLength(3);
        expect(detail1.tasks.some((t) => t.githubItemId === "PVTI_draft_null_status")).toBe(false);
        const syncedIssue = detail1.tasks.find((t) => t.githubItemId === "PVTI_issue_1")!;
        expect(syncedIssue.title).toBe("Remote renamed title");
        const doneCol = detail1.board.columns.find((c) => c.name === "Done")!;
        expect(syncedIssue.columnId).toBe(doneCol.id);
        expect(detail1.tasks.some((t) => t.githubItemId === "PVTI_remote_added")).toBe(true);

        // Re-sync does not duplicate tasks.
        const sync2 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync2.summary.pulled).toBe(0);
        const detail2 = yield* boards.get({ boardId: imported.board.id });
        expect(detail2.tasks).toHaveLength(3);
      }).pipe(Effect.provide(makeTestLayer(server)));
    },
  );

  it.effect(
    "detects per-field conflicts while merging disjoint fields and supports local and remote resolution",
    () => {
      const server = makeFakeGithubServer({ pageSize: 5 });
      return Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const boards = (yield* BoardService.BoardService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        const detail0 = yield* boards.get({ boardId: imported.board.id });
        const issueTask = detail0.tasks.find((t) => t.githubItemId === "PVTI_issue_1")!;
        const inProgressCol = detail0.board.columns.find((c) => c.name === "In Progress")!;
        const doneCol = detail0.board.columns.find((c) => c.name === "Done")!;

        // Disjoint + conflicting edits on the same item:
        // title -> conflict; descriptionMd -> remote only (pull); status -> local only (push).
        const localEdit = yield* boards.updateTask({
          ...ref(detail0.board),
          taskId: issueTask.id,
          patch: { title: "Local title winner" },
        });
        yield* boards.moveTask({
          ...ref(localEdit.board),
          taskId: issueTask.id,
          columnId: inProgressCol.id,
        });

        const remoteIssue = server.items.find((i) => i.id === "PVTI_issue_1")!;
        remoteIssue.content.title = "Remote title contender";
        remoteIssue.content.body = "Remote updated body";
        remoteIssue.updatedAt = "2026-01-06T00:00:00Z";

        const sync1 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync1.syncState.status).toBe("conflict");
        expect(sync1.syncState.conflicts).toHaveLength(1);
        expect(sync1.syncState.conflicts[0]).toMatchObject({
          taskId: issueTask.id,
          field: "title",
          local: "Local title winner",
          remote: "Remote title contender",
        });
        expect(remoteIssue.fieldValues.get("PVTF_status")?.optionId).toBe("opt_progress");

        const detailAfterMerge = yield* boards.get({ boardId: imported.board.id });
        const mergedTask = detailAfterMerge.tasks.find((t) => t.id === issueTask.id)!;
        expect(mergedTask.descriptionMd).toBe("Remote updated body");

        // Resolve conflict with "local": pushes local title to GitHub.
        const resolvedLocal = yield* syncService.resolveConflict({
          boardId: imported.board.id,
          taskId: issueTask.id,
          field: "title",
          resolution: "local",
        });
        expect(resolvedLocal.remainingConflicts).toBe(0);
        expect(resolvedLocal.syncState.status).toBe("idle");
        expect(remoteIssue.content.title).toBe("Local title winner");

        // Now create a status conflict and resolve with "remote".
        const detail2 = yield* boards.get({ boardId: imported.board.id });
        const todoCol = detail2.board.columns.find((c) => c.name === "To Do")!;
        yield* boards.moveTask({
          ...ref(detail2.board),
          taskId: issueTask.id,
          columnId: todoCol.id,
        });
        remoteIssue.fieldValues.set(
          "PVTF_status",
          makeSingleSelectValue("PVTF_status", "Status", "opt_done", STATUS_OPTIONS),
        );
        remoteIssue.updatedAt = "2026-01-07T00:00:00Z";

        const sync2 = yield* syncService.sync({ boardId: imported.board.id });
        expect(sync2.syncState.conflicts).toHaveLength(1);
        expect(sync2.syncState.conflicts[0]?.field).toBe("status");
        server.clearCalls();

        const resolvedRemote = yield* syncService.resolveConflict({
          boardId: imported.board.id,
          taskId: issueTask.id,
          field: "status",
          resolution: "remote",
        });
        expect(resolvedRemote.remainingConflicts).toBe(0);
        expect(resolvedRemote.syncState.status).toBe("idle");
        expect(server.mutationCalls()).toHaveLength(0);

        const detail3 = yield* boards.get({ boardId: imported.board.id });
        expect(detail3.tasks.find((t) => t.id === issueTask.id)?.columnId).toBe(doneCol.id);
      }).pipe(Effect.provide(makeTestLayer(server)));
    },
  );

  it.effect("never writes to GitHub in readonly mode, even when resolving conflicts", () => {
    const server = makeFakeGithubServer({ pageSize: 5 });
    return Effect.gen(function* () {
      const importer = (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(
        session,
      );
      const boards = (yield* BoardService.BoardService).forSession(session);
      const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

      const imported = yield* importer.importProject({
        projectId: server.projectId,
        source: "github-sync",
      });
      const detail0 = yield* boards.get({ boardId: imported.board.id });
      const issueTask = detail0.tasks.find((t) => t.githubItemId === "PVTI_issue_1")!;

      yield* boards.updateTask({
        ...ref(detail0.board),
        taskId: issueTask.id,
        patch: { title: "Local edit before switching readonly" },
      });
      const remoteIssue = server.items.find((i) => i.id === "PVTI_issue_1")!;
      remoteIssue.content.title = "Remote edit in readonly";
      remoteIssue.updatedAt = "2026-01-08T00:00:00Z";

      const switched = yield* syncService.setSyncMode({
        boardId: imported.board.id,
        mode: "readonly",
      });
      expect(switched.board.source).toBe("github-readonly");
      expect(switched.syncState.mode).toBe("readonly");
      server.clearCalls();

      const synced = yield* syncService.sync({ boardId: imported.board.id });
      expect(synced.syncState.conflicts).toHaveLength(1);
      expect(server.mutationCalls()).toHaveLength(0);

      const localResolutionErr = yield* Effect.flip(
        syncService.resolveConflict({
          boardId: imported.board.id,
          taskId: issueTask.id,
          field: "title",
          resolution: "local",
        }),
      );
      expect(localResolutionErr.code).toBe("read-only");
      expect(server.mutationCalls()).toHaveLength(0);

      const remoteResolved = yield* syncService.resolveConflict({
        boardId: imported.board.id,
        taskId: issueTask.id,
        field: "title",
        resolution: "remote",
      });
      expect(remoteResolved.remainingConflicts).toBe(0);
      expect(server.mutationCalls()).toHaveLength(0);
    }).pipe(Effect.provide(makeTestLayer(server)));
  });

  it.effect(
    "recovers from partial failure after creating a draft without duplicating on retry, and retries transient 503s",
    () => {
      const server = makeFakeGithubServer({ pageSize: 5 });
      return Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const boards = (yield* BoardService.BoardService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        const detail0 = yield* boards.get({ boardId: imported.board.id });
        const inProgressCol = detail0.board.columns.find((c) => c.name === "In Progress")!;
        yield* boards.createTask({
          ...ref(detail0.board),
          columnId: inProgressCol.id,
          title: "Idempotent draft",
          descriptionMd: "Must not duplicate",
        });

        // Fail the status UpdateProjectItemFieldValue immediately after AddProjectDraftIssue succeeds.
        server.setIntercept((op) => {
          if (op === "UpdateProjectItemFieldValue") {
            return Effect.succeed({
              status: 200,
              body: { errors: [{ type: "INTERNAL", message: "Simulated field mutation failure" }] },
            });
          }
          return Effect.succeed(null);
        });
        server.clearCalls();

        const partial = yield* syncService.sync({ boardId: imported.board.id });
        expect(partial.summary.createdRemote).toBe(1);
        expect(partial.summary.failed).toBe(1);
        expect(partial.lastErrorCode).toBe("partial-failure");
        expect(partial.itemFailures).toHaveLength(1);

        // Next sync has a single transient 503 before succeeding (verifies exponential backoff retry).
        let injectedTransient = false;
        server.setIntercept((op) => {
          if (op === "UpdateProjectItemFieldValue" && !injectedTransient) {
            injectedTransient = true;
            return Effect.succeed({ status: 503, body: { message: "Temporary unavailable" } });
          }
          return Effect.succeed(null);
        });
        server.clearCalls();

        const retryFiber = yield* Effect.forkChild(
          syncService.sync({ boardId: imported.board.id, force: true }),
        );
        yield* TestClock.adjust(Duration.seconds(1));
        const retried = yield* Fiber.join(retryFiber);

        expect(retried.summary.failed).toBe(0);
        expect(retried.summary.createdRemote).toBe(0);
        expect(retried.summary.pushed).toBe(1);
        expect(retried.syncState.status).toBe("idle");
        expect(server.calls.filter((c) => c.op === "AddProjectDraftIssue")).toHaveLength(0);
        expect(server.items.filter((i) => i.content.title === "Idempotent draft")).toHaveLength(1);
        const remoteDraft = server.items.find((i) => i.content.title === "Idempotent draft")!;
        expect(remoteDraft.fieldValues.get("PVTF_status")?.optionId).toBe("opt_progress");
      }).pipe(Effect.provide(makeTestLayer(server)));
    },
  );

  it.effect("respects rate-limit retry time and skips GitHub while paused", () => {
    const server = makeFakeGithubServer({ pageSize: 5 });
    return Effect.gen(function* () {
      const importer = (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(
        session,
      );
      const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

      const imported = yield* importer.importProject({
        projectId: server.projectId,
        source: "github-sync",
      });

      const nowMs = yield* Clock.currentTimeMillis;
      const retryAtMs = nowMs + 120_000;
      const retryAtIso = DateTime.formatIso(DateTime.makeUnsafe(retryAtMs));
      server.setIntercept(() =>
        Effect.succeed({
          status: 429,
          body: {
            retryAtMs,
            rateLimit: {
              limit: 5000,
              remaining: 0,
              resetAt: retryAtIso,
            },
          },
        }),
      );

      const rateLimited = yield* Effect.flip(syncService.sync({ boardId: imported.board.id }));
      expect(rateLimited.code).toBe("rate-limited");
      expect(rateLimited.retryAt).toBe(retryAtIso);

      const status = yield* syncService.status({ boardId: imported.board.id });
      expect(status.lastErrorCode).toBe("rate-limited");
      expect(status.nextRetryAt).toBe(retryAtIso);

      server.clearCalls();
      const skipped = yield* Effect.flip(syncService.sync({ boardId: imported.board.id }));
      expect(skipped.code).toBe("rate-limited");
      expect(server.calls).toHaveLength(0);

      server.setIntercept(null);
      yield* TestClock.adjust(Duration.seconds(125));
      const recovered = yield* syncService.sync({ boardId: imported.board.id });
      expect(recovered.syncState.status).toBe("idle");
      expect(recovered.lastErrorCode).toBeNull();
      expect(recovered.nextRetryAt).toBeNull();
    }).pipe(Effect.provide(makeTestLayer(server)));
  });

  it.effect("surfaces auth expiry and missing project scope as clear sync statuses", () => {
    const server = makeFakeGithubServer({ pageSize: 5 });
    return Effect.gen(function* () {
      const importer = (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(
        session,
      );
      const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

      const imported = yield* importer.importProject({
        projectId: server.projectId,
        source: "github-sync",
      });

      server.setIntercept(() =>
        Effect.succeed({ status: 401, body: { message: "Bad credentials" } }),
      );
      const authErr = yield* Effect.flip(syncService.sync({ boardId: imported.board.id }));
      expect(authErr.code).toBe("unauthenticated");
      const authStatus = yield* syncService.status({ boardId: imported.board.id });
      expect(authStatus.syncState?.status).toBe("error");
      expect(authStatus.lastErrorCode).toBe("auth-expired");

      server.setIntercept(() =>
        Effect.succeed({
          status: 200,
          body: {
            errors: [
              {
                type: "INSUFFICIENT_SCOPES",
                message: "Your token has not been granted the required project scope.",
              },
            ],
          },
        }),
      );
      const scopeErr = yield* Effect.flip(syncService.sync({ boardId: imported.board.id }));
      expect(scopeErr.code).toBe("missing-scope");
      const scopeStatus = yield* syncService.status({ boardId: imported.board.id });
      expect(scopeStatus.syncState?.status).toBe("error");
      expect(scopeStatus.lastErrorCode).toBe("missing-scope");
    }).pipe(Effect.provide(makeTestLayer(server)));
  });

  it.effect(
    "keeps auto-sync off by default, polls only when enabled, and prevents overlapping sync runs",
    () => {
      const server = makeFakeGithubServer({ pageSize: 5 });
      return Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        server.clearCalls();

        // Auto-sync disabled by default: advancing clock makes zero calls.
        yield* TestClock.adjust(Duration.minutes(10));
        expect(server.calls).toHaveLength(0);

        yield* syncService.setSyncMode({
          boardId: imported.board.id,
          mode: "sync",
          autoSyncEnabled: true,
          autoSyncIntervalMs: 30_000,
        });
        yield* TestClock.adjust(Duration.seconds(30));
        expect(server.calls.filter((c) => c.op === "ProjectStructureById")).toHaveLength(1);

        // Disable auto-sync: no further polling.
        yield* syncService.setSyncMode({
          boardId: imported.board.id,
          mode: "sync",
          autoSyncEnabled: false,
        });
        server.clearCalls();
        yield* TestClock.adjust(Duration.minutes(5));
        expect(server.calls).toHaveLength(0);

        // Verify two concurrent manual syncs on the same board never overlap.
        let inFlight = 0;
        let maxConcurrent = 0;
        const enteredFirst = yield* Deferred.make<void>();
        const releaseFirst = yield* Deferred.make<void>();
        let gatedFirst = false;
        server.setIntercept((op) =>
          Effect.gen(function* () {
            if (op !== "ProjectStructureById") return null;
            inFlight += 1;
            maxConcurrent = Math.max(maxConcurrent, inFlight);
            if (!gatedFirst) {
              gatedFirst = true;
              yield* Deferred.succeed(enteredFirst, undefined);
              yield* Deferred.await(releaseFirst);
            }
            inFlight -= 1;
            return null;
          }),
        );

        const first = yield* Effect.forkChild(syncService.sync({ boardId: imported.board.id }));
        yield* Deferred.await(enteredFirst);
        const second = yield* Effect.forkChild(syncService.sync({ boardId: imported.board.id }));
        yield* Deferred.succeed(releaseFirst, undefined);
        yield* Fiber.join(first);
        yield* Fiber.join(second);
        expect(maxConcurrent).toBe(1);
      }).pipe(Effect.provide(makeTestLayer(server)));
    },
  );

  it.effect("persists sync state, conflicts, and baselines across a file-backed DB restart", () => {
    const server = makeFakeGithubServer({ pageSize: 5 });
    return Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped();
      const filename = path.join(dir, "boards-sync.sqlite");

      const { boardId, issueTaskId } = yield* Effect.gen(function* () {
        const importer =
          (yield* GithubProjectsImportService.GithubProjectsImportService).forSession(session);
        const boards = (yield* BoardService.BoardService).forSession(session);
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;

        const imported = yield* importer.importProject({
          projectId: server.projectId,
          source: "github-sync",
        });
        yield* syncService.setSyncMode({
          boardId: imported.board.id,
          mode: "sync",
          autoSyncEnabled: true,
          autoSyncIntervalMs: 60_000,
        });
        const detail = yield* boards.get({ boardId: imported.board.id });
        const issueTask = detail.tasks.find((t) => t.githubItemId === "PVTI_issue_1")!;
        yield* boards.updateTask({
          ...ref(detail.board),
          taskId: issueTask.id,
          patch: { title: "Local title before restart" },
        });
        const remoteIssue = server.items.find((i) => i.id === "PVTI_issue_1")!;
        remoteIssue.content.title = "Remote title before restart";
        remoteIssue.updatedAt = "2026-01-09T00:00:00Z";

        const synced = yield* syncService.sync({ boardId: imported.board.id });
        expect(synced.syncState.status).toBe("conflict");
        return { boardId: imported.board.id, issueTaskId: issueTask.id };
      }).pipe(Effect.provide(makeTestLayer(server, filename)), Effect.scoped);

      // Reopen against the same SQLite file to verify full restart persistence.
      yield* Effect.gen(function* () {
        const syncService = yield* GithubProjectsSyncService.GithubProjectsSyncService;
        const boards = (yield* BoardService.BoardService).forSession(session);

        const status = yield* syncService.status({ boardId });
        expect(status.linked).toBe(true);
        expect(status.autoSync).toEqual({ enabled: true, intervalMs: 60_000 });
        expect(status.syncState?.status).toBe("conflict");
        expect(status.syncState?.conflicts).toHaveLength(1);

        const resolved = yield* syncService.resolveConflict({
          boardId,
          taskId: issueTaskId,
          field: "title",
          resolution: "local",
        });
        expect(resolved.remainingConflicts).toBe(0);
        expect(resolved.syncState.status).toBe("idle");

        server.clearCalls();
        const afterRestartSync = yield* syncService.sync({ boardId });
        expect(afterRestartSync.summary.pulled).toBe(0);
        expect(afterRestartSync.summary.pushed).toBe(0);
        expect(server.mutationCalls()).toHaveLength(0);
        expect((yield* boards.get({ boardId })).tasks).toHaveLength(3);
      }).pipe(Effect.provide(makeTestLayer(server, filename)), Effect.scoped);
    }).pipe(Effect.provide(NodeServices.layer));
  });
});
