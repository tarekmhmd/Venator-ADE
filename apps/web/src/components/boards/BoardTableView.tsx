import type {
  Board,
  BoardColumn,
  BoardColumnId,
  BoardCustomField,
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
  CopyIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from "lucide-react";
import { Fragment } from "react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";
import {
  BoardPriorityBadge,
  BoardTaskCardExecutionSlot,
  useBoardExecutionStateLabel,
  useBoardPriorityLabel,
} from "./BoardPresenters";
import {
  BOARD_PRIORITIES,
  canRetryTaskExecution,
  formatEstimateMinutes,
  groupTasks,
  isTaskExecutionActive,
  isTaskInDoneColumn,
  sortColumnsByOrder,
  type BoardGroupBy,
  type BoardReadinessEntry,
  type BoardSortDirection,
  type BoardSortField,
} from "./boards.logic";

export interface BoardTableViewProps {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly tasks: ReadonlyArray<BoardTask>;
  readonly customFields: ReadonlyArray<BoardCustomField>;
  readonly readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>;
  readonly groupBy: BoardGroupBy;
  readonly sortField: BoardSortField;
  readonly sortDirection: BoardSortDirection;
  readonly selectedTaskId: BoardTaskId | null;
  readonly selectedTaskIds: ReadonlySet<BoardTaskId>;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancellingTaskId: BoardTaskId | null;
  readonly onChangeSort: (field: BoardSortField) => void;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onToggleTaskSelected: (taskId: BoardTaskId) => void;
  readonly onToggleAllSelected: (taskIds: ReadonlyArray<BoardTaskId>) => void;
  readonly onMoveTask: (taskId: BoardTaskId, columnId: BoardColumnId) => void;
  readonly onChangePriority: (taskId: BoardTaskId, priority: typeof BoardPriority.Type) => void;
  readonly onDuplicateTask: (task: BoardTask) => void;
  readonly onDeleteTask: (task: BoardTask) => void;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
  readonly onRunTask: (task: BoardTask) => void;
  readonly onCancelRun: (task: BoardTask) => void;
  readonly onOpenCreateTask: (columnId?: BoardColumnId) => void;
}

function SortableColumnHeader({
  label,
  field,
  activeField,
  direction,
  onClick,
}: {
  readonly label: string;
  readonly field: BoardSortField;
  readonly activeField: BoardSortField;
  readonly direction: BoardSortDirection;
  readonly onClick: (field: BoardSortField) => void;
}) {
  const isActive = activeField === field;
  return (
    <button
      type="button"
      onClick={() => onClick(field)}
      className="inline-flex items-center gap-1 text-left font-medium text-muted-foreground hover:text-foreground"
    >
      <span>{label}</span>
      {isActive ? (
        direction === "asc" ? (
          <ArrowUpIcon className="size-3" />
        ) : (
          <ArrowDownIcon className="size-3" />
        )
      ) : null}
    </button>
  );
}

export function BoardTableView({
  environmentId,
  board,
  tasks,
  customFields,
  readinessMap,
  groupBy,
  sortField,
  sortDirection,
  selectedTaskId,
  selectedTaskIds,
  readOnly,
  canRun,
  cancellingTaskId,
  onChangeSort,
  onSelectTask,
  onToggleTaskSelected,
  onToggleAllSelected,
  onMoveTask,
  onChangePriority,
  onDuplicateTask,
  onDeleteTask,
  onOpenThread,
  onRunTask,
  onCancelRun,
  onOpenCreateTask,
}: BoardTableViewProps) {
  const gt = useGT();
  const priorityLabel = useBoardPriorityLabel();
  const executionLabel = useBoardExecutionStateLabel();
  const orderedColumns = sortColumnsByOrder(board.columns);
  const columnById = new Map<BoardColumnId, BoardColumn>(
    orderedColumns.map((column) => [column.id, column]),
  );
  const groups = groupTasks(tasks, orderedColumns, groupBy);
  const allVisibleIds = tasks.map((t) => t.id);
  const allChecked =
    allVisibleIds.length > 0 && allVisibleIds.every((id) => selectedTaskIds.has(id));
  const totalColSpan = 9 + customFields.length + (readOnly ? 0 : 2);

  const formatGroupTitle = (group: (typeof groups)[number]): string => {
    if (group.kind === "priority") return priorityLabel(group.key as typeof BoardPriority.Type);
    if (group.kind === "executionState")
      return executionLabel(group.key as BoardTask["executionState"]);
    if (group.kind === "assignee" && group.key === "__unassigned__") return gt`Unassigned`;
    if (group.kind === "label" && group.key === "__unlabeled__") return gt`No label`;
    return group.label;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-4">
      <div className="rounded-xl border border-border/70 bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              {!readOnly ? (
                <TableHead className="w-9">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={() => onToggleAllSelected(allVisibleIds)}
                    aria-label={gt`Select all visible tasks`}
                  />
                </TableHead>
              ) : null}
              <TableHead className="min-w-56">
                <SortableColumnHeader
                  label={gt`Title`}
                  field="title"
                  activeField={sortField}
                  direction={sortDirection}
                  onClick={onChangeSort}
                />
              </TableHead>
              <TableHead className="min-w-36">
                <T>Status</T>
              </TableHead>
              <TableHead className="min-w-32">
                <SortableColumnHeader
                  label={gt`Priority`}
                  field="priority"
                  activeField={sortField}
                  direction={sortDirection}
                  onClick={onChangeSort}
                />
              </TableHead>
              <TableHead className="min-w-28">
                <T>Assignee</T>
              </TableHead>
              <TableHead className="min-w-32">
                <T>Labels</T>
              </TableHead>
              <TableHead className="min-w-28">
                <SortableColumnHeader
                  label={gt`Start date`}
                  field="startDate"
                  activeField={sortField}
                  direction={sortDirection}
                  onClick={onChangeSort}
                />
              </TableHead>
              <TableHead className="min-w-28">
                <SortableColumnHeader
                  label={gt`Due date`}
                  field="dueDate"
                  activeField={sortField}
                  direction={sortDirection}
                  onClick={onChangeSort}
                />
              </TableHead>
              <TableHead className="min-w-24">
                <SortableColumnHeader
                  label={gt`Estimate`}
                  field="estimateMinutes"
                  activeField={sortField}
                  direction={sortDirection}
                  onClick={onChangeSort}
                />
              </TableHead>
              <TableHead className="min-w-32">
                <T>Execution</T>
              </TableHead>
              {customFields.map((field) => (
                <TableHead key={field.id} className="min-w-28">
                  {field.name}
                </TableHead>
              ))}
              {!readOnly ? (
                <TableHead className="w-10">
                  <span className="sr-only">
                    <T>Actions</T>
                  </span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {tasks.length === 0 ? (
              <TableRow>
                <TableCell colSpan={totalColSpan}>
                  <div className="flex flex-col items-center gap-2 py-8 text-center text-muted-foreground">
                    <span>
                      <T>No tasks match the current view.</T>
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
                </TableCell>
              </TableRow>
            ) : (
              groups.map((group) => (
                <Fragment key={group.key}>
                  {groupBy !== "none" ? (
                    <TableRow>
                      <TableCell colSpan={totalColSpan}>
                        <div className="flex items-center justify-between gap-2 rounded-md bg-muted/40 px-2 py-1">
                          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                            {group.color ? (
                              <span
                                className="size-2 rounded-full"
                                style={{ backgroundColor: group.color }}
                              />
                            ) : null}
                            <span>{formatGroupTitle(group)}</span>
                            <Badge size="sm" variant="secondary">
                              {group.tasks.length}
                            </Badge>
                          </div>
                          {!readOnly && group.columnId ? (
                            <Button
                              size="xs"
                              variant="ghost"
                              onClick={() => onOpenCreateTask(group.columnId)}
                            >
                              <PlusIcon className="size-3" />
                              <span>
                                <T>Add</T>
                              </span>
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                  {group.tasks.map((task) => {
                    const column = columnById.get(task.columnId);
                    const readiness = readinessMap.get(task.id);
                    const isBlocked = readiness
                      ? !readiness.ready
                      : task.blockedByTaskIds.length > 0;
                    const estimate = formatEstimateMinutes(task.estimateMinutes);

                    return (
                      <TableRow
                        key={`${group.key}:${task.id}`}
                        data-selected={selectedTaskId === task.id ? "true" : undefined}
                      >
                        {!readOnly ? (
                          <TableCell>
                            <Checkbox
                              checked={selectedTaskIds.has(task.id)}
                              onCheckedChange={() => onToggleTaskSelected(task.id)}
                              aria-label={gt`Select task ${{ title: task.title }}`}
                            />
                          </TableCell>
                        ) : null}
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onSelectTask(task.id)}
                              className="truncate text-left font-medium text-foreground hover:text-primary hover:underline"
                            >
                              {task.title}
                            </button>
                            {isBlocked ? (
                              <Badge size="sm" variant="error">
                                <AlertTriangleIcon className="size-3" />
                                <span>
                                  <T>Blocked</T>
                                </span>
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          {readOnly ? (
                            <span className="inline-flex items-center gap-1.5 text-xs">
                              {column ? (
                                <span
                                  className="size-2 rounded-full"
                                  style={{ backgroundColor: column.color }}
                                />
                              ) : null}
                              <span>{column?.name ?? ""}</span>
                            </span>
                          ) : (
                            <div className="w-36">
                              <Select
                                value={task.columnId}
                                onValueChange={(value) => {
                                  if (typeof value === "string" && value !== task.columnId) {
                                    onMoveTask(task.id, value as BoardColumnId);
                                  }
                                }}
                              >
                                <SelectTrigger size="xs">
                                  <SelectValue>{column?.name ?? ""}</SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                  {orderedColumns.map((col) => (
                                    <SelectItem key={col.id} value={col.id}>
                                      {col.name}
                                    </SelectItem>
                                  ))}
                                </SelectPopup>
                              </Select>
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          {readOnly ? (
                            <BoardPriorityBadge priority={task.priority} />
                          ) : (
                            <div className="w-28">
                              <Select
                                value={task.priority}
                                onValueChange={(value) => {
                                  if (typeof value === "string" && value !== task.priority) {
                                    onChangePriority(task.id, value as typeof BoardPriority.Type);
                                  }
                                }}
                              >
                                <SelectTrigger size="xs">
                                  <SelectValue>{priorityLabel(task.priority)}</SelectValue>
                                </SelectTrigger>
                                <SelectPopup>
                                  {BOARD_PRIORITIES.map((priority) => (
                                    <SelectItem key={priority} value={priority}>
                                      {priorityLabel(priority)}
                                    </SelectItem>
                                  ))}
                                </SelectPopup>
                              </Select>
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">
                            {task.assigneeLogin ?? "-"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap gap-1">
                            {task.labels.slice(0, 3).map((label) => (
                              <Badge key={label} size="sm" variant="outline">
                                {label}
                              </Badge>
                            ))}
                            {task.labels.length > 3 ? (
                              <span className="text-2xs text-muted-foreground">
                                +{task.labels.length - 3}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">
                            {task.startDate ?? "-"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">
                            {task.dueDate ?? "-"}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="text-xs text-muted-foreground">{estimate || "-"}</span>
                        </TableCell>
                        <TableCell>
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
                        </TableCell>
                        {customFields.map((field) => {
                          const raw = task.customFields[field.id];
                          return (
                            <TableCell key={field.id}>
                              <span className="text-xs text-muted-foreground">
                                {raw === null || raw === undefined || raw === ""
                                  ? "-"
                                  : String(raw)}
                              </span>
                            </TableCell>
                          );
                        })}
                        {!readOnly ? (
                          <TableCell>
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
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </Fragment>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
