import { describe, expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { AuthSessionId, type Board } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import { VanatorDatabase } from "../policy/VanatorStore.ts";
import { runVanatorMigrations } from "../policy/vanatorMigrations.ts";
import * as SqlClient from "effect/sql/SqlClient";
import * as BoardService from "./BoardService.ts";
import * as BoardTest from "./BoardService.testkit.ts";
import { orderBetween } from "./order.ts";

const session = { sessionId: AuthSessionId.make("boards-session"), subject: "owner" };
const service = Effect.map(BoardService.BoardService, (s) => s.forSession(session));
const ref = (board: Board) => ({ boardId: board.id, version: board.version });

describe("Boards", () => {
  it("maintains binary order through repeated inserts at either edge and in the same gap", () => {
    const keys = [orderBetween(null, null)];
    for (let i = 0; i < 120; i++) {
      keys.unshift(orderBetween(null, keys[0]!));
      keys.push(orderBetween(keys.at(-1)!, null));
      keys.splice(1, 0, orderBetween(keys[0]!, keys[1]!));
    }
    expect(keys).toEqual(Array.from(new Set(keys)).toSorted());
    expect(orderBetween("19", "2")).toBe("195");
    expect(() => orderBetween("2", "1")).toThrow(RangeError);
  });

  it.effect(
    "applies the Boards migration once and enforces board-local references and cascades",
    () =>
      Effect.gen(function* () {
        const sql = yield* VanatorDatabase;
        expect(
          yield* runVanatorMigrations().pipe(Effect.provideService(SqlClient.SqlClient, sql)),
        ).toEqual([]);
        const api = yield* service;
        const { board } = yield* api.create({ name: "Planning" });
        expect(board.columns.map((c) => c.name)).toEqual([
          "Backlog",
          "To Do",
          "In Progress",
          "In Review",
          "Blocked",
          "Done",
        ]);
        expect(board.executionMapping).toEqual({
          running: board.columns[2]!.id,
          "awaiting-review": board.columns[3]!.id,
        });
        const other = yield* api.create({ name: "Other" });
        yield* Effect.flip(
          sql`INSERT INTO board_tasks(id,board_id,column_id,position,version,data) VALUES('bad',${other.board.id},${board.columns[0]!.id},'1',1,'{}')`,
        );
        const created = yield* api.createTask({
          ...ref(board),
          columnId: board.columns[0]!.id,
          title: "First",
        });
        yield* api.delete(ref(created.board));
        expect(yield* sql`SELECT * FROM board_tasks`).toEqual([]);
        expect(yield* sql`SELECT * FROM board_columns WHERE board_id=${board.id}`).toEqual([]);
        expect(yield* sql`PRAGMA foreign_key_check`).toEqual([]);
      }).pipe(Effect.provide(BoardTest.layer)),
  );

  it.effect("orders columns and tasks, rejects partial moves, and restores a removed column", () =>
    Effect.gen(function* () {
      const api = yield* service;
      const { board } = yield* api.create({ name: "Backlog" });
      const first = board.columns[0]!.id;
      const column = yield* api.createColumn({
        ...ref(board),
        name: "Extra",
        beforeColumnId: first,
      });
      const columnId = column.board.columns[0]!.id;
      const reordered = yield* api.reorderColumn({ ...ref(column.board), columnId });
      expect(reordered.board.columns.at(-1)!.name).toBe("Extra");
      const renamed = yield* api.updateColumn({
        ...ref(reordered.board),
        columnId,
        patch: { name: "QA", wipLimit: 2 },
      });
      const a = yield* api.createTask({ ...ref(renamed.board), columnId, title: "A" });
      const b = yield* api.createTask({
        ...ref(a.board),
        columnId,
        title: "B",
        beforeTaskId: a.taskIds[0]!,
      });
      const boardId = board.id;
      expect((yield* api.get({ boardId })).tasks.map((t) => t.title)).toEqual(["B", "A"]);
      const moved = yield* api.bulkTasks({
        ...ref(b.board),
        taskIds: [a.taskIds[0]!, b.taskIds[0]!],
        action: { kind: "move", columnId },
      });
      expect((yield* api.get({ boardId })).tasks.map((t) => t.title)).toEqual(["A", "B"]);
      expect(yield* Effect.flip(api.deleteColumn({ ...ref(moved.board), columnId }))).toMatchObject(
        { reason: "column-not-empty" },
      );
      yield* api.deleteColumn({ ...ref(moved.board), columnId, moveToColumnId: first });
      expect((yield* api.get({ boardId })).tasks.every((t) => t.columnId === first)).toBe(true);
      yield* api.undo({ boardId });
      const restored = yield* api.get({ boardId });
      expect(restored.board.columns.at(-1)).toMatchObject({ name: "QA", wipLimit: 2 });
      expect(restored.tasks.every((t) => t.columnId === columnId)).toBe(true);
    }).pipe(Effect.provide(BoardTest.layer)),
  );

  it.effect(
    "rejects indirect dependency and parent cycles and resolves blockers only by column role",
    () =>
      Effect.gen(function* () {
        const api = yield* service;
        const { board } = yield* api.create({ name: "Dependencies" });
        const boardId = board.id;
        const columnId = board.columns[0]!.id;
        const a = yield* api.createTask({ ...ref(board), columnId, title: "A" });
        const b = yield* api.createTask({
          ...ref(a.board),
          columnId,
          title: "B",
          parentTaskId: a.taskIds[0]!,
        });
        const c = yield* api.createTask({ ...ref(b.board), columnId, title: "C" });
        const [one, two, three] = [a.taskIds[0]!, b.taskIds[0]!, c.taskIds[0]!] as const;
        expect(
          yield* Effect.flip(
            api.updateTask({ ...ref(c.board), taskId: one, patch: { parentTaskId: two } }),
          ),
        ).toMatchObject({ reason: "cycle" });
        const ab = yield* api.addDependency({ ...ref(c.board), taskId: one, blockedByTaskId: two });
        const bc = yield* api.addDependency({
          ...ref(ab.board),
          taskId: two,
          blockedByTaskId: three,
        });
        expect(
          yield* Effect.flip(
            api.addDependency({ ...ref(bc.board), taskId: three, blockedByTaskId: one }),
          ),
        ).toMatchObject({ reason: "cycle" });
        expect(
          (yield* api.readiness({ boardId })).filter((t) => t.ready).map((t) => t.taskId),
        ).toEqual([three]);
        const moved = yield* api.moveTask({
          ...ref(bc.board),
          taskId: three,
          columnId: board.columns[5]!.id,
        });
        expect(
          (yield* api.readiness({ boardId })).filter((t) => t.ready).map((t) => t.taskId),
        ).toEqual([two]);
        const copy = yield* api.duplicate({ ...ref(moved.board), name: "Copy" });
        const detail = yield* api.get({ boardId: copy.board.id });
        const child = detail.tasks.find((t) => t.title === "B")!;
        expect(child.parentTaskId).toBe(detail.tasks.find((t) => t.title === "A")!.id);
        expect(child.blockedByTaskIds).toEqual([detail.tasks.find((t) => t.title === "C")!.id]);
        expect(detail.tasks.every((t) => t.executionState === "idle")).toBe(true);
        const removed = yield* api.removeDependency({
          ...ref(moved.board),
          taskId: one,
          blockedByTaskId: two,
        });
        yield* api.deleteTask({ ...ref(removed.board), taskId: one });
        expect(
          (yield* api.get({ boardId })).tasks.find((t) => t.id === two)!.parentTaskId,
        ).toBeNull();
        yield* api.undo({ boardId });
        const restored = yield* api.get({ boardId });
        expect(restored.tasks.find((t) => t.id === two)!.parentTaskId).toBe(one);
        expect((yield* api.activity({ boardId, taskId: one })).at(-1)?.kind).toBe("restored");
        const changed = yield* api.updateTask({
          ...ref(restored.board),
          taskId: one,
          patch: { priority: "high", title: "Updated" },
        });
        expect((yield* api.get({ boardId })).tasks.find((t) => t.id === one)).toMatchObject({
          priority: "high",
          title: "Updated",
        });
        yield* api.bulkTasks({
          ...ref(changed.board),
          taskIds: [one, three],
          action: { kind: "delete" },
        });
        expect((yield* api.get({ boardId })).tasks).toMatchObject([
          { id: two, blockedByTaskIds: [], parentTaskId: null },
        ]);
      }).pipe(Effect.provide(BoardTest.layer)),
  );

  it.effect(
    "allows one concurrent writer, isolates undo per session and rejects undo over newer work",
    () =>
      Effect.gen(function* () {
        const api = yield* service;
        const other = (yield* BoardService.BoardService).forSession({
          ...session,
          sessionId: AuthSessionId.make("other"),
        });
        const { board } = yield* api.create({ name: "Shared" });
        const boardId = board.id;
        const results = yield* Effect.forEach(
          [api, other],
          (client, i) =>
            Effect.result(client.update({ ...ref(board), patch: { name: "Name " + i } })),
          { concurrency: "unbounded" },
        );
        expect(results.map((r) => r._tag).toSorted()).toEqual(["Failure", "Success"]);
        const current = (yield* api.get({ boardId })).board;
        expect(current.version).toBe(2);
        const archive = yield* api.archive({ ...ref(current), archived: true });
        expect(yield* api.list({})).toEqual([]);
        expect(yield* api.list({ includeArchived: true })).toEqual([archive.board]);
        expect(yield* Effect.flip(other.undo({ boardId }))).toMatchObject({ reason: "no-undo" });
        const renamed = yield* other.update({ ...ref(archive.board), patch: { name: "Newer" } });
        expect(yield* Effect.flip(api.undo({ boardId }))).toMatchObject({
          _tag: "BoardVersionConflict",
          actual: renamed.board.version,
        });
        expect((yield* api.get({ boardId })).board.name).toBe("Newer");
      }).pipe(Effect.provide(BoardTest.layer)),
  );

  it.effect("copies and transfers between boards atomically and undoes both sides once", () =>
    Effect.gen(function* () {
      const api = yield* service;
      const { board } = yield* api.create({ name: "Source" });
      const target = yield* api.create({ name: "Target" });
      const created = yield* api.createTask({
        ...ref(board),
        columnId: board.columns[0]!.id,
        title: "Transfer",
      });
      const taskId = created.taskIds[0]!;
      const comment = yield* api.comment({
        ...ref(created.board),
        taskId,
        text: "Moves with the task",
      });
      const input = {
        ...ref(comment.board),
        taskId,
        destinationBoardId: target.board.id,
        destinationVersion: target.board.version,
        columnId: target.board.columns[2]!.id,
      };
      const copied = yield* api.copyTask(input);
      expect(copied.taskIds[0]).not.toBe(taskId);
      expect(yield* Effect.flip(api.transferTask(input))).toMatchObject({
        _tag: "BoardVersionConflict",
      });
      const moved = yield* api.transferTask({
        ...input,
        destinationVersion: copied.destination!.version,
      });
      expect(moved.taskIds).toEqual([taskId]);
      expect(
        (yield* api.activity({ boardId: target.board.id, taskId })).map((e) => e.kind),
      ).toEqual(["created", "comment", "moved"]);
      const boardId = board.id;
      expect((yield* api.get({ boardId })).tasks).toEqual([]);
      expect((yield* api.get({ boardId: target.board.id })).tasks).toHaveLength(2);
      const undone = yield* api.undo({ boardId });
      expect((yield* api.get({ boardId })).tasks[0]!.id).toBe(taskId);
      expect((yield* api.activity({ boardId, taskId })).map((e) => e.kind)).toEqual([
        "created",
        "comment",
        "moved",
        "restored",
      ]);
      expect((yield* api.get({ boardId: target.board.id })).tasks.map((t) => t.id)).toEqual(
        copied.taskIds,
      );
      expect(yield* Effect.flip(api.undo({ boardId }))).toMatchObject({ reason: "no-undo" });
      const again = yield* api.transferTask({
        ...input,
        ...ref(undone.board),
        destinationVersion: undone.destination!.version,
      });
      yield* api.update({ ...ref(again.board), patch: { name: "New source" } });
      expect(yield* Effect.flip(api.undo({ boardId }))).toMatchObject({
        _tag: "BoardVersionConflict",
      });
      expect((yield* api.get({ boardId: target.board.id })).tasks).toHaveLength(2);
    }).pipe(Effect.provide(BoardTest.layer)),
  );

  it.effect(
    "persists fields, templates, filters and comments through board deletion, undo and reopen",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const filename = path.join(
          yield* fs.makeTempDirectoryScoped({ prefix: "boards-" }),
          "state.sqlite",
        );
        const { boardId, taskId } = yield* Effect.gen(function* () {
          const api = yield* service;
          const { board } = yield* api.create({ name: "Persist" });
          const boardId = board.id;
          const field = yield* api.saveField({
            ...ref(board),
            name: "Points",
            type: "number",
            options: [],
          });
          const fieldId = (yield* api.get({ boardId })).customFields[0]!.id;
          const task = { title: "Saved", customFields: { [fieldId]: 8 } };
          const template = yield* api.saveTemplate({ ...ref(field.board), name: "Story", task });
          const filter = yield* api.saveFilter({
            ...ref(template.board),
            name: "Urgent",
            prefs: { filters: { priority: "urgent" } },
          });
          const created = yield* api.createTask({
            ...ref(filter.board),
            columnId: board.columns[1]!.id,
            ...task,
          });
          const taskId = created.taskIds[0]!;
          const comment = yield* api.comment({ ...ref(created.board), taskId, text: "Keep me" });
          yield* api.delete(ref(comment.board));
          yield* api.undo({ boardId });
          return { boardId, taskId };
        }).pipe(Effect.provide(BoardTest.layerForFile(filename)), Effect.scoped);
        yield* Effect.gen(function* () {
          const api = yield* service;
          const detail = yield* api.get({ boardId });
          expect(detail.tasks[0]!.customFields[detail.customFields[0]!.id]).toBe(8);
          expect(detail.templates[0]!.task.title).toBe("Saved");
          expect(detail.savedFilters[0]!.prefs.filters).toEqual({ priority: "urgent" });
          expect((yield* api.activity({ boardId, taskId })).at(-1)).toMatchObject({
            kind: "comment",
            actor: "owner",
            text: "Keep me",
          });
        }).pipe(Effect.provide(BoardTest.layerForFile(filename)));
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("publishes a refresh to an already subscribed window after commit", () =>
    Effect.gen(function* () {
      const api = yield* service;
      const stream = yield* Stream.toPull(api.subscribe());
      yield* stream;
      yield* api.create({ name: "Published" });
      expect(yield* stream).toEqual([{ kind: "refresh" }]);
      expect(yield* api.list({})).toHaveLength(1);
    }).pipe(Effect.provide(BoardTest.layer)),
  );

  it.effect(
    "rejects executionMapping targets with role done and never auto-moves tasks into done",
    () =>
      Effect.gen(function* () {
        const sql = yield* VanatorDatabase;
        const api = yield* service;
        const { board } = yield* api.create({ name: "No Auto Done" });
        const todoColumn = board.columns.find((c) => c.role === "todo")!;
        const reviewColumn = board.columns.find((c) => c.role === "review")!;
        const doneColumn = board.columns.find((c) => c.role === "done")!;

        const badUpdate = yield* Effect.flip(
          api.update({
            ...ref(board),
            patch: { executionMapping: { "awaiting-review": doneColumn.id } },
          }),
        );
        expect(badUpdate).toMatchObject({ _tag: "BoardError", reason: "invalid-position" });

        const badRole = yield* Effect.flip(
          api.updateColumn({
            ...ref(board),
            columnId: reviewColumn.id,
            patch: { role: "done" },
          }),
        );
        expect(badRole).toMatchObject({ _tag: "BoardError", reason: "invalid-position" });

        const created = yield* api.createTask({
          ...ref(board),
          columnId: todoColumn.id,
          title: "Never auto-done",
        });
        const taskId = created.taskIds[0]!;

        // Simulate a legacy row whose executionMapping points to a done column.
        yield* sql`
          UPDATE boards
          SET data = json_set(data, '$.executionMapping."awaiting-review"', ${doneColumn.id})
          WHERE id = ${board.id}
        `;
        yield* api.recordExecution({
          boardId: board.id,
          taskId,
          state: "awaiting-review",
        });
        const detail = yield* api.get({ boardId: board.id });
        const task = detail.tasks.find((t) => t.id === taskId)!;
        expect(task.executionState).toBe("awaiting-review");
        expect(task.columnId).toBe(todoColumn.id);
      }).pipe(Effect.provide(BoardTest.layer)),
  );
});
