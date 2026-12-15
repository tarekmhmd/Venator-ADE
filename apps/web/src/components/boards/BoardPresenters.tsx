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
  FolderGit2Icon,
  GitBranchIcon,
  GitCommitHorizontalIcon,
  LockIcon,
  MessageSquareIcon,
  MinusIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareIcon,
} from "lucide-react";

import { useVisibleThreadShells } from "~/state/entities";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { BoardGithubSyncPanel } from "./BoardGithubSyncPanel";
import {
  canRetryTaskExecution,
  formatShortCommitSha,
  isTaskExecutionActive,
  isTaskInDoneColumn,
  type BoardHeaderSyncExtensionProps,
  type BoardTaskExecutionExtensionProps,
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

/** Extension slot on task cards for execution status, linked artifacts, and quick run controls. */
export function BoardTaskCardExecutionSlot({
  board,
  task,
  environmentId,
  canRun = false,
  cancelling = false,
  onOpenThread,
  onRunTask,
  onCancelRun,
}: BoardTaskExecutionExtensionProps) {
  const gt = useGT();
  const hasActiveExecution = task.executionState !== "idle";
  const isActive = isTaskExecutionActive(task.executionState);
  const canRetry = canRetryTaskExecution(task.executionState);
  const isDone = isTaskInDoneColumn(board, task);
  const threadCount = task.links.threadIds.length;
  const prCount = task.links.pullRequests.length;
  const commitCount = task.links.commits.length;
  const latestThreadId = task.lastThreadId ?? task.links.threadIds.at(-1) ?? null;
  const allowActions = canRun && board.archivedAt === null;
  const showCancel = allowActions && isActive && onCancelRun !== undefined;
  const showRun = allowActions && !isActive && !isDone && onRunTask !== undefined;

  if (
    !hasActiveExecution &&
    threadCount === 0 &&
    !task.links.branch &&
    prCount === 0 &&
    commitCount === 0 &&
    !task.lastError &&
    !showCancel &&
    !showRun
  ) {
    return null;
  }

  return (
    <div
      data-board-extension="task-card-execution"
      data-execution-state={task.executionState}
      className="flex flex-wrap items-center gap-1.5"
    >
      {hasActiveExecution ? <BoardExecutionStateBadge state={task.executionState} /> : null}

      {task.lastError ? (
        <SharedTooltipTrigger
          label={task.lastError}
          render={
            <Badge size="sm" variant="destructive">
              <AlertCircleIcon className="size-3" />
              <span>
                <T>Error</T>
              </span>
            </Badge>
          }
        />
      ) : null}

      {threadCount > 0 ? (
        environmentId && latestThreadId && onOpenThread ? (
          <Button
            size="xs"
            variant="outline"
            aria-label={gt`Open linked thread for ${{ title: task.title }}`}
            onClick={(event) => {
              event.stopPropagation();
              onOpenThread(environmentId, latestThreadId);
            }}
          >
            <MessageSquareIcon className="size-3" />
            <span>{threadCount}</span>
          </Button>
        ) : (
          <Badge size="sm" variant="outline">
            <MessageSquareIcon className="size-3" />
            <span>{threadCount}</span>
          </Badge>
        )
      ) : null}

      {task.links.branch ? (
        <SharedTooltipTrigger
          label={task.links.branch}
          render={
            <Badge size="sm" variant="outline">
              <GitBranchIcon className="size-3" />
              <span className="max-w-24 truncate font-mono text-2xs">{task.links.branch}</span>
            </Badge>
          }
        />
      ) : null}

      {prCount > 0 ? (
        <Badge size="sm" variant="outline">
          <PullRequestGlyph.pullRequest className="size-3" />
          <span>{prCount}</span>
        </Badge>
      ) : null}

      {commitCount > 0 ? (
        <Badge size="sm" variant="outline">
          <GitCommitHorizontalIcon className="size-3" />
          <span>{commitCount}</span>
        </Badge>
      ) : null}

      {showCancel ? (
        <Button
          size="xs"
          variant="destructive-outline"
          disabled={cancelling}
          aria-label={gt`Cancel run for ${{ title: task.title }}`}
          onClick={(event) => {
            event.stopPropagation();
            onCancelRun(task);
          }}
        >
          {cancelling ? <Spinner className="size-3" /> : <SquareIcon className="size-3" />}
          <span>
            <T>Cancel</T>
          </span>
        </Button>
      ) : showRun ? (
        <Button
          size="xs"
          variant="ghost"
          aria-label={
            canRetry
              ? gt`Retry agent run for ${{ title: task.title }}`
              : gt`Run agent on ${{ title: task.title }}`
          }
          onClick={(event) => {
            event.stopPropagation();
            onRunTask(task);
          }}
        >
          {canRetry ? <RotateCcwIcon className="size-3" /> : <PlayIcon className="size-3" />}
          <span>{canRetry ? <T>Retry</T> : <T>Run</T>}</span>
        </Button>
      ) : null}
    </div>
  );
}

/** Extension slot in the task detail panel for agent execution status, artifacts, and run controls. */
export function BoardTaskDetailExecutionSection({
  board,
  task,
  environmentId,
  readOnly,
  canRun = false,
  cancelling = false,
  onOpenThread,
  onRunTask,
  onCancelRun,
}: BoardTaskExecutionExtensionProps & {
  readonly environmentId: EnvironmentId;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
}) {
  const threads = useVisibleThreadShells();
  const threadTitleById = new Map<ThreadId, string>(
    threads
      .filter((thread) => thread.environmentId === environmentId)
      .map((thread) => [thread.id, thread.title]),
  );

  const isActive = isTaskExecutionActive(task.executionState);
  const canRetry = canRetryTaskExecution(task.executionState);
  const isDone = isTaskInDoneColumn(board, task);
  const allowActions = canRun && board.archivedAt === null;

  return (
    <section
      data-board-extension="task-detail-execution"
      data-board-id={board.id}
      data-task-id={task.id}
      data-read-only={readOnly ? "true" : "false"}
      className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/20 p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
          <BotIcon className="size-3.5 text-muted-foreground" />
          <span>
            <T>Agent execution</T>
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <BoardExecutionStateBadge state={task.executionState} />
          {allowActions && isActive && onCancelRun ? (
            <Button
              size="xs"
              variant="destructive-outline"
              disabled={cancelling}
              onClick={() => onCancelRun(task)}
            >
              {cancelling ? <Spinner className="size-3" /> : <SquareIcon className="size-3" />}
              <span>
                <T>Cancel run</T>
              </span>
            </Button>
          ) : allowActions && !isActive && !isDone && onRunTask ? (
            <Button size="xs" variant="outline" onClick={() => onRunTask(task)}>
              {canRetry ? <RotateCcwIcon className="size-3" /> : <PlayIcon className="size-3" />}
              <span>{canRetry ? <T>Retry run</T> : <T>Run agent</T>}</span>
            </Button>
          ) : null}
        </div>
      </div>

      {isDone && !isActive && allowActions ? (
        <p className="text-xs text-muted-foreground">
          <T>Move this task out of a Done column to start another agent run.</T>
        </p>
      ) : null}

      {task.assignedAgent ? (
        <div className="text-xs text-muted-foreground">
          <T>
            Assigned model: <Var>{task.assignedAgent.model}</Var>
          </T>
        </div>
      ) : null}

      {task.lastError ? (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded-md border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive"
        >
          <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
          <span className="break-words">{task.lastError}</span>
        </div>
      ) : null}

      {task.links.branch || task.links.worktreePath ? (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {task.links.branch ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-0.5 font-mono text-2xs text-foreground">
              <GitBranchIcon className="size-3 shrink-0 text-muted-foreground" />
              <span className="max-w-52 truncate">{task.links.branch}</span>
            </span>
          ) : null}
          {task.links.worktreePath ? (
            <SharedTooltipTrigger
              label={task.links.worktreePath}
              render={
                <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-0.5 font-mono text-2xs text-muted-foreground">
                  <FolderGit2Icon className="size-3 shrink-0" />
                  <span className="max-w-56 truncate">{task.links.worktreePath}</span>
                </span>
              }
            />
          ) : null}
        </div>
      ) : null}

      {task.links.pullRequests.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            <T>Pull requests</T>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {task.links.pullRequests.map((pr) =>
              /^https?:\/\//i.test(pr) ? (
                <a
                  key={pr}
                  href={pr}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-xs text-foreground hover:bg-accent"
                >
                  <PullRequestGlyph.pullRequest className="size-3 shrink-0" />
                  <span className="max-w-52 truncate">{pr}</span>
                  <ExternalLinkIcon className="size-3 shrink-0" />
                </a>
              ) : (
                <span
                  key={pr}
                  className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-xs text-muted-foreground"
                >
                  <PullRequestGlyph.pullRequest className="size-3 shrink-0" />
                  <span className="max-w-52 truncate">{pr}</span>
                </span>
              ),
            )}
          </div>
        </div>
      ) : null}

      {task.links.commits.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            <T>Commits</T>
          </span>
          <div className="flex flex-wrap gap-1">
            {task.links.commits.map((sha) => (
              <SharedTooltipTrigger
                key={sha}
                label={sha}
                render={
                  <Badge size="sm" variant="outline">
                    <GitCommitHorizontalIcon className="size-3" />
                    <span className="font-mono text-2xs">{formatShortCommitSha(sha)}</span>
                  </Badge>
                }
              />
            ))}
          </div>
        </div>
      ) : null}

      {task.links.threadIds.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">
            <T>Linked threads</T>
          </span>
          <div className="flex flex-wrap gap-1.5">
            {task.links.threadIds.map((threadId) => {
              const title = threadTitleById.get(threadId);
              const isLatest = task.lastThreadId === threadId && task.links.threadIds.length > 1;
              return (
                <Button
                  key={threadId}
                  size="xs"
                  variant="outline"
                  onClick={() => onOpenThread(environmentId, threadId)}
                >
                  <MessageSquareIcon className="size-3" />
                  <span className="max-w-44 truncate">
                    {title && title.trim().length > 0 ? title : threadId}
                  </span>
                  {isLatest ? (
                    <Badge size="sm" variant="secondary">
                      <T>Latest</T>
                    </Badge>
                  ) : null}
                </Button>
              );
            })}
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

/** Extension slot in the board header for GitHub source, sync status, conflicts, and auto-sync controls. */
export function BoardHeaderSyncSlot({
  board,
  readOnly,
  environmentId,
  canSync,
  tasks,
  customFields,
  onSelectTask,
}: BoardHeaderSyncExtensionProps) {
  if (board.source === "native" && !board.githubLink) return null;

  if (environmentId) {
    return (
      <BoardGithubSyncPanel
        key={board.id}
        environmentId={environmentId}
        board={board}
        readOnly={readOnly}
        canSync={canSync ?? !readOnly}
        tasks={tasks ?? []}
        customFields={customFields ?? []}
        {...(onSelectTask ? { onSelectTask } : {})}
      />
    );
  }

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
