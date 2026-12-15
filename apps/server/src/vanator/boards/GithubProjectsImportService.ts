import {
  type AuthSessionId,
  type GithubProjectsAuthorizeInput,
  type GithubProjectsAuthorizeResult,
  type GithubProjectsDiscoverInput,
  type GithubProjectsDiscoverResult,
  type GithubProjectsImportInput,
  type GithubProjectsImportResult,
  type GithubProjectsPreviewInput,
  type GithubProjectsPreviewResult,
  GithubProjectsRpcError,
  SourceControlProviderKind,
} from "@t3tools/contracts";
import {
  GitHubProjectsClient,
  GithubProjectsAuthError,
  GithubProjectsNotFoundError,
  GithubProjectsRateLimitError,
  GithubProjectsValidationError,
  redactGitHubTokens,
  toProjectsTransport,
  type GithubProjectItem,
  type GithubProjectSummary,
} from "@t3tools/source-control-github/projects";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as SourceControlBuiltInDrivers from "../../sourceControl/builtInDrivers.ts";
import * as BoardService from "./BoardService.ts";
import * as BoardSyncRepository from "./BoardSyncRepository.ts";
import { makeGithubProjectsAuthorizer } from "./GithubProjectsAuthorization.ts";
import {
  buildImportedBoard,
  findStatusField,
  statusOf,
  suggestedColumns,
  titleOf,
} from "./githubImportBoard.ts";

type Session = { readonly sessionId: AuthSessionId; readonly subject: string };

export interface GithubProjectsImportOperations {
  readonly discover: (
    input: GithubProjectsDiscoverInput,
  ) => Effect.Effect<GithubProjectsDiscoverResult, GithubProjectsRpcError>;
  readonly preview: (
    input: GithubProjectsPreviewInput,
  ) => Effect.Effect<GithubProjectsPreviewResult, GithubProjectsRpcError>;
  readonly importProject: (
    input: GithubProjectsImportInput,
  ) => Effect.Effect<GithubProjectsImportResult, GithubProjectsRpcError>;
  readonly authorize: (
    input: GithubProjectsAuthorizeInput,
  ) => Effect.Effect<GithubProjectsAuthorizeResult>;
}

export class GithubProjectsImportService extends Context.Service<
  GithubProjectsImportService,
  {
    readonly forSession: (session: Session) => GithubProjectsImportOperations;
  }
>()("t3/vanator/boards/GithubProjectsImportService") {}

const isRpcError = Schema.is(GithubProjectsRpcError);
const isAuthError = Schema.is(GithubProjectsAuthError);
const isNotFoundError = Schema.is(GithubProjectsNotFoundError);
const isRateLimitError = Schema.is(GithubProjectsRateLimitError);
const isValidationError = Schema.is(GithubProjectsValidationError);

function errorCode(error: unknown): GithubProjectsRpcError["code"] {
  if (isAuthError(error)) {
    if (error.reason === "insufficient-scope") return "insufficient-scope";
    return error.reason === "forbidden" ? "forbidden" : "unauthenticated";
  }
  if (isNotFoundError(error)) return "not-found";
  if (isRateLimitError(error)) return "rate-limited";
  if (isValidationError(error)) return "validation";
  return "transport";
}

function mapGithubError(error: unknown): GithubProjectsRpcError {
  if (isRpcError(error)) return error;
  return new GithubProjectsRpcError({
    code: errorCode(error),
    message:
      error instanceof Error
        ? redactGitHubTokens(error.message)
        : "GitHub Projects request failed.",
  });
}

const call = <A>(run: () => Promise<A>) => Effect.tryPromise({ try: run, catch: mapGithubError });

const toDiscoveryItem = (project: GithubProjectSummary) => ({
  id: project.id,
  number: project.number,
  title: project.title,
  url: project.url,
  closed: project.closed,
  shortDescription: project.shortDescription,
  owner: { kind: project.owner.kind, login: project.owner.login },
});

function toItemPreview(item: GithubProjectItem, statusFieldId: string | null) {
  const status = statusOf(item, statusFieldId);
  const content = item.content;
  const linked = content.type === "issue" || content.type === "pull_request" ? content : null;
  return {
    id: item.id,
    title: titleOf(item),
    type: content.type,
    url: linked?.url ?? null,
    state: linked?.state ?? null,
    number: linked?.number ?? null,
    repositoryNameWithOwner: linked?.repository?.nameWithOwner ?? null,
    statusOptionId: status.optionId,
    statusName: status.name,
    assignees: content.type === "redacted" ? [] : content.assignees.map((actor) => actor.login),
    labels: linked?.labels.map((label) => label.name) ?? [],
  };
}

export const make = Effect.gen(function* () {
  const boardService = yield* BoardService.BoardService;
  const syncRepo = yield* BoardSyncRepository.make;
  const drivers = yield* SourceControlBuiltInDrivers.SourceControlDrivers;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const serverScope = yield* Effect.scope;
  // The grant happens in gh's own sign-in; once it succeeds, the driver drops its cached token.
  const authorizer = yield* makeGithubProjectsAuthorizer(
    {
      spawner,
      refreshCredentials: (host) =>
        drivers.get(SourceControlProviderKind.make("github")).pipe(
          Effect.flatMap((driver) =>
            driver?.refreshCredentials ? driver.refreshCredentials(host) : Effect.void,
          ),
          Effect.ignore,
        ),
    },
    serverScope,
  );

  // The GitHub driver owns the credential and quota state, so Projects reads go through it.
  const resolveClient = Effect.fn("GithubProjectsImportService.resolveClient")(function* (
    host = "github.com",
  ) {
    const driver = yield* drivers.get(SourceControlProviderKind.make("github"));
    const graphql = driver?.graphql;
    if (!graphql) {
      return yield* new GithubProjectsRpcError({
        code: "transport",
        message: "GitHub is not available on this server.",
      });
    }
    const transport = yield* toProjectsTransport((request) => graphql(host, request));
    return new GitHubProjectsClient(transport, { host });
  });

  const resolveProjectId = Effect.fn("GithubProjectsImportService.resolveProjectId")(function* (
    client: GitHubProjectsClient,
    input: GithubProjectsPreviewInput,
  ) {
    if (input.projectId) return input.projectId;
    const { ownerLogin, projectNumber } = input;
    if (ownerLogin && projectNumber !== undefined) {
      return yield* call(() => client.resolveProject(ownerLogin, projectNumber));
    }
    return yield* new GithubProjectsRpcError({
      code: "validation",
      message: "Provide projectId or both ownerLogin and projectNumber.",
    });
  });

  const forSession = (session: Session): GithubProjectsImportOperations => {
    const boards = boardService.forSession(session);

    return {
      authorize: (input) => authorizer.authorize(input),
      discover: Effect.fn("GithubProjectsImportService.discover")(function* (input) {
        const client = yield* resolveClient(input.host);
        const projects = yield* call(() => client.listProjects(input.ownerLogin));
        const organizations =
          !input.ownerLogin && input.includeOrganizations !== false
            ? yield* call(() => client.listOrganizations())
            : [];
        return { projects: projects.map(toDiscoveryItem), organizations };
      }),

      preview: Effect.fn("GithubProjectsImportService.preview")(function* (input) {
        const client = yield* resolveClient(input.host);
        const projectId = yield* resolveProjectId(client, input);
        const structure = yield* call(() => client.getProjectStructure(projectId));
        const statusField = findStatusField(structure.fields);
        const items =
          input.includeItems === false ? [] : yield* call(() => client.listProjectItems(projectId));

        return {
          project: toDiscoveryItem(structure.project),
          fields: structure.fields.map((field) => ({
            id: field.id,
            name: field.name,
            kind: field.kind,
            ...(field.kind === "single_select" ? { options: field.options } : {}),
          })),
          views: structure.views.map(({ id, name, number, layout }) => ({
            id,
            name,
            number,
            layout,
          })),
          suggestedStatusFieldId: statusField?.id ?? null,
          suggestedColumns: suggestedColumns(statusField),
          items: items
            .slice(0, input.maxItems)
            .map((item) => toItemPreview(item, statusField?.id ?? null)),
          totalItemCount: items.length,
        };
      }),

      importProject: Effect.fn("GithubProjectsImportService.importProject")(function* (input) {
        const host = (input.host ?? "github.com").trim().toLowerCase() || "github.com";
        const client = yield* resolveClient(host);
        const projectId = yield* resolveProjectId(client, input);
        const existing = yield* syncRepo.findBoardByGithubProject(projectId, host).pipe(
          Effect.mapError(
            () =>
              new GithubProjectsRpcError({
                code: "board-error",
                message: "Failed to check for existing linked board.",
              }),
          ),
        );
        if (existing !== null) {
          return yield* new GithubProjectsRpcError({
            code: "already-linked",
            message: `GitHub project is already linked to board "${existing.name}" (${existing.id}).`,
            existingBoardId: existing.id,
            existingBoardName: existing.name,
          });
        }
        const structure = yield* call(() => client.getProjectStructure(projectId));
        const items = yield* call(() => client.listProjectItems(projectId));
        const now = DateTime.formatIso(yield* DateTime.now);
        const { detail, skippedItemCount, syncItems, unsupportedFields } = yield* Effect.try({
          try: () => buildImportedBoard({ request: input, structure, items, now, host }),
          catch: mapGithubError,
        });
        const mode =
          detail.board.source === "github-sync"
            ? "sync"
            : detail.board.source === "github-readonly"
              ? "readonly"
              : "import";
        // Persist board rows and initial sync state/baselines in one transaction so a
        // partial failure never leaves an already-linked board without sync records.
        const created = yield* boards
          .importBoard(
            detail,
            syncRepo.writeImportedBoardSyncData({
              state: {
                boardId: detail.board.id,
                mode,
                lastSyncedAt: now,
                cursor: null,
                status: "idle",
                queue: [],
                conflicts: [],
              },
              meta: BoardSyncRepository.defaultBoardSyncMeta({
                unsupportedFields,
                projectUpdatedAt: structure.project.updatedAt,
              }),
              items: syncItems,
            }),
          )
          .pipe(
            Effect.mapError(
              (error) =>
                new GithubProjectsRpcError({ code: "board-error", message: error.message }),
            ),
          );
        return {
          board: created.board,
          importedTaskCount: detail.tasks.length,
          skippedItemCount,
          columnCount: created.board.columns.length,
        };
      }),
    };
  };

  return GithubProjectsImportService.of({ forSession });
});

export const layer = Layer.effect(GithubProjectsImportService, make);
