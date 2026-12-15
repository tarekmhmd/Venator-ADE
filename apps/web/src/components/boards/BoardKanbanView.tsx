import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  horizontalListSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type {
  Board,
  BoardColumn,
  BoardColumnId,
  BoardTask,
  BoardTaskId,
  EnvironmentId,
  ThreadId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CalendarIcon,
  CheckSquareIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClockIcon,
  CopyIcon,
  GitForkIcon,
  GripVerticalIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
  UserIcon,
} from "lucide-react";
import { useState, type CSSProperties } from "react";

import { cn } from "~/lib/utils";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import {
  BoardPriorityBadge,
  BoardTaskCardExecutionSlot,
  useBoardColumnRoleLabel,
} from "./BoardPresenters";
import {
  canRetryTaskExecution,
  columnWipStatus,
  computeAdjacentColumnTarget,
  computeAdjacentTaskTarget,
  computeColumnDropTarget,
  computeTaskDropTarget,
  formatEstimateMinutes,
  isTaskExecutionActive,
  isTaskInDoneColumn,
  sortColumnsByOrder,
  subtasksForTask,
  type BoardReadinessEntry,
} from "./boards.logic";

const COL_PREFIX = "col:";
const COL_DROP_PREFIX = "col-drop:";
const TASK_PREFIX = "task:";

export interface BoardKanbanViewProps {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly visibleTasks: ReadonlyArray<BoardTask>;
  readonly readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>;
  readonly selectedTaskId: BoardTaskId | null;
  readonly selectedTaskIds: ReadonlySet<BoardTaskId>;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancellingTaskId: BoardTaskId | null;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onToggleTaskSelected: (taskId: BoardTaskId) => void;
  readonly onQuickCreateTask: (columnId: BoardColumnId, title: string) => Promise<boolean>;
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
  readonly onReorderColumn: (
    columnId: BoardColumnId,
    beforeColumnId: BoardColumnId | undefined,
  ) => void;
  readonly onToggleColumnCollapse: (column: BoardColumn) => void;
  readonly onEditColumn: (column: BoardColumn) => void;
  readonly onDeleteColumn: (column: BoardColumn) => void;
  readonly onAddColumn: () => void;
}

function TaskCardBody({
  environmentId,
  board,
  task,
  allTasks,
  readiness,
  selected,
  checked,
  readOnly,
  canRun,
  cancelling,
  columns,
  onSelect,
  onToggleChecked,
  onMoveTask,
  onDuplicateTask,
  onDeleteTask,
  onOpenThread,
  onRunTask,
  onCancelRun,
  dragHandle,
}: {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly task: BoardTask;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly readiness: BoardReadinessEntry | undefined;
  readonly selected: boolean;
  readonly checked: boolean;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancelling: boolean;
  readonly columns: ReadonlyArray<BoardColumn>;
  readonly onSelect: () => void;
  readonly onToggleChecked: () => void;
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
  readonly dragHandle?: React.ReactNode;
}) {
  const gt = useGT();
  const isBlocked = readiness ? !readiness.ready : task.blockedByTaskIds.length > 0;
  const doneChecklist = task.checklist.filter((item) => item.done).length;
  const subtaskCount = subtasksForTask(allTasks, task.id).length;
  const estimateLabel = formatEstimateMinutes(task.estimateMinutes);
  const upTarget = computeAdjacentTaskTarget(allTasks, task.id, "up");
  const downTarget = computeAdjacentTaskTarget(allTasks, task.id, "down");
  const isActiveRun = isTaskExecutionActive(task.executionState);
  const isRetryable = canRetryTaskExecution(task.executionState);
  const isDone = isTaskInDoneColumn(board, task);
  const canOperateRun = canRun && board.archivedAt === null;

  return (
    <div
      data-board-task-card={task.id}
      className={cn(
        "group flex flex-col gap-2 rounded-lg border bg-card p-2.5 text-card-foreground shadow-xs transition-colors",
        selected ? "border-ring ring-1 ring-ring" : "border-border/80 hover:border-border",
      )}
    >
      <div className="flex items-start gap-1.5">
        {!readOnly ? (
          <div className="mt-0.5 flex items-center gap-1">
            <Checkbox
              checked={checked}
              onCheckedChange={onToggleChecked}
              aria-label={gt`Select task ${{ title: task.title }}`}
            />
            {dragHandle}
          </div>
        ) : null}
        <button
          type="button"
          onClick={onSelect}
          className="min-w-0 flex-1 text-left text-sm font-medium leading-snug text-foreground hover:text-primary focus-visible:outline-none focus-visible:underline"
        >
          {task.title}
        </button>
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
              <MenuItem onClick={onSelect}>
                <PencilIcon className="size-3.5" />
                <span>
                  <T>Open details</T>
                </span>
              </MenuItem>
              {canOperateRun && isActiveRun ? (
                <MenuItem disabled={cancelling} onClick={() => onCancelRun(task)}>
                  <SquareIcon className="size-3.5" />
                  <span>
                    <T>Cancel run</T>
                  </span>
                </MenuItem>
              ) : canOperateRun && !isDone ? (
                <MenuItem onClick={() => onRunTask(task)}>
                  {isRetryable ? (
                    <RotateCcwIcon className="size-3.5" />
                  ) : (
                    <PlayIcon className="size-3.5" />
                  )}
                  <span>{isRetryable ? <T>Retry run</T> : <T>Run agent</T>}</span>
                </MenuItem>
              ) : null}
              <MenuItem
                disabled={upTarget === null}
                onClick={() => {
                  if (upTarget) onMoveTask(task.id, upTarget.columnId, upTarget.beforeTaskId);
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
                  if (downTarget) onMoveTask(task.id, downTarget.columnId, downTarget.beforeTaskId);
                }}
              >
                <ArrowDownIcon className="size-3.5" />
                <span>
                  <T>Move down</T>
                </span>
              </MenuItem>
              {columns.length > 1 ? (
                <MenuSub>
                  <MenuSubTrigger>
                    <ArrowRightIcon className="size-3.5" />
                    <span>
                      <T>Move to column</T>
                    </span>
                  </MenuSubTrigger>
                  <MenuSubPopup>
                    {columns.map((column) => (
                      <MenuItem
                        key={column.id}
                        disabled={column.id === task.columnId}
                        onClick={() => onMoveTask(task.id, column.id, undefined)}
                      >
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: column.color }}
                        />
                        <span>{column.name}</span>
                      </MenuItem>
                    ))}
                  </MenuSubPopup>
                </MenuSub>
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
        ) : null}
      </div>

      {task.labels.length > 0 || task.priority !== "none" || isBlocked ? (
        <div className="flex flex-wrap items-center gap-1">
          <BoardPriorityBadge priority={task.priority} />
          {isBlocked ? (
            <Badge size="sm" variant="error">
              <AlertTriangleIcon className="size-3" />
              <span>
                <T>Blocked</T>
              </span>
            </Badge>
          ) : null}
          {task.labels.slice(0, 3).map((label) => (
            <Badge key={label} size="sm" variant="outline">
              {label}
            </Badge>
          ))}
          {task.labels.length > 3 ? (
            <span className="text-2xs text-muted-foreground">+{task.labels.length - 3}</span>
          ) : null}
        </div>
      ) : null}

      <BoardTaskCardExecutionSlot
        board={board}
        task={task}
        readOnly={readOnly}
        environmentId={environmentId}
        canRun={canRun}
        cancelling={cancelling}
        onOpenThread={onOpenThread}
        onRunTask={onRunTask}
        onCancelRun={onCancelRun}
      />

      {task.assigneeLogin ||
      task.dueDate ||
      task.checklist.length > 0 ||
      subtaskCount > 0 ||
      estimateLabel ? (
        <div className="flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
          {task.assigneeLogin ? (
            <span className="inline-flex items-center gap-1">
              <UserIcon className="size-3" />
              <span className="max-w-24 truncate">{task.assigneeLogin}</span>
            </span>
          ) : null}
          {task.dueDate ? (
            <span className="inline-flex items-center gap-1">
              <CalendarIcon className="size-3" />
              <span>{task.dueDate}</span>
            </span>
          ) : null}
          {estimateLabel ? (
            <span className="inline-flex items-center gap-1">
              <ClockIcon className="size-3" />
              <span>{estimateLabel}</span>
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
      ) : null}
    </div>
  );
}

function SortableTaskCard(props: {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly task: BoardTask;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly readiness: BoardReadinessEntry | undefined;
  readonly selected: boolean;
  readonly checked: boolean;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancelling: boolean;
  readonly columns: ReadonlyArray<BoardColumn>;
  readonly onSelect: () => void;
  readonly onToggleChecked: () => void;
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
}) {
  const gt = useGT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `${TASK_PREFIX}${props.task.id}`,
    disabled: props.readOnly,
    data: { type: "task", taskId: props.task.id, columnId: props.task.columnId },
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <TaskCardBody
        {...props}
        dragHandle={
          <button
            type="button"
            className="cursor-grab text-muted-foreground/70 hover:text-foreground active:cursor-grabbing"
            aria-label={gt`Drag task ${{ title: props.task.title }}`}
            {...attributes}
            {...listeners}
          >
            <GripVerticalIcon className="size-3.5" />
          </button>
        }
      />
    </div>
  );
}

function SortableKanbanColumn({
  environmentId,
  board,
  column,
  columns,
  tasks,
  allTasks,
  readinessMap,
  selectedTaskId,
  selectedTaskIds,
  readOnly,
  canRun,
  cancellingTaskId,
  onSelectTask,
  onToggleTaskSelected,
  onQuickCreateTask,
  onMoveTask,
  onDuplicateTask,
  onDeleteTask,
  onOpenThread,
  onRunTask,
  onCancelRun,
  onReorderColumn,
  onToggleColumnCollapse,
  onEditColumn,
  onDeleteColumn,
}: {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly column: BoardColumn;
  readonly columns: ReadonlyArray<BoardColumn>;
  readonly tasks: ReadonlyArray<BoardTask>;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>;
  readonly selectedTaskId: BoardTaskId | null;
  readonly selectedTaskIds: ReadonlySet<BoardTaskId>;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancellingTaskId: BoardTaskId | null;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onToggleTaskSelected: (taskId: BoardTaskId) => void;
  readonly onQuickCreateTask: (columnId: BoardColumnId, title: string) => Promise<boolean>;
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
  readonly onReorderColumn: (
    columnId: BoardColumnId,
    beforeColumnId: BoardColumnId | undefined,
  ) => void;
  readonly onToggleColumnCollapse: (column: BoardColumn) => void;
  readonly onEditColumn: (column: BoardColumn) => void;
  readonly onDeleteColumn: (column: BoardColumn) => void;
}) {
  const gt = useGT();
  const roleLabel = useBoardColumnRoleLabel();
  const [adding, setAdding] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `${COL_PREFIX}${column.id}`,
    disabled: readOnly,
    data: { type: "column", columnId: column.id },
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `${COL_DROP_PREFIX}${column.id}`,
    data: { type: "column-drop", columnId: column.id },
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const wipStatus = columnWipStatus(tasks.length, column.wipLimit);
  const leftTarget = computeAdjacentColumnTarget(columns, column.id, "left");
  const rightTarget = computeAdjacentColumnTarget(columns, column.id, "right");

  const handleCreate = async () => {
    const trimmed = newTitle.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    const created = await onQuickCreateTask(column.id, trimmed);
    setSubmitting(false);
    if (created) {
      setNewTitle("");
      setAdding(false);
    }
  };

  if (column.collapsed) {
    return (
      <div
        ref={setNodeRef}
        style={style}
        data-board-column={column.id}
        className="flex h-full w-11 shrink-0 flex-col items-center gap-2 rounded-xl border border-border/70 bg-muted/30 py-2.5"
      >
        <Button
          size="icon-xs"
          variant="ghost"
          onClick={() => onToggleColumnCollapse(column)}
          aria-label={gt`Expand column ${{ name: column.name }}`}
          disabled={readOnly}
        >
          <ChevronRightIcon className="size-3.5" />
        </Button>
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: column.color }}
        />
        <Badge size="sm" variant={wipStatus === "over-limit" ? "error" : "secondary"}>
          {tasks.length}
        </Badge>
        <span
          className="mt-1 select-none text-xs font-medium text-muted-foreground"
          style={{ writingMode: "vertical-rl" }}
        >
          {column.name}
        </span>
      </div>
    );
  }

  return (
    <section
      ref={setNodeRef}
      style={style}
      data-board-column={column.id}
      aria-label={column.name}
      className={cn(
        "flex h-full w-76 shrink-0 flex-col rounded-xl border bg-muted/25",
        isOver ? "border-ring bg-accent/20" : "border-border/70",
      )}
    >
      <div className="flex items-center gap-1.5 border-b border-border/60 px-2.5 py-2">
        {!readOnly ? (
          <button
            type="button"
            className="cursor-grab text-muted-foreground/70 hover:text-foreground active:cursor-grabbing"
            aria-label={gt`Reorder column ${{ name: column.name }}`}
            {...attributes}
            {...listeners}
          >
            <GripVerticalIcon className="size-3.5" />
          </button>
        ) : null}
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: column.color }}
        />
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
          {column.name}
        </h3>
        <Badge
          size="sm"
          variant={
            wipStatus === "over-limit"
              ? "error"
              : wipStatus === "at-limit"
                ? "warning"
                : "secondary"
          }
        >
          {column.wipLimit !== null ? `${tasks.length}/${column.wipLimit}` : tasks.length}
        </Badge>
        {column.role !== "custom" ? (
          <span className="hidden text-2xs text-muted-foreground sm:inline">
            {roleLabel(column.role)}
          </span>
        ) : null}
        {!readOnly ? (
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Add task to ${{ name: column.name }}`}
              onClick={() => setAdding(true)}
            >
              <PlusIcon className="size-3.5" />
            </Button>
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Column options for ${{ name: column.name }}`}
                  />
                }
              >
                <MoreHorizontalIcon className="size-3.5" />
              </MenuTrigger>
              <MenuPopup align="end">
                <MenuItem onClick={() => onEditColumn(column)}>
                  <PencilIcon className="size-3.5" />
                  <span>
                    <T>Edit column</T>
                  </span>
                </MenuItem>
                <MenuItem
                  disabled={leftTarget === null}
                  onClick={() => {
                    if (leftTarget) onReorderColumn(column.id, leftTarget.beforeColumnId);
                  }}
                >
                  <ArrowLeftIcon className="size-3.5" />
                  <span>
                    <T>Move left</T>
                  </span>
                </MenuItem>
                <MenuItem
                  disabled={rightTarget === null}
                  onClick={() => {
                    if (rightTarget) onReorderColumn(column.id, rightTarget.beforeColumnId);
                  }}
                >
                  <ArrowRightIcon className="size-3.5" />
                  <span>
                    <T>Move right</T>
                  </span>
                </MenuItem>
                <MenuItem onClick={() => onToggleColumnCollapse(column)}>
                  <ChevronLeftIcon className="size-3.5" />
                  <span>
                    <T>Collapse column</T>
                  </span>
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  variant="destructive"
                  disabled={columns.length <= 1}
                  onClick={() => onDeleteColumn(column)}
                >
                  <Trash2Icon className="size-3.5" />
                  <span>
                    <T>Delete column</T>
                  </span>
                </MenuItem>
              </MenuPopup>
            </Menu>
          </>
        ) : null}
      </div>

      <div ref={setDropRef} className="flex min-h-20 flex-1 flex-col gap-2 overflow-y-auto p-2">
        <SortableContext
          items={tasks.map((task) => `${TASK_PREFIX}${task.id}`)}
          strategy={verticalListSortingStrategy}
        >
          {tasks.map((task) => (
            <SortableTaskCard
              key={task.id}
              environmentId={environmentId}
              board={board}
              task={task}
              allTasks={allTasks}
              readiness={readinessMap.get(task.id)}
              selected={selectedTaskId === task.id}
              checked={selectedTaskIds.has(task.id)}
              readOnly={readOnly}
              canRun={canRun}
              cancelling={cancellingTaskId === task.id}
              columns={columns}
              onSelect={() => onSelectTask(task.id)}
              onToggleChecked={() => onToggleTaskSelected(task.id)}
              onMoveTask={onMoveTask}
              onDuplicateTask={onDuplicateTask}
              onDeleteTask={onDeleteTask}
              onOpenThread={onOpenThread}
              onRunTask={onRunTask}
              onCancelRun={onCancelRun}
            />
          ))}
        </SortableContext>

        {adding ? (
          <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-2">
            <Input
              size="sm"
              autoFocus
              value={newTitle}
              onChange={(event) => setNewTitle(event.target.value)}
              placeholder={gt`Task title`}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleCreate();
                } else if (event.key === "Escape") {
                  setAdding(false);
                  setNewTitle("");
                }
              }}
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setAdding(false);
                  setNewTitle("");
                }}
              >
                <T>Cancel</T>
              </Button>
              <Button
                size="xs"
                disabled={submitting || newTitle.trim().length === 0}
                onClick={() => void handleCreate()}
              >
                <T>Add</T>
              </Button>
            </div>
          </div>
        ) : null}

        {tasks.length === 0 && !adding ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border/60 py-6 text-xs text-muted-foreground">
            <T>No tasks</T>
          </div>
        ) : null}
      </div>

      {!readOnly && !adding ? (
        <div className="border-t border-border/50 p-1.5">
          <Button size="xs" variant="ghost" onClick={() => setAdding(true)}>
            <PlusIcon className="size-3.5" />
            <span>
              <T>Add task</T>
            </span>
          </Button>
        </div>
      ) : null}
    </section>
  );
}

export function BoardKanbanView({
  environmentId,
  board,
  allTasks,
  visibleTasks,
  readinessMap,
  selectedTaskId,
  selectedTaskIds,
  readOnly,
  canRun,
  cancellingTaskId,
  onSelectTask,
  onToggleTaskSelected,
  onQuickCreateTask,
  onMoveTask,
  onDuplicateTask,
  onDeleteTask,
  onOpenThread,
  onRunTask,
  onCancelRun,
  onReorderColumn,
  onToggleColumnCollapse,
  onEditColumn,
  onDeleteColumn,
  onAddColumn,
}: BoardKanbanViewProps) {
  const [activeDrag, setActiveDrag] = useState<
    | { readonly kind: "task"; readonly task: BoardTask }
    | { readonly kind: "column"; readonly column: BoardColumn }
    | null
  >(null);

  const orderedColumns = sortColumnsByOrder(board.columns);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const id = String(event.active.id);
    if (id.startsWith(TASK_PREFIX)) {
      const taskId = id.slice(TASK_PREFIX.length) as BoardTaskId;
      const task = allTasks.find((t) => t.id === taskId);
      if (task) setActiveDrag({ kind: "task", task });
    } else if (id.startsWith(COL_PREFIX)) {
      const columnId = id.slice(COL_PREFIX.length) as BoardColumnId;
      const column = orderedColumns.find((c) => c.id === columnId);
      if (column) setActiveDrag({ kind: "column", column });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    if (readOnly || !event.over) return;
    const activeId = String(event.active.id);
    const overId = String(event.over.id);
    if (activeId === overId) return;

    if (activeId.startsWith(COL_PREFIX)) {
      const activeColumnId = activeId.slice(COL_PREFIX.length) as BoardColumnId;
      let overColumnId: BoardColumnId | null = null;
      if (overId.startsWith(COL_PREFIX)) {
        overColumnId = overId.slice(COL_PREFIX.length) as BoardColumnId;
      } else if (overId.startsWith(COL_DROP_PREFIX)) {
        overColumnId = overId.slice(COL_DROP_PREFIX.length) as BoardColumnId;
      } else if (overId.startsWith(TASK_PREFIX)) {
        const overTaskId = overId.slice(TASK_PREFIX.length) as BoardTaskId;
        overColumnId = allTasks.find((t) => t.id === overTaskId)?.columnId ?? null;
      }
      if (!overColumnId) return;
      const target = computeColumnDropTarget(orderedColumns, activeColumnId, overColumnId);
      if (target) onReorderColumn(activeColumnId, target.beforeColumnId);
      return;
    }

    if (activeId.startsWith(TASK_PREFIX)) {
      const activeTaskId = activeId.slice(TASK_PREFIX.length) as BoardTaskId;
      let targetColumnId: BoardColumnId | null = null;
      let overTaskId: BoardTaskId | null = null;

      if (overId.startsWith(TASK_PREFIX)) {
        overTaskId = overId.slice(TASK_PREFIX.length) as BoardTaskId;
        targetColumnId = allTasks.find((t) => t.id === overTaskId)?.columnId ?? null;
      } else if (overId.startsWith(COL_DROP_PREFIX)) {
        targetColumnId = overId.slice(COL_DROP_PREFIX.length) as BoardColumnId;
      } else if (overId.startsWith(COL_PREFIX)) {
        targetColumnId = overId.slice(COL_PREFIX.length) as BoardColumnId;
      }

      if (!targetColumnId) return;
      const moveTarget = computeTaskDropTarget(allTasks, activeTaskId, targetColumnId, overTaskId);
      if (moveTarget) {
        onMoveTask(activeTaskId, moveTarget.columnId, moveTarget.beforeTaskId);
      }
    }
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveDrag(null)}
    >
      <div className="flex h-full min-h-0 flex-1 gap-3 overflow-x-auto p-4">
        <SortableContext
          items={orderedColumns.map((column) => `${COL_PREFIX}${column.id}`)}
          strategy={horizontalListSortingStrategy}
        >
          {orderedColumns.map((column) => {
            const columnTasks = visibleTasks.filter((task) => task.columnId === column.id);
            return (
              <SortableKanbanColumn
                key={column.id}
                environmentId={environmentId}
                board={board}
                column={column}
                columns={orderedColumns}
                tasks={columnTasks}
                allTasks={allTasks}
                readinessMap={readinessMap}
                selectedTaskId={selectedTaskId}
                selectedTaskIds={selectedTaskIds}
                readOnly={readOnly}
                canRun={canRun}
                cancellingTaskId={cancellingTaskId}
                onSelectTask={onSelectTask}
                onToggleTaskSelected={onToggleTaskSelected}
                onQuickCreateTask={onQuickCreateTask}
                onMoveTask={onMoveTask}
                onDuplicateTask={onDuplicateTask}
                onDeleteTask={onDeleteTask}
                onOpenThread={onOpenThread}
                onRunTask={onRunTask}
                onCancelRun={onCancelRun}
                onReorderColumn={onReorderColumn}
                onToggleColumnCollapse={onToggleColumnCollapse}
                onEditColumn={onEditColumn}
                onDeleteColumn={onDeleteColumn}
              />
            );
          })}
        </SortableContext>

        {!readOnly ? (
          <div className="shrink-0">
            <Button variant="outline" size="sm" onClick={onAddColumn}>
              <PlusIcon className="size-3.5" />
              <span>
                <T>Add column</T>
              </span>
            </Button>
          </div>
        ) : null}
      </div>

      <DragOverlay>
        {activeDrag?.kind === "task" ? (
          <div className="w-72 rounded-lg border border-ring bg-card p-2.5 text-sm font-medium text-card-foreground shadow-lg">
            {activeDrag.task.title}
          </div>
        ) : activeDrag?.kind === "column" ? (
          <div className="flex w-72 items-center gap-2 rounded-xl border border-ring bg-card px-3 py-2 text-sm font-medium text-card-foreground shadow-lg">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: activeDrag.column.color }}
            />
            <span>{activeDrag.column.name}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
