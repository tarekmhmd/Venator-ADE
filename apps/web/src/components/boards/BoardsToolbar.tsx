import type {
  Board,
  BoardColumn,
  BoardColumnId,
  BoardCustomField,
  BoardFilterId,
  BoardId,
  BoardPriority,
  BoardSavedFilter,
  BoardTask,
  BoardTaskId,
  EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowDownIcon,
  ArrowUpDownIcon,
  ArrowUpIcon,
  BookmarkIcon,
  CalendarRangeIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FilterIcon,
  HistoryIcon,
  KanbanIcon,
  LayersIcon,
  ListIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Settings2Icon,
  StarIcon,
  TableIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useState, type RefObject } from "react";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { BoardHeaderSyncSlot, useBoardPriorityLabel } from "./BoardPresenters";
import {
  BOARD_PRIORITIES,
  countActiveFilters,
  DEFAULT_BOARD_FILTER,
  sortBoardsForSwitcher,
  sortColumnsByOrder,
  type BoardFilterState,
  type BoardGroupBy,
  type BoardReadinessFilter,
  type BoardSortField,
  type BoardViewMode,
  type BoardViewState,
} from "./boards.logic";

export interface BoardEnvironmentOption {
  readonly id: EnvironmentId;
  readonly label: string;
}

export interface BoardsToolbarProps {
  readonly electron: boolean;
  readonly isPopout: boolean;
  readonly environments: ReadonlyArray<BoardEnvironmentOption>;
  readonly activeEnvironmentId: EnvironmentId | null;
  readonly onSelectEnvironment: (environmentId: EnvironmentId) => void;
  readonly boards: ReadonlyArray<Board>;
  readonly activeBoard: Board | null;
  readonly includeArchived: boolean;
  readonly onToggleIncludeArchived: () => void;
  readonly onSelectBoard: (boardId: BoardId) => void;
  readonly onCreateBoard: () => void;
  readonly onEditBoard: (board: Board) => void;
  readonly onDuplicateBoard: (board: Board) => void;
  readonly onTogglePinBoard: (board: Board) => void;
  readonly onToggleFavoriteBoard: (board: Board) => void;
  readonly onToggleArchiveBoard: (board: Board) => void;
  readonly onDeleteBoard: (board: Board) => void;
  readonly onOpenGithubImport: () => void;
  readonly onOpenSettings: () => void;
  readonly onOpenActivity: () => void;
  readonly onOpenCreateTask: () => void;
  readonly onOpenRunReady: () => void;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onUndo: () => void;
  readonly onRefresh: () => void;
  readonly onPopoutBoard: (() => void) | null;
  readonly refreshing: boolean;
  readonly canWrite: boolean;
  readonly canRun: boolean;
  readonly canSync: boolean;
  readonly readOnly: boolean;
  readonly readyTaskCount: number;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly customFields: ReadonlyArray<BoardCustomField>;
  readonly viewState: BoardViewState;
  readonly onChangeView: (view: BoardViewMode) => void;
  readonly onChangeGroupBy: (groupBy: BoardGroupBy) => void;
  readonly onChangeSortField: (field: BoardSortField) => void;
  readonly onToggleSortDirection: () => void;
  readonly onChangeFilter: (next: BoardFilterState) => void;
  readonly availableLabels: ReadonlyArray<string>;
  readonly availableAssignees: ReadonlyArray<string>;
  readonly savedFilters: ReadonlyArray<BoardSavedFilter>;
  readonly onApplySavedFilter: (filter: BoardSavedFilter) => void;
  readonly onSaveCurrentFilter: (name: string) => Promise<boolean>;
  readonly onDeleteSavedFilter: (id: BoardFilterId) => void;
  readonly onSaveDefaultViewPrefs: () => void;
  readonly searchInputRef: RefObject<HTMLInputElement | null>;
  readonly selectedCount: number;
  readonly onBulkMove: (columnId: BoardColumnId) => void;
  readonly onBulkPriority: (priority: typeof BoardPriority.Type) => void;
  readonly onBulkDelete: () => void;
  readonly onClearSelection: () => void;
}

const SORT_FIELDS: ReadonlyArray<BoardSortField> = [
  "manual",
  "priority",
  "dueDate",
  "startDate",
  "title",
  "updatedAt",
  "createdAt",
  "estimateMinutes",
];

const GROUP_OPTIONS: ReadonlyArray<BoardGroupBy> = [
  "none",
  "column",
  "priority",
  "assignee",
  "label",
  "executionState",
];

function toggleInList<T>(list: ReadonlyArray<T>, value: T): ReadonlyArray<T> {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function BoardsToolbar({
  electron,
  isPopout,
  environments,
  activeEnvironmentId,
  onSelectEnvironment,
  boards,
  activeBoard,
  includeArchived,
  onToggleIncludeArchived,
  onSelectBoard,
  onCreateBoard,
  onEditBoard,
  onDuplicateBoard,
  onTogglePinBoard,
  onToggleFavoriteBoard,
  onToggleArchiveBoard,
  onDeleteBoard,
  onOpenGithubImport,
  onOpenSettings,
  onOpenActivity,
  onOpenCreateTask,
  onOpenRunReady,
  onSelectTask,
  onUndo,
  onRefresh,
  onPopoutBoard,
  refreshing,
  canWrite,
  canRun,
  canSync,
  readOnly,
  readyTaskCount,
  allTasks,
  customFields,
  viewState,
  onChangeView,
  onChangeGroupBy,
  onChangeSortField,
  onToggleSortDirection,
  onChangeFilter,
  availableLabels,
  availableAssignees,
  savedFilters,
  onApplySavedFilter,
  onSaveCurrentFilter,
  onDeleteSavedFilter,
  onSaveDefaultViewPrefs,
  searchInputRef,
  selectedCount,
  onBulkMove,
  onBulkPriority,
  onBulkDelete,
  onClearSelection,
}: BoardsToolbarProps) {
  const gt = useGT();
  const priorityLabel = useBoardPriorityLabel();
  const [newFilterName, setNewFilterName] = useState("");
  const [savingFilter, setSavingFilter] = useState(false);

  const sortedBoards = sortBoardsForSwitcher(boards);
  const orderedColumns: ReadonlyArray<BoardColumn> = activeBoard
    ? sortColumnsByOrder(activeBoard.columns)
    : [];
  const activeFilterCount = countActiveFilters(viewState.filter);

  const sortLabel = (field: BoardSortField): string => {
    switch (field) {
      case "manual":
        return gt`Manual order`;
      case "priority":
        return gt`Priority`;
      case "dueDate":
        return gt`Due date`;
      case "startDate":
        return gt`Start date`;
      case "title":
        return gt`Title`;
      case "updatedAt":
        return gt`Updated`;
      case "createdAt":
        return gt`Created`;
      case "estimateMinutes":
        return gt`Estimate`;
    }
  };

  const groupLabel = (group: BoardGroupBy): string => {
    switch (group) {
      case "none":
        return gt`No grouping`;
      case "column":
        return gt`Column`;
      case "priority":
        return gt`Priority`;
      case "assignee":
        return gt`Assignee`;
      case "label":
        return gt`Label`;
      case "executionState":
        return gt`Execution state`;
    }
  };

  const handleSaveFilter = async () => {
    const trimmed = newFilterName.trim();
    if (!trimmed || readOnly || savingFilter) return;
    setSavingFilter(true);
    const ok = await onSaveCurrentFilter(trimmed);
    setSavingFilter(false);
    if (ok) setNewFilterName("");
  };

  return (
    <div className="flex shrink-0 flex-col border-b border-border/70 bg-background">
      <WorkspacePageHeader
        electron={electron && !isPopout}
        reserveNativeControls={electron && !isPopout}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 [-webkit-app-region:no-drag]">
          <Menu>
            <MenuTrigger
              render={<Button size="sm" variant="outline" aria-label={gt`Switch board`} />}
            >
              {activeBoard ? (
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: activeBoard.color || "#3b82f6" }}
                />
              ) : (
                <KanbanIcon className="size-3.5 text-muted-foreground" />
              )}
              <span className="max-w-48 truncate font-medium">
                {activeBoard ? activeBoard.name : gt`Boards`}
              </span>
              {activeBoard?.archivedAt ? (
                <Badge size="sm" variant="outline">
                  <T>Archived</T>
                </Badge>
              ) : null}
              <ChevronDownIcon className="size-3.5 text-muted-foreground" />
            </MenuTrigger>
            <MenuPopup align="start">
              {sortedBoards.length === 0 ? (
                <div className="px-2.5 py-2 text-xs text-muted-foreground">
                  <T>No boards yet</T>
                </div>
              ) : (
                sortedBoards.map((board) => (
                  <MenuItem key={board.id} onClick={() => onSelectBoard(board.id)}>
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: board.color || "#3b82f6" }}
                    />
                    <span className="min-w-0 flex-1 truncate">{board.name}</span>
                    {board.pinned ? <PinIcon className="size-3 text-muted-foreground" /> : null}
                    {board.favorite ? (
                      <StarIcon className="size-3 text-warning-foreground" />
                    ) : null}
                    {board.archivedAt ? (
                      <Badge size="sm" variant="outline">
                        <T>Archived</T>
                      </Badge>
                    ) : null}
                    {activeBoard?.id === board.id ? <CheckIcon className="size-3.5" /> : null}
                  </MenuItem>
                ))
              )}
              <MenuSeparator />
              <MenuItem onClick={onToggleIncludeArchived}>
                {includeArchived ? (
                  <CheckIcon className="size-3.5" />
                ) : (
                  <ArchiveIcon className="size-3.5" />
                )}
                <span>
                  <T>Show archived boards</T>
                </span>
              </MenuItem>
              {canWrite ? (
                <>
                  <MenuSeparator />
                  <MenuItem onClick={onCreateBoard}>
                    <PlusIcon className="size-3.5" />
                    <span>
                      <T>New board</T>
                    </span>
                  </MenuItem>
                  <MenuItem onClick={onOpenGithubImport}>
                    <DownloadIcon className="size-3.5" />
                    <span>
                      <T>Import from GitHub</T>
                    </span>
                  </MenuItem>
                </>
              ) : null}
            </MenuPopup>
          </Menu>

          {activeBoard ? (
            <Menu>
              <MenuTrigger
                render={<Button size="icon-sm" variant="ghost" aria-label={gt`Board actions`} />}
              >
                <MoreHorizontalIcon className="size-4" />
              </MenuTrigger>
              <MenuPopup align="start">
                {!readOnly ? (
                  <MenuItem onClick={() => onEditBoard(activeBoard)}>
                    <PencilIcon className="size-3.5" />
                    <span>
                      <T>Edit or rename board</T>
                    </span>
                  </MenuItem>
                ) : null}
                {canWrite ? (
                  <MenuItem onClick={() => onDuplicateBoard(activeBoard)}>
                    <CopyIcon className="size-3.5" />
                    <span>
                      <T>Duplicate board</T>
                    </span>
                  </MenuItem>
                ) : null}
                {!readOnly ? (
                  <>
                    <MenuItem onClick={() => onTogglePinBoard(activeBoard)}>
                      <PinIcon className="size-3.5" />
                      <span>{activeBoard.pinned ? <T>Unpin board</T> : <T>Pin board</T>}</span>
                    </MenuItem>
                    <MenuItem onClick={() => onToggleFavoriteBoard(activeBoard)}>
                      <StarIcon className="size-3.5" />
                      <span>
                        {activeBoard.favorite ? <T>Remove favorite</T> : <T>Mark favorite</T>}
                      </span>
                    </MenuItem>
                  </>
                ) : null}
                {canWrite ? (
                  <MenuItem onClick={() => onToggleArchiveBoard(activeBoard)}>
                    {activeBoard.archivedAt ? (
                      <ArchiveRestoreIcon className="size-3.5" />
                    ) : (
                      <ArchiveIcon className="size-3.5" />
                    )}
                    <span>
                      {activeBoard.archivedAt ? <T>Restore board</T> : <T>Archive board</T>}
                    </span>
                  </MenuItem>
                ) : null}
                <MenuSeparator />
                <MenuItem onClick={onOpenSettings}>
                  <Settings2Icon className="size-3.5" />
                  <span>
                    <T>Fields, templates, and filters</T>
                  </span>
                </MenuItem>
                <MenuItem onClick={onOpenActivity}>
                  <HistoryIcon className="size-3.5" />
                  <span>
                    <T>Board activity</T>
                  </span>
                </MenuItem>
                {canWrite ? (
                  <>
                    <MenuSeparator />
                    <MenuItem variant="destructive" onClick={() => onDeleteBoard(activeBoard)}>
                      <Trash2Icon className="size-3.5" />
                      <span>
                        <T>Delete board</T>
                      </span>
                    </MenuItem>
                  </>
                ) : null}
              </MenuPopup>
            </Menu>
          ) : null}

          {activeBoard ? (
            <BoardHeaderSyncSlot
              board={activeBoard}
              readOnly={readOnly}
              environmentId={activeEnvironmentId}
              canSync={canSync}
              tasks={allTasks}
              customFields={customFields}
              onSelectTask={onSelectTask}
            />
          ) : null}

          {!isPopout && environments.length > 1 && activeEnvironmentId ? (
            <div className="hidden w-40 md:block">
              <Select
                value={activeEnvironmentId}
                onValueChange={(value) => {
                  if (typeof value === "string") {
                    onSelectEnvironment(value as EnvironmentId);
                  }
                }}
              >
                <SelectTrigger size="sm" aria-label={gt`Select environment`}>
                  <SelectValue>
                    {environments.find((env) => env.id === activeEnvironmentId)?.label ?? ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {environments.map((env) => (
                    <SelectItem key={env.id} value={env.id}>
                      {env.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
          {activeBoard && !readOnly ? (
            <SharedTooltipTrigger
              label={gt`Undo last board action`}
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={gt`Undo last board action`}
                  onClick={onUndo}
                >
                  <Undo2Icon className="size-3.5" />
                </Button>
              }
            />
          ) : null}

          <SharedTooltipTrigger
            label={gt`Refresh boards`}
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Refresh boards`}
                disabled={refreshing}
                onClick={onRefresh}
              >
                <RefreshCwIcon className={refreshing ? "size-3.5 animate-spin" : "size-3.5"} />
              </Button>
            }
          />

          {onPopoutBoard ? (
            <SharedTooltipTrigger
              label={gt`Open board in new window`}
              render={
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={gt`Open board in new window`}
                  onClick={onPopoutBoard}
                >
                  <ExternalLinkIcon className="size-3.5" />
                </Button>
              }
            />
          ) : null}

          {activeBoard && canRun && activeBoard.archivedAt === null ? (
            <SharedTooltipTrigger
              label={
                readyTaskCount > 0
                  ? gt`Run all ready idle tasks with a parallel limit`
                  : gt`No ready idle tasks to run`
              }
              render={
                <Button
                  size="sm"
                  variant="outline"
                  disabled={readyTaskCount === 0}
                  onClick={onOpenRunReady}
                >
                  <PlayIcon className="size-3.5" />
                  <span>
                    <T>Run ready</T>
                  </span>
                  {readyTaskCount > 0 ? (
                    <Badge size="sm" variant="info">
                      {readyTaskCount}
                    </Badge>
                  ) : null}
                </Button>
              }
            />
          ) : null}

          {activeBoard && !readOnly ? (
            <Button size="sm" onClick={onOpenCreateTask}>
              <PlusIcon className="size-3.5" />
              <span>
                <T>New task</T>
              </span>
            </Button>
          ) : null}
        </div>
      </WorkspacePageHeader>

      {activeBoard ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              className="flex items-center gap-0.5 rounded-lg border border-border/60 bg-muted/30 p-0.5"
              role="group"
              aria-label={gt`Board view`}
            >
              <Button
                size="xs"
                variant={viewState.view === "kanban" ? "secondary" : "ghost"}
                aria-pressed={viewState.view === "kanban"}
                onClick={() => onChangeView("kanban")}
              >
                <KanbanIcon className="size-3.5" />
                <span>
                  <T>Kanban</T>
                </span>
              </Button>
              <Button
                size="xs"
                variant={viewState.view === "table" ? "secondary" : "ghost"}
                aria-pressed={viewState.view === "table"}
                onClick={() => onChangeView("table")}
              >
                <TableIcon className="size-3.5" />
                <span>
                  <T>Table</T>
                </span>
              </Button>
              <Button
                size="xs"
                variant={viewState.view === "list" ? "secondary" : "ghost"}
                aria-pressed={viewState.view === "list"}
                onClick={() => onChangeView("list")}
              >
                <ListIcon className="size-3.5" />
                <span>
                  <T>List</T>
                </span>
              </Button>
              <Button
                size="xs"
                variant={viewState.view === "roadmap" ? "secondary" : "ghost"}
                aria-pressed={viewState.view === "roadmap"}
                onClick={() => onChangeView("roadmap")}
              >
                <CalendarRangeIcon className="size-3.5" />
                <span>
                  <T>Roadmap</T>
                </span>
              </Button>
            </div>

            <div className="relative flex w-52 items-center">
              <SearchIcon className="pointer-events-none absolute left-2.5 z-10 size-3.5 text-muted-foreground" />
              <div className="w-full pl-6">
                <Input
                  ref={searchInputRef}
                  size="sm"
                  value={viewState.filter.query}
                  placeholder={gt`Filter tasks (/)`}
                  aria-label={gt`Filter tasks`}
                  onChange={(event) =>
                    onChangeFilter({ ...viewState.filter, query: event.target.value })
                  }
                />
              </div>
              {viewState.filter.query ? (
                <div className="absolute right-1 z-10">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Clear search`}
                    onClick={() => onChangeFilter({ ...viewState.filter, query: "" })}
                  >
                    <XIcon className="size-3" />
                  </Button>
                </div>
              ) : null}
            </div>

            <Popover>
              <PopoverTrigger render={<Button size="xs" variant="outline" />}>
                <FilterIcon className="size-3.5" />
                <span>
                  <T>Filter</T>
                </span>
                {activeFilterCount > 0 ? (
                  <Badge size="sm" variant="info">
                    {activeFilterCount}
                  </Badge>
                ) : null}
              </PopoverTrigger>
              <PopoverPopup align="start" width="md">
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">
                      <T>Filters</T>
                    </span>
                    {activeFilterCount > 0 ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => onChangeFilter(DEFAULT_BOARD_FILTER)}
                      >
                        <T>Clear all</T>
                      </Button>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label>
                      <T>Priority</T>
                    </Label>
                    <div className="flex flex-wrap gap-1">
                      {BOARD_PRIORITIES.map((priority) => {
                        const active = viewState.filter.priorities.includes(priority);
                        return (
                          <Button
                            key={priority}
                            size="xs"
                            variant={active ? "secondary" : "outline"}
                            aria-pressed={active}
                            onClick={() =>
                              onChangeFilter({
                                ...viewState.filter,
                                priorities: toggleInList(viewState.filter.priorities, priority),
                              })
                            }
                          >
                            {priorityLabel(priority)}
                          </Button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <Label>
                      <T>Readiness</T>
                    </Label>
                    <div className="flex flex-wrap gap-1">
                      {(["all", "ready", "blocked"] as ReadonlyArray<BoardReadinessFilter>).map(
                        (mode) => (
                          <Button
                            key={mode}
                            size="xs"
                            variant={viewState.filter.readiness === mode ? "secondary" : "outline"}
                            aria-pressed={viewState.filter.readiness === mode}
                            onClick={() => onChangeFilter({ ...viewState.filter, readiness: mode })}
                          >
                            {mode === "all" ? (
                              <T>All</T>
                            ) : mode === "ready" ? (
                              <T>Ready</T>
                            ) : (
                              <T>Blocked</T>
                            )}
                          </Button>
                        ),
                      )}
                    </div>
                  </div>

                  {orderedColumns.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <Label>
                        <T>Columns</T>
                      </Label>
                      <div className="flex flex-wrap gap-1">
                        {orderedColumns.map((col) => {
                          const active = viewState.filter.columnIds.includes(col.id);
                          return (
                            <Button
                              key={col.id}
                              size="xs"
                              variant={active ? "secondary" : "outline"}
                              aria-pressed={active}
                              onClick={() =>
                                onChangeFilter({
                                  ...viewState.filter,
                                  columnIds: toggleInList(viewState.filter.columnIds, col.id),
                                })
                              }
                            >
                              {col.name}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {availableLabels.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <Label>
                        <T>Labels</T>
                      </Label>
                      <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                        {availableLabels.map((label) => {
                          const active = viewState.filter.labels.includes(label);
                          return (
                            <Button
                              key={label}
                              size="xs"
                              variant={active ? "secondary" : "outline"}
                              aria-pressed={active}
                              onClick={() =>
                                onChangeFilter({
                                  ...viewState.filter,
                                  labels: toggleInList(viewState.filter.labels, label),
                                })
                              }
                            >
                              {label}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  {availableAssignees.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      <Label>
                        <T>Assignee</T>
                      </Label>
                      <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                        <Button
                          size="xs"
                          variant={
                            viewState.filter.assignees.includes("__unassigned__")
                              ? "secondary"
                              : "outline"
                          }
                          aria-pressed={viewState.filter.assignees.includes("__unassigned__")}
                          onClick={() =>
                            onChangeFilter({
                              ...viewState.filter,
                              assignees: toggleInList(viewState.filter.assignees, "__unassigned__"),
                            })
                          }
                        >
                          <T>Unassigned</T>
                        </Button>
                        {availableAssignees.map((assignee) => {
                          const active = viewState.filter.assignees.includes(assignee);
                          return (
                            <Button
                              key={assignee}
                              size="xs"
                              variant={active ? "secondary" : "outline"}
                              aria-pressed={active}
                              onClick={() =>
                                onChangeFilter({
                                  ...viewState.filter,
                                  assignees: toggleInList(viewState.filter.assignees, assignee),
                                })
                              }
                            >
                              {assignee}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div className="flex items-center justify-between border-t border-border/50 pt-2">
                    <span className="text-xs text-foreground">
                      <T>Show subtasks</T>
                    </span>
                    <Switch
                      checked={viewState.filter.showSubtasks}
                      aria-label={gt`Show subtasks`}
                      onCheckedChange={(checked) =>
                        onChangeFilter({ ...viewState.filter, showSubtasks: checked })
                      }
                    />
                  </div>
                </div>
              </PopoverPopup>
            </Popover>

            <Menu>
              <MenuTrigger render={<Button size="xs" variant="outline" />}>
                <ArrowUpDownIcon className="size-3.5" />
                <span>{sortLabel(viewState.sortField)}</span>
              </MenuTrigger>
              <MenuPopup align="start">
                {SORT_FIELDS.map((field) => (
                  <MenuItem key={field} onClick={() => onChangeSortField(field)}>
                    <span className="flex-1">{sortLabel(field)}</span>
                    {viewState.sortField === field ? <CheckIcon className="size-3.5" /> : null}
                  </MenuItem>
                ))}
                <MenuSeparator />
                <MenuItem onClick={onToggleSortDirection}>
                  {viewState.sortDirection === "asc" ? (
                    <ArrowUpIcon className="size-3.5" />
                  ) : (
                    <ArrowDownIcon className="size-3.5" />
                  )}
                  <span>
                    {viewState.sortDirection === "asc" ? <T>Ascending</T> : <T>Descending</T>}
                  </span>
                </MenuItem>
              </MenuPopup>
            </Menu>

            {viewState.view === "list" || viewState.view === "table" ? (
              <Menu>
                <MenuTrigger render={<Button size="xs" variant="outline" />}>
                  <LayersIcon className="size-3.5" />
                  <span>{groupLabel(viewState.groupBy)}</span>
                </MenuTrigger>
                <MenuPopup align="start">
                  {GROUP_OPTIONS.map((option) => (
                    <MenuItem key={option} onClick={() => onChangeGroupBy(option)}>
                      <span className="flex-1">{groupLabel(option)}</span>
                      {viewState.groupBy === option ? <CheckIcon className="size-3.5" /> : null}
                    </MenuItem>
                  ))}
                </MenuPopup>
              </Menu>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <Popover>
              <PopoverTrigger render={<Button size="xs" variant="outline" />}>
                <BookmarkIcon className="size-3.5" />
                <span>
                  <T>Saved views</T>
                </span>
                {savedFilters.length > 0 ? (
                  <Badge size="sm" variant="secondary">
                    {savedFilters.length}
                  </Badge>
                ) : null}
              </PopoverTrigger>
              <PopoverPopup align="end" width="sm">
                <div className="flex flex-col gap-3">
                  <span className="text-xs font-semibold text-foreground">
                    <T>Saved views</T>
                  </span>
                  {savedFilters.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      <T>No saved views for this board yet.</T>
                    </p>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {savedFilters.map((saved) => (
                        <div
                          key={saved.id}
                          className="flex items-center justify-between gap-1 rounded-md border border-border/60 px-2 py-1 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onApplySavedFilter(saved)}
                            className="min-w-0 flex-1 truncate text-left font-medium text-foreground hover:text-primary"
                          >
                            {saved.name}
                          </button>
                          {!readOnly ? (
                            <Button
                              size="icon-xs"
                              variant="ghost"
                              aria-label={gt`Delete saved view ${{ name: saved.name }}`}
                              onClick={() => onDeleteSavedFilter(saved.id)}
                            >
                              <XIcon className="size-3" />
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}

                  {!readOnly ? (
                    <div className="flex flex-col gap-2 border-t border-border/50 pt-2">
                      <div className="flex items-center gap-1.5">
                        <Input
                          size="sm"
                          value={newFilterName}
                          placeholder={gt`Save current view as...`}
                          onChange={(event) => setNewFilterName(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") {
                              event.preventDefault();
                              void handleSaveFilter();
                            }
                          }}
                        />
                        <Button
                          size="xs"
                          disabled={savingFilter || newFilterName.trim().length === 0}
                          onClick={() => void handleSaveFilter()}
                        >
                          <T>Save</T>
                        </Button>
                      </div>
                      <Button size="xs" variant="outline" onClick={onSaveDefaultViewPrefs}>
                        <T>Set as board default view</T>
                      </Button>
                    </div>
                  ) : null}
                </div>
              </PopoverPopup>
            </Popover>
          </div>
        </div>
      ) : null}

      {activeBoard && selectedCount > 0 && !readOnly ? (
        <div
          role="region"
          aria-label={gt`Bulk task actions`}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 bg-muted/40 px-4 py-1.5 text-xs"
        >
          <div className="flex items-center gap-2 font-medium text-foreground">
            <T>
              <Var>{selectedCount}</Var> selected
            </T>
            <Button size="xs" variant="ghost" onClick={onClearSelection}>
              <T>Clear</T>
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Menu>
              <MenuTrigger render={<Button size="xs" variant="outline" />}>
                <T>Move to column</T>
              </MenuTrigger>
              <MenuPopup align="end">
                {orderedColumns.map((col) => (
                  <MenuItem key={col.id} onClick={() => onBulkMove(col.id)}>
                    {col.name}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>

            <Menu>
              <MenuTrigger render={<Button size="xs" variant="outline" />}>
                <T>Set priority</T>
              </MenuTrigger>
              <MenuPopup align="end">
                {BOARD_PRIORITIES.map((priority) => (
                  <MenuItem key={priority} onClick={() => onBulkPriority(priority)}>
                    {priorityLabel(priority)}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>

            <Button size="xs" variant="destructive-outline" onClick={onBulkDelete}>
              <Trash2Icon className="size-3" />
              <span>
                <T>Delete selected</T>
              </span>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
