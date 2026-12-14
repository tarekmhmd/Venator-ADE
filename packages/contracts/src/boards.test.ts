import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import { BoardFailure, BoardInputs, BoardTask, BoardVersionConflict, BoardId } from "./boards.ts";
import { CLIENT_GUARDED_RPC_SCOPES } from "./clientRpcPermissions.ts";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "./auth.ts";
import { WS_METHODS } from "./rpc.ts";

const taskWire = Schema.fromJsonString(BoardTask);
const encodeTask = Schema.encodeSync(taskWire);
const decodeTask = Schema.decodeUnknownSync(taskWire);
const decodePatch = Schema.decodeUnknownSync(BoardInputs.updateTask);
const encodeFailure = Schema.encodeSync(Schema.fromJsonString(BoardFailure));
const decodeFailure = Schema.decodeUnknownSync(Schema.fromJsonString(BoardFailure));
const boardId = BoardId.make("abae4461-5fdb-4090-8de2-cce685aee64e");
const taskId = "2dca1001-2db0-4920-a5de-d6cd73e4e6f8";

describe("Boards wire contracts", () => {
  it("preserves task links, execution and sync metadata but excludes server-owned fields from patches", () => {
    const task = decodeTask(`{
 "id":"${taskId}","boardId":"${boardId}","columnId":"689718e3-f1ca-4d42-b9d0-d053d651ae75","order":"05",
 "title":"Review","descriptionMd":"Body","labels":["docs"],"priority":"low","assigneeLogin":null,
 "assignedAgent":{"providerInstanceId":"provider-codex","model":"example","options":[]},
 "projectId":null,"repo":null,"startDate":null,"dueDate":null,"estimateMinutes":null,"parentTaskId":null,
 "checklist":[],"references":[{"kind":"file","value":"README.md"}],"customFields":{},"blockedByTaskIds":[],
 "links":{"threadIds":["thread-a"],"commits":["abc"],"pullRequests":[]},
 "executionState":"awaiting-review","lastThreadId":"thread-a","lastRunId":"run-a",
 "githubItemId":"item","githubNodeId":"node","remoteHash":"hash",
 "createdAt":"2026-01-01T00:00:00Z","updatedAt":"2026-01-01T00:00:00Z","version":2
 }`);
    expect(decodeTask(encodeTask(task))).toEqual(task);
    expect(
      decodePatch({
        boardId,
        taskId,
        version: 2,
        patch: {
          title: "Changed",
          executionState: "completed",
          githubItemId: "other",
          version: 99,
        },
      }).patch,
    ).toEqual({ title: "Changed" });
    expect(() => decodePatch({ boardId, taskId, patch: {} })).toThrow();
  });
  it("retains typed conflicts and separates observing from editing", () => {
    const error = new BoardVersionConflict({ boardId, expected: 2, actual: 3 });
    expect(decodeFailure(encodeFailure(error))).toMatchObject({
      _tag: "BoardVersionConflict",
      boardId,
      expected: 2,
      actual: 3,
    });
    expect(CLIENT_GUARDED_RPC_SCOPES[WS_METHODS.boardsSubscribe]).toBe(AuthOrchestrationReadScope);
    expect(CLIENT_GUARDED_RPC_SCOPES[WS_METHODS.boardsUndo]).toBe(AuthOrchestrationOperateScope);
  });
});
