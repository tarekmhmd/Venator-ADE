import * as Schema from "effect/Schema";
import { PositiveInt, ProjectId, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { BoardId, BoardTaskId } from "./boards.ts";
import { ModelSelection } from "./modelSelection.ts";
import { ProviderInteractionMode, RuntimeMode } from "./providerPolicy.ts";

const runConfig = {
  modelSelection: ModelSelection,
  runtimeMode: RuntimeMode,
  interactionMode: ProviderInteractionMode,
  /** Give the task its own git worktree. Folders without git run in place. */
  useWorktree: Schema.Boolean,
  baseRef: Schema.optionalKey(TrimmedNonEmptyString),
  startFromOrigin: Schema.optionalKey(Schema.Boolean),
  /** Project to run in when neither the task nor its board names one. */
  projectId: Schema.optionalKey(ProjectId),
  instructions: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(20_000))),
};
export const BoardRunConfig = Schema.Struct({
  ...runConfig,
  /** Hand the task to an existing thread instead of starting a new one. */
  threadId: Schema.optionalKey(ThreadId),
});
export type BoardRunConfig = typeof BoardRunConfig.Type;

/** Agents only start when the caller says so; creating or importing tasks never does. */
const authorize = Schema.Literal(true);

export const BoardExecutionInputs = {
  runTask: Schema.Struct({
    boardId: BoardId,
    taskId: BoardTaskId,
    authorize,
    config: BoardRunConfig,
  }),
  runReady: Schema.Struct({
    boardId: BoardId,
    authorize,
    config: Schema.Struct(runConfig),
    /** Defaults to every ready, idle task on the board. */
    taskIds: Schema.optionalKey(Schema.Array(BoardTaskId)),
    maxParallel: Schema.optionalKey(PositiveInt),
  }),
  cancelRun: Schema.Struct({ boardId: BoardId, taskId: BoardTaskId }),
} as const;
export type BoardExecutionInput<K extends keyof typeof BoardExecutionInputs> =
  (typeof BoardExecutionInputs)[K]["Type"];

export const BoardRunResult = Schema.Struct({
  queued: Schema.Array(BoardTaskId),
  skipped: Schema.Array(
    Schema.Struct({
      taskId: BoardTaskId,
      reason: Schema.Literals(["already-running", "completed", "no-project"]),
    }),
  ),
});
export type BoardRunResult = typeof BoardRunResult.Type;
