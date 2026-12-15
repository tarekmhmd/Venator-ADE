import {
  AuthSessionId,
  BoardError,
  BoardId,
  BoardRunConfig,
  BoardTaskId,
  CommandId,
  ExecutionState,
  MessageId,
  PositiveInt,
  ProjectId,
  ThreadId,
  isOrchestrationV2WorkActive,
  managedRuntimeModeDenial,
  type BoardDetail,
  type BoardExecutionInput,
  type BoardFailure,
  type BoardRunResult,
  type BoardTask,
  type RunId,
} from "@t3tools/contracts";
import {
  backgroundWorkHoldsCompletion,
  turnItemUpdateCanEndBackgroundWork,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as ThreadLaunchService from "../../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../../orchestration-v2/ThreadManagementService.ts";
import * as ManagedPolicy from "../../policy/ManagedPolicy.ts";
import { forkParked } from "../../serverActivation.ts";
import * as GitVcsDriver from "../../vcs/GitVcsDriver.ts";
import { VanatorDatabase } from "../policy/VanatorStore.ts";
import { readiness } from "./BoardEditor.ts";
import { boardRunPrompt } from "./boardRunPrompt.ts";
import * as BoardService from "./BoardService.ts";

const DEFAULT_PARALLEL = 3;

/** One row per task: its latest run, and what is needed to start or follow it. */
const BoardRun = Schema.Struct({
  boardId: BoardId,
  taskId: BoardTaskId,
  actor: Schema.String,
  config: BoardRunConfig,
  projectId: ProjectId,
  state: ExecutionState,
  attempt: PositiveInt,
  maxParallel: PositiveInt,
  threadId: Schema.optionalKey(ThreadId),
  inPlace: Schema.optionalKey(Schema.Boolean),
  error: Schema.optionalKey(Schema.String),
});
type BoardRun = typeof BoardRun.Type;
const runJson = Schema.fromJsonString(BoardRun);
const encodeRun = Schema.encodeEffect(runJson);
const decodeRun = Schema.decodeUnknownEffect(runJson);

const ACTIVE: ReadonlySet<ExecutionState> = new Set([
  "queued",
  "running",
  "waiting-approval",
  "waiting-input",
  "blocked-by-dependency",
]);
/** Events that can change what a followed run is doing. */
const RELEVANT_EVENTS = new Set([
  "run.created",
  "run.updated",
  "runtime-request.updated",
  "provider-thread.updated",
  "thread.pull-request-link-updated",
  "thread.deleted",
]);

export class BoardExecutionService extends Context.Service<
  BoardExecutionService,
  {
    readonly runTask: (
      actor: string,
      input: BoardExecutionInput<"runTask">,
    ) => Effect.Effect<BoardRunResult, BoardFailure>;
    readonly runReady: (
      actor: string,
      input: BoardExecutionInput<"runReady">,
    ) => Effect.Effect<BoardRunResult, BoardFailure>;
    readonly cancelRun: (
      actor: string,
      input: BoardExecutionInput<"cancelRun">,
    ) => Effect.Effect<BoardRunResult, BoardFailure>;
    /** Follows live runs and starts queued ones. Runs on every change; exposed for tests. */
    readonly tick: Effect.Effect<void>;
  }
>()("t3/vanator/boards/BoardExecutionService") {}

const storage = () => new BoardError({ reason: "storage" });
const isBoardError = Schema.is(BoardError);
const isThreadNotFound = Schema.is(ThreadManagementService.ThreadManagementThreadNotFoundError);
function errorMessage(error: unknown) {
  return error instanceof Error && error.message ? error.message : "The agent could not start.";
}

const makeWithFollower = Effect.gen(function* () {
  const sql = yield* VanatorDatabase;
  const boards = yield* BoardService.BoardService;
  const launcher = yield* ThreadLaunchService.ThreadLaunchService;
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const policy = yield* ManagedPolicy.ManagedPolicy;
  const git = yield* GitVcsDriver.GitVcsDriver;
  // Starting, following, and cancelling take turns, so a task cannot start twice.
  const turn = yield* Semaphore.make(1);
  const followed = new Set<ThreadId>();

  const session = (actor: string) =>
    boards.forSession({ sessionId: AuthSessionId.make("board-execution"), subject: actor });

  const allRuns = Effect.gen(function* () {
    const rows = yield* sql<{ data: string }>`SELECT data FROM board_runs ORDER BY rowid`;
    return yield* Effect.forEach(rows, (row) => decodeRun(row.data));
  }).pipe(Effect.mapError(storage));

  const saveRun = (run: BoardRun) =>
    encodeRun(run).pipe(
      Effect.flatMap(
        (data) => sql`
          INSERT INTO board_runs(task_id, board_id, data) VALUES (${run.taskId}, ${run.boardId}, ${data})
          ON CONFLICT(task_id) DO UPDATE SET board_id = excluded.board_id, data = excluded.data
        `,
      ),
      Effect.mapError(storage),
    );

  const dropRun = (taskId: BoardTaskId) =>
    sql`DELETE FROM board_runs WHERE task_id = ${taskId}`.pipe(Effect.mapError(storage));

  for (const run of yield* allRuns.pipe(Effect.orElseSucceed((): ReadonlyArray<BoardRun> => []))) {
    if (ACTIVE.has(run.state) && run.threadId) followed.add(run.threadId);
  }

  const detailOrNull = (boardId: BoardId) =>
    session("board")
      .get({ boardId })
      .pipe(
        Effect.catchIf(
          (error) => isBoardError(error) && error.reason === "not-found",
          () => Effect.succeed(null),
        ),
      );

  /** Stores a run's new state on both the run row and the task card. */
  const settle = Effect.fn("BoardExecutionService.settle")(function* (
    run: BoardRun,
    observed: {
      readonly runId?: RunId;
      readonly branch?: string;
      readonly worktreePath?: string;
      readonly pullRequests?: ReadonlyArray<string>;
      readonly commits?: ReadonlyArray<string>;
    } = {},
  ) {
    yield* saveRun(run);
    yield* session(run.actor).recordExecution({
      boardId: run.boardId,
      taskId: run.taskId,
      state: run.state,
      ...(run.threadId ? { threadId: run.threadId } : {}),
      ...(run.error === undefined ? {} : { error: run.error }),
      ...observed,
    });
  });

  const messageIdOf = (run: BoardRun) =>
    MessageId.make(`board-run-message:${run.taskId}:${run.attempt}`);

  /** Commits only this branch has. A failure to read them never holds a run back. */
  const branchCommits = (cwd: string, branch: string) =>
    git
      .execute({
        operation: "BoardExecutionService.branchCommits",
        cwd,
        args: [
          "log",
          "--format=%H",
          "--max-count=100",
          "HEAD",
          "--not",
          `--exclude=${branch}`,
          "--branches",
          "--remotes",
        ],
      })
      .pipe(
        Effect.map((result) => result.stdout.split("\n").filter(Boolean)),
        Effect.orElseSucceed((): ReadonlyArray<string> => []),
      );

  /** Reads what the run's thread is doing now. */
  const observe = Effect.fn("BoardExecutionService.observe")(function* (
    run: BoardRun,
    threadId: ThreadId,
  ) {
    const { error: _, ...base } = run;
    const shell = yield* threads.getThreadShell(threadId).pipe(Effect.mapError(storage));
    if (shell === null) {
      return yield* settle({ ...base, state: "failed", error: "The thread was deleted." });
    }
    // A thread of its own is the run. In a shared thread only the sent message's turn is.
    let status: string = shell.status;
    let runId = shell.latestRunId;
    if (run.config.threadId) {
      const {
        runs: [own],
      } = yield* threads
        .getProjectThreadRecords({ projectId: shell.projectId, threadId }, ["runs"], {
          runForMessageId: messageIdOf(run),
        })
        .pipe(Effect.mapError(storage));
      status = own?.status ?? "queued";
      runId = own?.id ?? null;
    }
    const request = shell.pendingRuntimeRequest;
    let state: ExecutionState;
    let error: string | undefined;
    switch (status) {
      case "idle":
      case "preparing":
      case "queued":
      case "starting":
        state = "queued";
        break;
      case "running":
      case "waiting":
        state =
          !request || request.blocking === false
            ? "running"
            : request.kind === "user_input"
              ? "waiting-input"
              : "waiting-approval";
        break;
      case "completed":
        state = backgroundWorkHoldsCompletion(shell.pendingBackgroundTasks ?? [])
          ? "running"
          : "awaiting-review";
        break;
      case "failed":
        state = "failed";
        error = shell.lastError ?? "The agent run failed.";
        break;
      default:
        state = "cancelled";
    }
    // In place, the branch holds other people's work too.
    const commits =
      !run.inPlace && !ACTIVE.has(state) && shell.worktreePath && shell.branch
        ? yield* branchCommits(shell.worktreePath, shell.branch)
        : [];
    yield* settle(
      { ...base, state, ...(error === undefined ? {} : { error }) },
      {
        ...(runId ? { runId } : {}),
        ...(shell.branch ? { branch: shell.branch } : {}),
        ...(shell.worktreePath ? { worktreePath: shell.worktreePath } : {}),
        pullRequests: (shell.pullRequests ?? []).map((pr) => pr.url),
        commits,
      },
    );
  });

  /** Creates the thread, or sends to the chosen one. Command ids make a retry after a crash safe. */
  const start = Effect.fn("BoardExecutionService.start")(function* (
    run: BoardRun,
    detail: BoardDetail,
    task: BoardTask,
    inPlace: boolean,
  ) {
    const { config, projectId } = run;
    const commandId = CommandId.make(`board-run:${run.taskId}:${run.attempt}`);
    const messageId = messageIdOf(run);
    const text = boardRunPrompt(detail, task, config.instructions);
    const dispatch = Effect.gen(function* () {
      if (config.threadId) {
        followed.add(config.threadId);
        yield* threads.sendToThread({
          projectId,
          commandId,
          threadId: config.threadId,
          messageId,
          text,
          attachments: [],
          modelSelection: config.modelSelection,
          mode: "queue",
          createdBy: "user",
          creationSource: "server",
        });
        return config.threadId;
      }
      const launched = yield* launcher.launch({
        commandId,
        projectId,
        title: task.title,
        titleRenamed: true,
        modelSelection: config.modelSelection,
        runtimeMode: config.runtimeMode,
        interactionMode: config.interactionMode,
        workspaceStrategy: inPlace
          ? { type: "root" }
          : {
              type: "worktree",
              baseRef: config.baseRef ?? "HEAD",
              ...(config.startFromOrigin === undefined
                ? {}
                : { startFromOrigin: config.startFromOrigin }),
            },
        initialMessage: { messageId, text, attachments: [] },
        createdBy: "user",
        creationSource: "server",
      });
      return launched.threadId;
    });
    const started = yield* dispatch.pipe(
      Effect.map((threadId) => ({ threadId })),
      Effect.catch((error) => Effect.succeed({ error: errorMessage(error) })),
    );
    if ("error" in started) {
      return yield* settle({ ...run, state: "failed", error: started.error });
    }
    followed.add(started.threadId);
    const next = { ...run, inPlace, threadId: started.threadId };
    yield* settle(next);
    yield* observe(next, started.threadId);
  });

  const advance = Effect.gen(function* () {
    let runs = (yield* allRuns).filter((run) => ACTIVE.has(run.state));
    followed.clear();
    for (const run of runs) if (run.threadId) followed.add(run.threadId);

    for (const run of runs) {
      const detail = yield* detailOrNull(run.boardId);
      if (!detail?.tasks.some((t) => t.id === run.taskId)) yield* dropRun(run.taskId);
      else if (run.threadId) yield* observe(run, run.threadId);
    }

    runs = (yield* allRuns).filter((run) => ACTIVE.has(run.state));
    for (const run of runs) {
      if (run.threadId) continue;
      const detail = yield* detailOrNull(run.boardId);
      const task = detail?.tasks.find((t) => t.id === run.taskId);
      if (!detail || !task) continue;
      const blockers = readiness(detail).find((r) => r.taskId === task.id)!.unresolved;
      if (blockers.length) {
        if (run.state !== "blocked-by-dependency")
          yield* settle({ ...run, state: "blocked-by-dependency" });
        continue;
      }
      const inPlace = !run.config.useWorktree || (yield* launcher.isNonGitProject(run.projectId));
      const live = (yield* allRuns).filter((other) => other.threadId && ACTIVE.has(other.state));
      const full = live.filter((other) => other.boardId === run.boardId).length >= run.maxParallel;
      // Two agents writing one checkout would overwrite each other.
      const sharedCheckout =
        inPlace && live.some((other) => other.inPlace && other.projectId === run.projectId);
      if (full || sharedCheckout) {
        if (run.state !== "queued") yield* settle({ ...run, state: "queued" });
        continue;
      }
      yield* start({ ...run, state: "queued" }, detail, task, inPlace);
    }
  });

  const tick = turn
    .withPermit(advance)
    .pipe(Effect.catchCause((cause) => Effect.logWarning("Could not advance board runs.", cause)));

  const enqueue = Effect.fn("BoardExecutionService.enqueue")(function* (
    actor: string,
    boardId: BoardId,
    config: BoardRunConfig,
    maxParallel: number,
    taskIds: ReadonlyArray<BoardTaskId> | undefined,
  ) {
    if (managedRuntimeModeDenial(policy.summary, config.runtimeMode) !== undefined)
      return yield* new BoardError({ reason: "run-not-allowed" });
    const detail = yield* session(actor).get({ boardId });
    const done = new Set(detail.board.columns.filter((c) => c.role === "done").map((c) => c.id));
    const ready = new Set(
      readiness(detail)
        .filter((r) => r.ready)
        .map((r) => r.taskId),
    );
    const selected =
      taskIds ??
      detail.tasks.filter((t) => ready.has(t.id) && t.executionState === "idle").map((t) => t.id);
    const existing = new Map((yield* allRuns).map((run) => [run.taskId, run]));
    const queued: BoardTaskId[] = [];
    const skipped: Array<BoardRunResult["skipped"][number]> = [];
    // A chosen thread runs in its own project, whatever the task says.
    let threadProjectId: ProjectId | undefined;
    if (config.threadId) {
      const shell = yield* threads.getThreadShell(config.threadId).pipe(Effect.mapError(storage));
      if (!shell) return yield* new BoardError({ reason: "not-found" });
      threadProjectId = shell.projectId;
    }
    for (const taskId of new Set(selected)) {
      const task = detail.tasks.find((t) => t.id === taskId);
      if (!task) return yield* new BoardError({ reason: "not-found" });
      const previous = existing.get(taskId);
      const projectId =
        threadProjectId ?? task.projectId ?? detail.board.projectId ?? config.projectId;
      if (previous && ACTIVE.has(previous.state))
        skipped.push({ taskId, reason: "already-running" });
      else if (done.has(task.columnId)) skipped.push({ taskId, reason: "completed" });
      else if (!projectId) skipped.push({ taskId, reason: "no-project" });
      else {
        yield* settle({
          boardId,
          taskId,
          actor,
          config,
          projectId,
          state: "queued",
          attempt: (previous?.attempt ?? 0) + 1,
          maxParallel,
        });
        queued.push(taskId);
      }
    }
    return { queued, skipped };
  });

  const cancel = Effect.fn("BoardExecutionService.cancel")(function* (
    actor: string,
    { boardId, taskId }: BoardExecutionInput<"cancelRun">,
  ) {
    const run = (yield* allRuns).find((r) => r.taskId === taskId && r.boardId === boardId);
    if (!run || !ACTIVE.has(run.state)) return { queued: [], skipped: [] };
    if (run.threadId) {
      const cancelCommandId = CommandId.make(`board-cancel:${taskId}:${run.attempt}`);
      // In a shared thread, stop only this task's turn, never someone else's.
      let threadDeleted = false;
      const own = run.config.threadId
        ? yield* threads
            .getProjectThreadRecords(
              { projectId: run.projectId, threadId: run.threadId },
              ["runs"],
              { runForMessageId: messageIdOf(run) },
            )
            .pipe(
              Effect.map((records) => records.runs[0]),
              Effect.catchIf(isThreadNotFound, () => {
                threadDeleted = true;
                return Effect.undefined;
              }),
              Effect.mapError(storage),
            )
        : undefined;
      if (!threadDeleted && (!run.config.threadId || own)) {
        yield* threads
          .interruptThread({
            projectId: run.projectId,
            commandId: cancelCommandId,
            threadId: run.threadId,
            ...(own ? { runId: own.id } : {}),
            reason: "Cancelled from the board.",
          })
          .pipe(
            Effect.catchIf(isThreadNotFound, () => {
              threadDeleted = true;
              return Effect.void;
            }),
            Effect.mapError(storage),
          );
      }
      if (!threadDeleted && !run.config.threadId) {
        yield* threads
          .stopDelegatedTasks({
            threadId: run.threadId,
            commandId: cancelCommandId,
            reason: "Cancelled from the board.",
          })
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning("Could not stop delegated tasks for cancelled board run.", {
                boardId,
                taskId,
                threadId: run.threadId,
                error,
              }),
            ),
          );
      }
    }
    yield* settle({ ...run, actor, state: "cancelled" });
    return { queued: [], skipped: [] };
  });

  /** Runs a command in turn, then starts or follows whatever it changed. */
  const command = <A, E>(program: Effect.Effect<A, E>) =>
    turn.withPermit(program).pipe(Effect.tap(() => tick));

  const service = BoardExecutionService.of({
    tick,
    runTask: Effect.fn("BoardExecutionService.runTask")(function* (actor, input) {
      return yield* command(
        enqueue(actor, input.boardId, input.config, DEFAULT_PARALLEL, [input.taskId]),
      );
    }),
    runReady: Effect.fn("BoardExecutionService.runReady")(function* (actor, input) {
      const { boardId, config, taskIds, maxParallel = DEFAULT_PARALLEL } = input;
      return yield* command(enqueue(actor, boardId, config, maxParallel, taskIds));
    }),
    cancelRun: Effect.fn("BoardExecutionService.cancelRun")(function* (actor, input) {
      return yield* command(cancel(actor, input));
    }),
  });

  return {
    service,
    isFollowed: (threadId: ThreadId) => followed.has(threadId),
  };
});

export const make = makeWithFollower.pipe(Effect.map(({ service }) => service));

export const layer = Layer.effect(
  BoardExecutionService,
  Effect.gen(function* () {
    const { service, isFollowed } = yield* makeWithFollower;
    const boards = yield* BoardService.BoardService;
    const threads = yield* ThreadManagementService.ThreadManagementService;
    const threadChanges = threads.streamDomainEvents.pipe(
      Stream.filter((event) => {
        if (!isFollowed(event.threadId)) return false;
        if (RELEVANT_EVENTS.has(event.type)) return true;
        if (event.type === "turn-item.updated") {
          return turnItemUpdateCanEndBackgroundWork(event.payload);
        }
        if (event.type === "subagent.updated") {
          return !isOrchestrationV2WorkActive(event.payload.status);
        }
        return false;
      }),
    );
    // Board changes matter too: moving a dependency to Done unblocks what waits on it.
    const boardChanges = boards
      .forSession({ sessionId: AuthSessionId.make("board-execution"), subject: "board" })
      .subscribe();
    yield* forkParked(
      Stream.merge(boardChanges, threadChanges).pipe(
        // Ticks read current state, so a burst only needs one more pass.
        Stream.buffer({ capacity: 1, strategy: "sliding" }),
        Stream.runForEach(() => service.tick),
        Effect.catchCause((cause) => Effect.logWarning("Board run follower stopped.", cause)),
      ),
    );
    return service;
  }),
);
