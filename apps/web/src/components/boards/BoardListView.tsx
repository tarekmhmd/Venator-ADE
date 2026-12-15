import type {
  Board,
  BoardColumn,
  BoardColumnId,
  BoardPriority,
  BoardTask,
  BoardTaskId,
  EnvironmentId,
  ThreadId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CalendarIcon,
  CheckSquareIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  GitForkIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
  UserIcon,
} from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import {
  BoardPriorityBadge,
  BoardTaskCardExecutionSlot,
  useBoardExecutionStateLabel,
  useBoardPriorityLabel,
} from "./BoardPresenters";
import {
  canRetryTaskExecution,
  computeAdjacentTaskTarget,
  formatEstimateMinutes,
  groupTasks,
  isTaskExecutionActive,
  isTaskInDoneColumn,
  sortColumnsByOrder,
  subtasksForTask,
  type BoardGroupBy,
  type BoardReadinessEntry,
} from "./boards.logic";

export interface BoardListViewProps {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly visibleTasks: ReadonlyArray<BoardTask>;
  readonly readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>;
  readonly groupBy: BoardGroupBy;
  readonly selectedTaskId: BoardTaskId | null;
  readonly selectedTaskIds: ReadonlySet<BoardTaskId>;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancellingTaskId: BoardTaskId | null;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onToggleTaskSelected: (taskId: BoardTaskId) => void;
  readonly onMoveTask: (
    taskId: BoardTaskId,
    columnId: BoardColumnId,
    beforeTaskId: BoardTaskId | undefined,
  ) => void;
  readonly onDuplicateTask: (task: BoardTask) => void;
  readonly onDeleteTask: (task: BoardTask) => void;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
  readonly onRunTask: (task: BoardTask) => void;
  readonly onCancelRun: (task: BoardTask) => void;
  readonly onOpenCreateTask: (columnId?: BoardColumnId) => void;
}

export function BoardListView({
  environmentId,
  board,
  allTasks,
  visibleTasks,
  readinessMap,
  groupBy,
  selectedTaskId,
  selectedTaskIds,
  readOnly,
  canRun,
  cancellingTaskId,
  onSelectTask,
  onToggleTaskSelected,
  onMoveTask,
  onDuplicateTask,
  onDeleteTask,
  onOpenThread,
  onRunTask,
  onCancelRun,
  onOpenCreateTask,
}: BoardListViewProps) {
  const gt = useGT();
  const priorityLabel = useBoardPriorityLabel();
  const executionLabel = useBoardExecutionStateLabel();
  const [collapsedGroups, setCollapsedGroups] = useState<ReadonlySet<string>>(() => new Set());

  const orderedColumns = sortColumnsByOrder(board.columns);
  const columnById = new Map<BoardColumnId, BoardColumn>(
    orderedColumns.map((col) => [col.id, col]),
  );
  const groups = groupTasks(visibleTasks, orderedColumns, groupBy);

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const formatGroupTitle = (group: (typeof groups)[number]): string => {
    if (group.kind === "none") return gt`All tasks`;
    if (group.kind === "priority") return priorityLabel(group.key as typeof BoardPriority.Type);
    if (group.kind === "executionState")
      return executionLabel(group.key as BoardTask["executionState"]);
    if (group.kind === "assignee" && group.key === "__unassigned__") return gt`Unassigned`;
    if (group.kind === "label" && group.key === "__unlabeled__") return gt`No label`;
    return group.label;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      {visibleTasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border/70 py-14 text-sm text-muted-foreground">
          <span>
            <T>No tasks match the current filters.</T>
          </span>
          {!readOnly ? (
            <Button size="xs" variant="outline" onClick={() => onOpenCreateTask()}>
              <PlusIcon className="size-3.5" />
              <span>
                <T>New task</T>
              </span>
            </Button>
          ) : null}
        </div>
      ) : (
        groups.map((group) => {
          const isCollapsed = collapsedGroups.has(group.key);
          return (
            <section
              key={group.key}
              className="overflow-hidden rounded-xl border border-border/70 bg-card"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="flex min-w-0 items-center gap-2 text-left text-sm font-medium text-foreground"
                >
                  {isCollapsed ? (
                    <ChevronRightIcon className="size-4 text-muted-foreground" />
                  ) : (
                    <ChevronDownIcon className="size-4 text-muted-foreground" />
                  )}
                  {group.color ? (
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: group.color }}
                    />
                  ) : null}
                  <span className="truncate">{formatGroupTitle(group)}</span>
                  <Badge size="sm" variant="secondary">
                    {group.tasks.length}
                  </Badge>
                </button>
                {!readOnly && group.columnId ? (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => onOpenCreateTask(group.columnId)}
                  >
                    <PlusIcon className="size-3.5" />
                    <span>
                      <T>Add task</T>
                    </span>
                  </Button>
                ) : null}
              </div>

              {!isCollapsed ? (
                <div className="divide-y divide-border/50">
                  {group.tasks.length === 0 ? (
                    <div className="px-4 py-4 text-xs text-muted-foreground">
                      <T>No tasks in this group.</T>
                    </div>
                  ) : (
                    group.tasks.map((task) => {
                      const column = columnById.get(task.columnId);
                      const readiness = readinessMap.get(task.id);
                      const isBlocked = readiness
                        ? !readiness.ready
                        : task.blockedByTaskIds.length > 0;
                      const doneChecklist = task.checklist.filter((item) => item.done).length;
                      const subtaskCount = subtasksForTask(allTasks, task.id).length;
                      const estimate = formatEstimateMinutes(task.estimateMinutes);
                      const upTarget = computeAdjacentTaskTarget(allTasks, task.id, "up");
                      const downTarget = computeAdjacentTaskTarget(allTasks, task.id, "down");

                      return (
                        <div
                          key={`${group.key}:${task.id}`}
                          className={cn(
                            "flex flex-wrap items-center gap-2.5 px-3 py-2.5 transition-colors hover:bg-accent/40",
                            selectedTaskId === task.id && "bg-accent/60",
                          )}
                        >
                          {!readOnly ? (
                            <Checkbox
                              checked={selectedTaskIds.has(task.id)}
                              onCheckedChange={() => onToggleTaskSelected(task.id)}
                              aria-label={gt`Select task ${{ title: task.title }}`}
                            />
                          ) : null}

                          {column && groupBy !== "column" ? (
                            <span
                              className="size-2 shrink-0 rounded-full"
                              style={{ backgroundColor: column.color }}
                              aria-label={column.name}
                            />
                          ) : null}

                          <button
                            type="button"
                            onClick={() => onSelectTask(task.id)}
                            className="min-w-44 flex-1 truncate text-left text-sm font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {task.title}
                          </button>

                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <BoardPriorityBadge priority={task.priority} />
                            {isBlocked ? (
                              <Badge size="sm" variant="error">
                                <AlertTriangleIcon className="size-3" />
                                <span>
                                  <T>Blocked</T>
                                </span>
                              </Badge>
                            ) : null}
                            <BoardTaskCardExecutionSlot
                              board={board}
                              task={task}
                              readOnly={readOnly}
                              environmentId={environmentId}
                              canRun={canRun}
                              cancelling={cancellingTaskId === task.id}
                              onOpenThread={onOpenThread}
                              onRunTask={onRunTask}
                              onCancelRun={onCancelRun}
                            />
                            {task.labels.slice(0, 2).map((label) => (
                              <Badge key={label} size="sm" variant="outline">
                                {label}
                              </Badge>
                            ))}
                            {task.assigneeLogin ? (
                              <span className="inline-flex items-center gap-1">
                                <UserIcon className="size-3" />
                                <span>{task.assigneeLogin}</span>
                              </span>
                            ) : null}
                            {task.dueDate ? (
                              <span className="inline-flex items-center gap-1">
                                <CalendarIcon className="size-3" />
                                <span>{task.dueDate}</span>
                              </span>
                            ) : null}
                            {estimate ? (
                              <span className="inline-flex items-center gap-1">
                                <ClockIcon className="size-3" />
                                <span>{estimate}</span>
                              </span>
                            ) : null}
                            {task.checklist.length > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckSquareIcon className="size-3" />
                                <span>
                                  {doneChecklist}/{task.checklist.length}
                                </span>
                              </span>
                            ) : null}
                            {subtaskCount > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <GitForkIcon className="size-3" />
                                <span>{subtaskCount}</span>
                              </span>
                            ) : null}
                          </div>

                          {!readOnly ? (
                            <Menu>
                              <MenuTrigger
                                render={
                                  <Button
                                    size="icon-xs"
                                    variant="ghost"
                                    aria-label={gt`Task actions for ${{ title: task.title }}`}
                                  />
                                }
                              >
                                <MoreHorizontalIcon className="size-3.5" />
                              </MenuTrigger>
                              <MenuPopup align="end">
                                <MenuItem onClick={() => onSelectTask(task.id)}>
                                  <PencilIcon className="size-3.5" />
                                  <span>
                                    <T>Open details</T>
                                  </span>
                                </MenuItem>
                                {canRun &&
                                board.archivedAt === null &&
                                isTaskExecutionActive(task.executionState) ? (
                                  <MenuItem
                                    disabled={cancellingTaskId === task.id}
                                    onClick={() => onCancelRun(task)}
                                  >
                                    <SquareIcon className="size-3.5" />
                                    <span>
                                      <T>Cancel run</T>
                                    </span>
                                  </MenuItem>
                                ) : canRun &&
                                  board.archivedAt === null &&
                                  !isTaskInDoneColumn(board, task) ? (
                                  <MenuItem onClick={() => onRunTask(task)}>
                                    {canRetryTaskExecution(task.executionState) ? (
                                      <RotateCcwIcon className="size-3.5" />
                                    ) : (
                                      <PlayIcon className="size-3.5" />
                                    )}
                                    <span>
                                      {canRetryTaskExecution(task.executionState) ? (
                                        <T>Retry run</T>
                                      ) : (
                                        <T>Run agent</T>
                                      )}
                                    </span>
                                  </MenuItem>
                                ) : null}
                                <MenuItem
                                  disabled={upTarget === null}
                                  onClick={() => {
                                    if (upTarget) {
                                      onMoveTask(task.id, upTarget.columnId, upTarget.beforeTaskId);
                                    }
                                  }}
                                >
                                  <ArrowUpIcon className="size-3.5" />
                                  <span>
                                    <T>Move up</T>
                                  </span>
                                </MenuItem>
                                <MenuItem
                                  disabled={downTarget === null}
                                  onClick={() => {
                                    if (downTarget) {
                                      onMoveTask(
                                        task.id,
                                        downTarget.columnId,
                                        downTarget.beforeTaskId,
                                      );
                                    }
                                  }}
                                >
                                  <ArrowDownIcon className="size-3.5" />
                                  <span>
                                    <T>Move down</T>
                                  </span>
                                </MenuItem>
                                <MenuItem onClick={() => onDuplicateTask(task)}>
                                  <CopyIcon className="size-3.5" />
                                  <span>
                                    <T>Duplicate</T>
                                  </span>
                                </MenuItem>
                                <MenuSeparator />
                                <MenuItem variant="destructive" onClick={() => onDeleteTask(task)}>
                                  <Trash2Icon className="size-3.5" />
                                  <span>
                                    <T>Delete</T>
                                  </span>
                                </MenuItem>
                              </MenuPopup>
                            </Menu>
                          ) : null}
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}
            </section>
          );
        })
      )}
    </div>
  );
}
