import {
  BoardActivityId,
  BoardColumnId,
  BoardError,
  BoardFieldId,
  BoardFilterId,
  BoardTemplateId,
  BoardFailure,
  BoardVersionConflict,
  type AuthSessionId,
  type BoardChange,
  type BoardDetail,
  type BoardId,
  type BoardInput,
  type BoardInputs,
  type BoardResult,
  type BoardTask,
  type BoardTaskId,
  type ExecutionState,
  type RunId,
  type ThreadId,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Struct from "effect/Struct";
import * as Repository from "./BoardRepository.ts";
import {
  BoardEditor,
  createBoard,
  duplicateBoard,
  insertionOrder,
  newTask,
  readiness,
  requireItem,
  validate,
} from "./BoardEditor.ts";

type Session = { readonly sessionId: AuthSessionId; readonly subject: string };
type Operations = {
  readonly [K in Exclude<keyof typeof BoardInputs, "subscribe">]: (
    input: BoardInput<K>,
  ) => Effect.Effect<BoardResult<K>, BoardFailure>;
} & {
  readonly subscribe: () => Stream.Stream<BoardChange>;
  /** Saves an already-built board in one transaction. Server-side only, not an RPC. */
  readonly importBoard: <E = never>(
    detail: BoardDetail,
    afterSave?: Effect.Effect<void, E>,
  ) => Effect.Effect<BoardResult<"create">, BoardFailure>;
  /**
   * Writes what an agent run did to a task. Server-side only, not an RPC. It takes no
   * version, and is allowed on read-only boards, where it never moves the card.
   */
  readonly recordExecution: (input: ExecutionRecord) => Effect.Effect<void, BoardFailure>;
};

export type ExecutionRecord = {
  readonly boardId: BoardId;
  readonly taskId: BoardTaskId;
  readonly state: ExecutionState;
  readonly threadId?: ThreadId;
  readonly runId?: RunId;
  readonly error?: string;
  readonly branch?: string;
  readonly worktreePath?: string;
  readonly pullRequests?: ReadonlyArray<string>;
  readonly commits?: ReadonlyArray<string>;
};

export class BoardService extends Context.Service<
  BoardService,
  {
    readonly forSession: (session: Session) => Operations;
    /** Publishes the board refresh event after server-side background/sync writes. */
    readonly notifyChange: () => Effect.Effect<void>;
  }
>()("t3/vanator/boards/BoardService") {}

const isBoardFailure = Schema.is(BoardFailure);
const isBoardError = Schema.is(BoardError);
const isVersionConflict = Schema.is(BoardVersionConflict);
function mapFailure(error: unknown): BoardFailure {
  if (isBoardFailure(error)) return error;
  return new BoardError({ reason: "storage" });
}
function domain<T>(run: () => T) {
  return Effect.try({
    try: run,
    catch: (error) => {
      if (isBoardError(error)) return error;
      throw error;
    },
  });
}

function replace<T extends { readonly id: string }>(
  items: ReadonlyArray<T>,
  id: string | undefined,
  item: T,
) {
  if (!id) return [...items, item];
  requireItem(items, id);
  return items.map((current) => (current.id === id ? item : current));
}

/** The task as a run leaves it, or null when it already says all of that. */
function executionUpdate(task: BoardTask, input: ExecutionRecord): BoardTask | null {
  const { threadIds, commits, pullRequests } = task.links;
  const links = {
    ...task.links,
    threadIds:
      input.threadId && !threadIds.includes(input.threadId)
        ? [...threadIds, input.threadId]
        : threadIds,
    ...(input.branch ? { branch: input.branch } : {}),
    ...(input.worktreePath ? { worktreePath: input.worktreePath } : {}),
    pullRequests: Array.from(new Set([...pullRequests, ...(input.pullRequests ?? [])])),
    commits: Array.from(new Set([...commits, ...(input.commits ?? [])])),
  };
  const same =
    task.executionState === input.state &&
    task.lastError === input.error &&
    (!input.threadId || task.lastThreadId === input.threadId) &&
    (!input.runId || task.lastRunId === input.runId) &&
    links.threadIds === threadIds &&
    links.branch === task.links.branch &&
    links.worktreePath === task.links.worktreePath &&
    links.pullRequests.length === pullRequests.length &&
    links.commits.length === commits.length;
  if (same) return null;
  // A run that reports no error clears the last one.
  return {
    ...Struct.omit(task, ["lastError"]),
    executionState: input.state,
    links,
    ...(input.error === undefined ? {} : { lastError: input.error }),
    ...(input.threadId ? { lastThreadId: input.threadId } : {}),
    ...(input.runId ? { lastRunId: input.runId } : {}),
  };
}

const make = Effect.gen(function* () {
  const repo = yield* Repository.make;
  const changes = yield* PubSub.sliding<BoardChange>(1);
  const signal: BoardChange = { kind: "refresh" };
  // A single pending invalidation covers every board, including both sides of a transfer.
  const subscribe = () =>
    Stream.unwrap(
      Effect.gen(function* () {
        const subscription = yield* PubSub.subscribe(changes);
        return Stream.concat(Stream.make(signal), Stream.fromSubscription(subscription));
      }),
    );
  const commit = <A, E>(program: Effect.Effect<A, E>) =>
    repo.sql.withTransaction(program).pipe(
      Effect.mapError(mapFailure),
      Effect.tap(() => PubSub.publish(changes, signal)),
    );

  const forSession = ({ sessionId: session, subject }: Session): Operations => {
    const log = Effect.fn("BoardService.log")(function* (editor: BoardEditor, text?: string) {
      for (const [taskId, kind] of editor.events) {
        yield* repo.append({
          id: BoardActivityId.make(SecureRandom.uuidV4Unsafe()),
          boardId: editor.board.id,
          taskId,
          kind,
          actor: subject,
          createdAt: editor.now,
          ...(text === undefined ? {} : { text }),
        });
      }
    });
    const saveNew = Effect.fn("BoardService.saveNew")(function* (detail: BoardDetail) {
      yield* domain(() => validate(detail));
      yield* repo.save(undefined, detail);
      return { board: detail.board, taskIds: detail.tasks.map((t) => t.id) };
    });
    const edit = Effect.fn("BoardService.edit")(function* (
      input: BoardInput<"delete">,
      operation: (editor: BoardEditor) => void,
      destructive = false,
      text?: string,
    ) {
      const original = yield* repo.get(input.boardId, input.version);
      if (original.board.source === "github-readonly")
        return yield* new BoardError({ reason: "read-only" });
      const editor = new BoardEditor(original, DateTime.formatIso(yield* DateTime.now));
      yield* domain(() => {
        operation(editor);
        validate(editor);
      });
      if (destructive) yield* repo.journal(session, original, false);
      yield* repo.save(original, editor);
      yield* log(editor, text);
      return { board: editor.board, taskIds: Array.from(editor.events.keys()) };
    }, commit);

    const transfer = Effect.fn("BoardService.transfer")(function* (
      input: BoardInput<"copyTask">,
      copy: boolean,
    ) {
      const { boardId, version, destinationBoardId, destinationVersion } = input;
      const source = yield* repo.get(boardId, version);
      if (boardId === destinationBoardId)
        return yield* new BoardError({ reason: "invalid-position" });
      const target = yield* repo.get(destinationBoardId, destinationVersion);
      if (
        target.board.source === "github-readonly" ||
        (!copy && source.board.source === "github-readonly")
      )
        return yield* new BoardError({ reason: "read-only" });
      const now = DateTime.formatIso(yield* DateTime.now);
      const destination = new BoardEditor(target, now);
      const taskId = yield* domain(() => {
        const id = destination.receive(source, input, copy);
        validate(destination);
        return id;
      });
      let board = source.board;
      if (!copy) {
        const editor = new BoardEditor(source, now);
        yield* domain(() => editor.remove([input.taskId]));
        editor.events.delete(input.taskId);
        yield* repo.transferActivity(boardId, destinationBoardId, taskId);
        yield* repo.journal(session, source, false, target);
        yield* repo.save(source, editor);
        yield* log(editor);
        board = editor.board;
      }
      yield* repo.save(target, destination);
      yield* log(destination);
      return { board, taskIds: [taskId], destination: destination.board };
    }, commit);

    const dependency = (input: BoardInput<"addDependency">, add: boolean) =>
      edit(
        input,
        (editor) => {
          const task = requireItem(editor.tasks, input.taskId);
          requireItem(editor.tasks, input.blockedByTaskId);
          const deps = new Set(task.blockedByTaskIds);
          if (add) deps.add(input.blockedByTaskId);
          else deps.delete(input.blockedByTaskId);
          editor.change([task.id], { blockedByTaskIds: Array.from(deps) }, "dependency");
        },
        !add,
      );

    return {
      subscribe,
      list: Effect.fn("BoardService.list")(function* (input) {
        return yield* repo.list(input.includeArchived ?? false).pipe(Effect.mapError(mapFailure));
      }),
      get: Effect.fn("BoardService.get")(function* (input) {
        return yield* repo.get(input.boardId).pipe(Effect.mapError(mapFailure));
      }),
      activity: Effect.fn("BoardService.activity")(function* (input) {
        return yield* repo.activity(input.boardId, input.taskId).pipe(Effect.mapError(mapFailure));
      }),
      readiness: Effect.fn("BoardService.readiness")(function* (input) {
        return readiness(yield* repo.get(input.boardId).pipe(Effect.mapError(mapFailure)));
      }),
      create: Effect.fn("BoardService.create")(function* (input: BoardInput<"create">) {
        return yield* saveNew(createBoard(input, DateTime.formatIso(yield* DateTime.now)));
      }, commit),
      importBoard: Effect.fn("BoardService.importBoard")(function* <E = never>(
        detail: BoardDetail,
        afterSave?: Effect.Effect<void, E>,
      ) {
        const result = yield* saveNew(detail);
        for (const task of detail.tasks) {
          yield* repo.append({
            id: BoardActivityId.make(SecureRandom.uuidV4Unsafe()),
            boardId: detail.board.id,
            taskId: task.id,
            kind: "created",
            actor: subject,
            createdAt: task.createdAt,
          });
        }
        if (afterSave) yield* afterSave;
        return result;
      }, commit),
      recordExecution: Effect.fn("BoardService.recordExecution")(
        function* (input: ExecutionRecord) {
          const original = yield* repo.get(input.boardId).pipe(Effect.mapError(mapFailure));
          const task = original.tasks.find((t) => t.id === input.taskId);
          if (!task) return yield* new BoardError({ reason: "not-found" });
          const next = executionUpdate(task, input);
          // Nothing to say means no version bump, so people editing are not disturbed.
          if (!next) return;
          const stateChanged = input.state !== task.executionState;
          const editor = new BoardEditor(original, DateTime.formatIso(yield* DateTime.now));
          const target = original.board.executionMapping[input.state];
          const targetColumn = target
            ? original.board.columns.find((column) => column.id === target)
            : undefined;
          yield* domain(() => {
            // Only a change of state moves the card, so a person can move it back.
            // Agent runs never auto-move a task into a Done column.
            if (
              original.board.source !== "github-readonly" &&
              stateChanged &&
              target &&
              targetColumn &&
              targetColumn.role !== "done" &&
              target !== task.columnId
            )
              editor.move([task.id], target);
            editor.tasks = editor.tasks.map((t) =>
              t.id === task.id
                ? {
                    ...next,
                    columnId: t.columnId,
                    order: t.order,
                    version: task.version + 1,
                    updatedAt: editor.now,
                  }
                : t,
            );
            editor.events.set(task.id, "updated");
          });
          yield* commit(
            Effect.gen(function* () {
              yield* repo.get(input.boardId, original.board.version);
              yield* repo.save(original, editor);
              yield* log(editor, stateChanged ? `Agent run: ${input.state}` : undefined);
            }),
          );
        },
        Effect.retry({ times: 3, while: isVersionConflict }),
      ),
      duplicate: Effect.fn("BoardService.duplicate")(function* (input: BoardInput<"duplicate">) {
        const original = yield* repo.get(input.boardId, input.version);
        const now = DateTime.formatIso(yield* DateTime.now);
        return yield* saveNew(yield* domain(() => duplicateBoard(original, input.name, now)));
      }, commit),
      update: (input) =>
        edit(input, (editor) => {
          editor.board = { ...editor.board, ...input.patch };
        }),
      archive: (input) =>
        edit(
          input,
          (editor) => {
            editor.board = { ...editor.board, archivedAt: input.archived ? editor.now : null };
          },
          input.archived,
        ),
      delete: Effect.fn("BoardService.delete")(function* (input: BoardInput<"delete">) {
        const original = yield* repo.get(input.boardId, input.version);
        yield* repo.journal(session, original, true);
        yield* repo.remove(input.boardId);
        return { boardId: input.boardId };
      }, commit),
      createColumn: (input) =>
        edit(input, (editor) => {
          const { version: _, beforeColumnId, ...values } = input;
          editor.columns([
            ...editor.board.columns,
            {
              color: "#64748b",
              wipLimit: null,
              collapsed: false,
              role: "custom",
              ...values,
              id: BoardColumnId.make(SecureRandom.uuidV4Unsafe()),
              order: insertionOrder(editor.board.columns, beforeColumnId),
            },
          ]);
        }),
      updateColumn: (input) =>
        edit(input, (editor) => {
          const column = requireItem(editor.board.columns, input.columnId);
          editor.columns(replace(editor.board.columns, column.id, { ...column, ...input.patch }));
        }),
      reorderColumn: (input) =>
        edit(input, (editor) => {
          const column = requireItem(editor.board.columns, input.columnId);
          const others = editor.board.columns.filter((c) => c.id !== column.id);
          editor.columns([
            ...others,
            { ...column, order: insertionOrder(others, input.beforeColumnId) },
          ]);
        }),
      deleteColumn: (input) =>
        edit(
          input,
          (editor) => {
            const { columns, executionMapping } = editor.board;
            requireItem(columns, input.columnId);
            if (columns.length === 1) throw new BoardError({ reason: "last-column" });
            const ids = editor.tasks.filter((t) => t.columnId === input.columnId).map((t) => t.id);
            if (ids.length) {
              if (!input.moveToColumnId || input.moveToColumnId === input.columnId)
                throw new BoardError({ reason: "column-not-empty" });
              editor.move(ids, input.moveToColumnId);
            }
            editor.columns(columns.filter((c) => c.id !== input.columnId));
            editor.board = {
              ...editor.board,
              executionMapping: Object.fromEntries(
                Object.entries(executionMapping).filter(([, value]) => value !== input.columnId),
              ),
            };
          },
          true,
        ),
      createTask: (input) =>
        edit(input, (editor) => {
          const {
            boardId: _,
            version: _version,
            columnId,
            beforeTaskId,
            parentTaskId,
            ...draft
          } = input;
          editor.add(
            newTask(draft, columnId, parentTaskId ?? null, editor, beforeTaskId),
            "created",
          );
        }),
      updateTask: (input) => edit(input, (editor) => editor.change([input.taskId], input.patch)),
      moveTask: (input) =>
        edit(input, (editor) => editor.move([input.taskId], input.columnId, input.beforeTaskId)),
      deleteTask: (input) => edit(input, (editor) => editor.remove([input.taskId]), true),
      bulkTasks: (input) =>
        edit(
          input,
          (editor) => {
            const { action, taskIds } = input;
            switch (action.kind) {
              case "delete":
                editor.remove(taskIds);
                break;
              case "move":
                editor.move(taskIds, action.columnId, action.beforeTaskId);
                break;
              case "update":
                editor.change(taskIds, action.patch);
                break;
            }
          },
          true,
        ),
      copyTask: (input) => transfer(input, true),
      transferTask: (input) => transfer(input, false),
      addDependency: (input) => dependency(input, true),
      removeDependency: (input) => dependency(input, false),
      saveTemplate: (input) =>
        edit(input, (editor) => {
          editor.templates = replace(editor.templates, input.id, {
            id: input.id ?? BoardTemplateId.make(SecureRandom.uuidV4Unsafe()),
            boardId: input.boardId,
            name: input.name,
            task: input.task,
          });
        }),
      deleteTemplate: (input) =>
        edit(
          input,
          (editor) => {
            requireItem(editor.templates, input.id);
            editor.templates = editor.templates.filter((t) => t.id !== input.id);
          },
          true,
        ),
      saveFilter: (input) =>
        edit(input, (editor) => {
          editor.savedFilters = replace(editor.savedFilters, input.id, {
            id: input.id ?? BoardFilterId.make(SecureRandom.uuidV4Unsafe()),
            boardId: input.boardId,
            name: input.name,
            prefs: input.prefs,
          });
        }),
      deleteFilter: (input) =>
        edit(
          input,
          (editor) => {
            requireItem(editor.savedFilters, input.id);
            editor.savedFilters = editor.savedFilters.filter((f) => f.id !== input.id);
          },
          true,
        ),
      saveField: (input) =>
        edit(input, (editor) => {
          editor.customFields = replace(editor.customFields, input.id, {
            ...Struct.omit(input, ["version"]),
            id: input.id ?? BoardFieldId.make(SecureRandom.uuidV4Unsafe()),
          });
        }),
      deleteField: (input) => edit(input, (editor) => editor.deleteField(input.id), true),
      comment: (input) =>
        edit(
          input,
          (editor) => {
            requireItem(editor.tasks, input.taskId);
            editor.events.set(input.taskId, "comment");
          },
          false,
          input.text,
        ),
      undo: Effect.fn("BoardService.undo")(function* (input: BoardInput<"undo">) {
        const [board, destination] = yield* repo.undo(
          session,
          input.boardId,
          DateTime.formatIso(yield* DateTime.now),
          subject,
        );
        if (!board) return yield* new BoardError({ reason: "no-undo" });
        return { board, taskIds: [], ...(destination ? { destination } : {}) };
      }, commit),
    };
  };
  const notifyChange = Effect.fn("BoardService.notifyChange")(function* () {
    yield* PubSub.publish(changes, signal);
  });

  return BoardService.of({ forSession, notifyChange });
});
export const layer = Layer.effect(BoardService, make);
