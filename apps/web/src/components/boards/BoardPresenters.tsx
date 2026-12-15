import type {
  BoardActivity,
  BoardColumn,
  BoardPriority,
  EnvironmentId,
  ExecutionState,
  ThreadId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import {
  AlertCircleIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BotIcon,
  CircleDashedIcon,
  ExternalLinkIcon,
  FlameIcon,
  GitBranchIcon,
  LockIcon,
  MessageSquareIcon,
  MinusIcon,
  RefreshCwIcon,
} from "lucide-react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type {
  BoardHeaderSyncExtensionProps,
  BoardTaskExecutionExtensionProps,
} from "./boards.logic";

export function useBoardPriorityLabel() {
  const gt = useGT();
  return (priority: typeof BoardPriority.Type): string => {
    switch (priority) {
      case "urgent":
        return gt`Urgent`;
      case "high":
        return gt`High`;
      case "medium":
        return gt`Medium`;
      case "low":
        return gt`Low`;
      case "none":
        return gt`No priority`;
    }
  };
}

export function useBoardColumnRoleLabel() {
  const gt = useGT();
  return (role: BoardColumn["role"]): string => {
    switch (role) {
      case "backlog":
        return gt`Backlog`;
      case "todo":
        return gt`To Do`;
      case "in-progress":
        return gt`In Progress`;
      case "review":
        return gt`In Review`;
      case "blocked":
        return gt`Blocked`;
      case "done":
        return gt`Done`;
      case "custom":
        return gt`Custom`;
    }
  };
}

export function useBoardExecutionStateLabel() {
  const gt = useGT();
  return (state: ExecutionState): string => {
    switch (state) {
      case "idle":
        return gt`Idle`;
      case "queued":
        return gt`Queued`;
      case "running":
        return gt`Running`;
      case "waiting-approval":
        return gt`Waiting approval`;
      case "waiting-input":
        return gt`Waiting input`;
      case "blocked-by-dependency":
        return gt`Blocked by dependency`;
      case "paused":
        return gt`Paused`;
      case "failed":
        return gt`Failed`;
      case "cancelled":
        return gt`Cancelled`;
      case "awaiting-review":
        return gt`Awaiting review`;
      case "completed":
        return gt`Completed`;
    }
  };
}

export function useBoardActivityKindLabel() {
  const gt = useGT();
  return (kind: BoardActivity["kind"]): string => {
    switch (kind) {
      case "created":
        return gt`created this task`;
      case "updated":
        return gt`updated this task`;
      case "moved":
        return gt`moved this task`;
      case "deleted":
        return gt`deleted this task`;
      case "copied":
        return gt`copied this task`;
      case "dependency":
        return gt`updated dependencies`;
      case "comment":
        return gt`commented`;
      case "restored":
        return gt`restored this task`;
    }
  };
}

export function BoardPriorityBadge({
  priority,
  compact = false,
}: {
  readonly priority: typeof BoardPriority.Type;
  readonly compact?: boolean;
}) {
  const labelFor = useBoardPriorityLabel();
  const label = labelFor(priority);

  if (priority === "none") {
    return compact ? null : (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <MinusIcon className="size-3" />
        <span>{label}</span>
      </span>
    );
  }

  const icon =
    priority === "urgent" ? (
      <FlameIcon className="size-3 text-destructive" />
    ) : priority === "high" ? (
      <ArrowUpIcon className="size-3 text-warning-foreground" />
    ) : priority === "medium" ? (
      <CircleDashedIcon className="size-3 text-info-foreground" />
    ) : (
      <ArrowDownIcon className="size-3 text-muted-foreground" />
    );

  const variant = priority === "urgent" ? "destructive" : "secondary";

  return (
    <Badge size="sm" variant={variant}>
      {icon}
      {compact ? null : <span>{label}</span>}
    </Badge>
  );
}

export function BoardExecutionStateBadge({ state }: { readonly state: ExecutionState }) {
  const labelFor = useBoardExecutionStateLabel();
  const variant =
    state === "failed"
      ? "destructive"
      : state === "running" || state === "queued" || state === "awaiting-review"
        ? "info"
        : state === "completed"
          ? "success"
          : state === "waiting-approval" ||
              state === "waiting-input" ||
              state === "blocked-by-dependency"
            ? "warning"
            : "secondary";

  return (
    <Badge size="sm" variant={variant}>
      <BotIcon className="size-3" />
      <span>{labelFor(state)}</span>
    </Badge>
  );
}

/** Extension slot on task cards for execution status and linked agent threads. */
export function BoardTaskCardExecutionSlot({ task }: BoardTaskExecutionExtensionProps) {
  const hasActiveExecution = task.executionState !== "idle";
  const threadCount = task.links.threadIds.length;
  if (!hasActiveExecution && threadCount === 0) return null;

  return (
    <div
      data-board-extension="task-card-execution"
      data-execution-state={task.executionState}
      className="flex flex-wrap items-center gap-1.5"
    >
      {hasActiveExecution ? <BoardExecutionStateBadge state={task.executionState} /> : null}
      {threadCount > 0 ? (
        <Badge size="sm" variant="outline">
          <MessageSquareIcon className="size-3" />
          <span>{threadCount}</span>
        </Badge>
      ) : null}
    </div>
  );
}

/** Extension slot in the task detail panel for agent execution status and future run actions. */
export function BoardTaskDetailExecutionSection({
  board,
  task,
  environmentId,
  readOnly,
  onOpenThread,
}: BoardTaskExecutionExtensionProps & {
  readonly environmentId: EnvironmentId;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
}) {
  return (
    <section
      data-board-extension="task-detail-execution"
      data-board-id={board.id}
      data-task-id={task.id}
      data-read-only={readOnly ? "true" : "false"}
      className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <BotIcon className="size-3.5 text-muted-foreground" />
          <span>
            <T>Agent execution</T>
          </span>
        </div>
        <BoardExecutionStateBadge state={task.executionState} />
      </div>

      {task.assignedAgent ? (
        <div className="text-xs text-muted-foreground">
          <T>
            Assigned model: <Var>{task.assignedAgent.model}</Var>
          </T>
        </div>
      ) : null}

      {task.lastError ? (
        <div className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
          <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{task.lastError}</span>
        </div>
      ) : null}

      {task.links.threadIds.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            <T>Linked threads</T>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {task.links.threadIds.map((threadId) => (
              <Button
                key={threadId}
                size="xs"
                variant="outline"
                onClick={() => onOpenThread(environmentId, threadId)}
              >
                <MessageSquareIcon className="size-3" />
                <span className="max-w-36 truncate font-mono text-2xs">{threadId}</span>
              </Button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          <T>No linked agent threads yet.</T>
        </p>
      )}
    </section>
  );
}

/** Extension slot in the board header for GitHub source and future sync status controls. */
export function BoardHeaderSyncSlot({ board, readOnly }: BoardHeaderSyncExtensionProps) {
  if (board.source === "native") return null;

  return (
    <div
      data-board-extension="board-header-sync"
      data-board-source={board.source}
      className="flex items-center gap-1.5"
    >
      <Badge size="sm" variant={readOnly ? "warning" : "secondary"}>
        {readOnly ? <LockIcon className="size-3" /> : <RefreshCwIcon className="size-3" />}
        <span>
          {board.source === "github-readonly" ? (
            <T>GitHub read-only</T>
          ) : board.source === "github-sync" ? (
            <T>GitHub synced</T>
          ) : (
            <T>GitHub import</T>
          )}
        </span>
      </Badge>
      {board.githubLink?.url && /^https?:\/\//i.test(board.githubLink.url) ? (
        <a
          href={board.githubLink.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <GitBranchIcon className="size-3" />
          <span>
            {board.githubLink.owner} #{board.githubLink.number}
          </span>
          <ExternalLinkIcon className="size-3" />
        </a>
      ) : null}
    </div>
  );
}
