import {
  boardFailureMessage,
  extractBoardVersionConflict,
} from "@t3tools/client-runtime/state/boards";
import type {
  Board,
  BoardColumn,
  BoardColumnId,
  BoardCustomField,
  BoardFieldId,
  BoardFilterId,
  BoardId,
  BoardPriority,
  BoardRunResult,
  BoardSavedFilter,
  BoardTask,
  BoardTaskDraft,
  BoardTaskId,
  BoardTaskPatch,
  BoardTemplateId,
  EnvironmentId,
  ThreadId,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import {
  AlertCircleIcon,
  ArchiveIcon,
  DownloadIcon,
  KanbanIcon,
  LockIcon,
  PlusIcon,
  RefreshCwIcon,
  WifiOffIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  boardPopoutsSupported,
  closeBoardPopout,
  openBoardPopout,
  revealBoardPopout,
  useBoardPopout,
  type BoardPopoutRef,
} from "~/boardPopoutStore";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { requestConfirmDialog } from "~/confirmDialog";
import { isElectron } from "~/env";
import { useStableCallback } from "~/hooks/useStableCallback";
import { isEditableFocused } from "~/lib/editableFocus";
import { useOwnerWindow } from "~/lib/ownerWindow";
import {
  boardEnvironment,
  refreshBoardData,
  useBoardActivity,
  useBoardDetail,
  useBoardList,
  useBoardReadPermission,
  useBoardReadiness,
  useBoardRunPermission,
  useBoardSyncPermission,
  useBoardWritePermission,
} from "~/state/boards";
import { useProjects } from "~/state/entities";
import { useEnvironments, usePrimaryEnvironmentId } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import {
  BoardActivityDialog,
  BoardDuplicateDialog,
  BoardFormDialog,
  BoardSettingsDialog,
  ColumnFormDialog,
  CreateTaskDialog,
  DeleteColumnDialog,
  TransferTaskDialog,
  type BoardFormValues,
  type ColumnFormValues,
} from "./BoardDialogs";
import { BoardGithubImportDialog } from "./BoardGithubImportDialog";
import { BoardKanbanView } from "./BoardKanbanView";
import { BoardListView } from "./BoardListView";
import { BoardRoadmapView } from "./BoardRoadmapView";
import { BoardRunDialog, type BoardRunDialogTarget } from "./BoardRunDialog";
import { BoardTableView } from "./BoardTableView";
import { BoardTaskDetailSheet, type BoardProjectOption } from "./BoardTaskDetailSheet";
import { BoardsToolbar } from "./BoardsToolbar";
import {
  buildReadinessMap,
  collectBoardAssignees,
  collectBoardLabels,
  defaultBoardViewState,
  filterTasks,
  prefsToViewState,
  readStoredBoardViewState,
  selectReadyRunnableTasks,
  sortBoardsForSwitcher,
  sortColumnsByOrder,
  sortTasks,
  viewStateToPrefs,
  writeStoredBoardViewState,
  type BoardFilterState,
  type BoardGroupBy,
  type BoardSortField,
  type BoardViewMode,
  type BoardViewState,
} from "./boards.logic";

export interface BoardsSearch {
  readonly environmentId?: EnvironmentId;
  readonly boardId?: BoardId;
  readonly view?: BoardViewMode;
  readonly taskId?: BoardTaskId;
}

export interface BoardsWorkspaceProps {
  readonly initialEnvironmentId?: EnvironmentId;
  readonly initialBoardId?: BoardId;
  readonly initialView?: BoardViewMode;
  readonly initialTaskId?: BoardTaskId;
  readonly isPopout?: boolean;
  readonly onLocationChange?: (next: BoardsSearch) => void;
}

function SaveTemplateDialog({
  open,
  task,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly task: BoardTask | null;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (name: string, task: BoardTask) => Promise<boolean>;
}) {
  const gt = useGT();
  const [name, setName] = useState(task?.title ?? "");

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed || !task || busy) return;
    const ok = await onSubmit(trimmed, task);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open && task !== null} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Save task as template</T>
          </DialogTitle>
          <DialogDescription>
            <T>Reuse this task title, description, priority, labels, and checklist later.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-1">
            <Label>
              <T>Template name</T>
            </Label>
            <Input
              autoFocus
              value={name}
              placeholder={gt`Bug triage template`}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleSave();
                }
              }}
            />
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button disabled={busy || name.trim().length === 0} onClick={() => void handleSave()}>
            <T>Save template</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function PoppedOutBoardState({ boardRef }: { readonly boardRef: BoardPopoutRef }) {
  return (
    <Empty className="flex-1">
      <EmptyHeader>
        <EmptyTitle>
          <T>This board is in its own window</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>Bring it back here or switch to another board from the toolbar.</T>
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center">
        <Button size="sm" onClick={() => closeBoardPopout(boardRef)}>
          <T>Bring back here</T>
        </Button>
        <Button size="sm" variant="outline" onClick={() => revealBoardPopout(boardRef)}>
          <T>Show window</T>
        </Button>
      </EmptyContent>
    </Empty>
  );
}

export function BoardsWorkspace({
  initialEnvironmentId,
  initialBoardId,
  initialView,
  initialTaskId,
  isPopout = false,
  onLocationChange,
}: BoardsWorkspaceProps) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const ownerWindow = useOwnerWindow();
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const { environments, networkStatus } = useEnvironments();
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const projects = useProjects();

  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<EnvironmentId | null>(
    initialEnvironmentId ?? null,
  );
  const [selectedBoardId, setSelectedBoardId] = useState<BoardId | null>(initialBoardId ?? null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<BoardTaskId | null>(initialTaskId ?? null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<ReadonlySet<BoardTaskId>>(() => new Set());
  const [viewStateByBoard, setViewStateByBoard] = useState<
    Readonly<Record<string, BoardViewState>>
  >({});
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);

  // Dialog states (keyed by counter on open so form state resets cleanly without effects)
  const [dialogSeed, setDialogSeed] = useState(0);
  const [boardFormState, setBoardFormState] = useState<{
    readonly open: boolean;
    readonly mode: "create" | "edit";
    readonly board: Board | null;
  }>({ open: false, mode: "create", board: null });
  const [duplicateBoardTarget, setDuplicateBoardTarget] = useState<Board | null>(null);
  const [githubImportOpen, setGithubImportOpen] = useState(false);
  const [columnFormState, setColumnFormState] = useState<{
    readonly open: boolean;
    readonly mode: "create" | "edit";
    readonly column: BoardColumn | null;
  }>({ open: false, mode: "create", column: null });
  const [deleteColumnTarget, setDeleteColumnTarget] = useState<BoardColumn | null>(null);
  const [createTaskState, setCreateTaskState] = useState<{
    readonly open: boolean;
    readonly columnId: BoardColumnId | undefined;
  }>({ open: false, columnId: undefined });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [transferTaskTarget, setTransferTaskTarget] = useState<BoardTask | null>(null);
  const [templateTaskTarget, setTemplateTaskTarget] = useState<BoardTask | null>(null);
  const [runDialogTarget, setRunDialogTarget] = useState<BoardRunDialogTarget | null>(null);
  const [cancellingTaskId, setCancellingTaskId] = useState<BoardTaskId | null>(null);

  const activeEnvironmentId: EnvironmentId | null =
    (selectedEnvironmentId &&
    environments.some((env) => env.environmentId === selectedEnvironmentId)
      ? selectedEnvironmentId
      : null) ??
    primaryEnvironmentId ??
    environments[0]?.environmentId ??
    null;

  const activeEnvironment =
    environments.find((env) => env.environmentId === activeEnvironmentId) ?? null;
  const connectionPhase = activeEnvironment?.connection.phase ?? "offline";
  const isOffline =
    networkStatus === "offline" ||
    connectionPhase === "offline" ||
    connectionPhase === "reconnecting" ||
    connectionPhase === "connecting";

  const canRead = useBoardReadPermission(activeEnvironmentId);
  const canWrite = useBoardWritePermission(activeEnvironmentId);
  const canRun = useBoardRunPermission(activeEnvironmentId);
  const canSync = useBoardSyncPermission(activeEnvironmentId);

  const boardListQuery = useBoardList(activeEnvironmentId, includeArchived);
  const boards = boardListQuery.data ?? [];
  const sortedBoards = sortBoardsForSwitcher(boards);

  const resolvedBoardId: BoardId | null =
    (selectedBoardId && boards.some((board) => board.id === selectedBoardId)
      ? selectedBoardId
      : null) ??
    (initialBoardId && boards.some((board) => board.id === initialBoardId)
      ? initialBoardId
      : null) ??
    sortedBoards[0]?.id ??
    null;

  const boardDetailQuery = useBoardDetail(activeEnvironmentId, resolvedBoardId);
  const readinessQuery = useBoardReadiness(activeEnvironmentId, resolvedBoardId);
  const boardActivityQuery = useBoardActivity(
    activeEnvironmentId,
    resolvedBoardId,
    undefined,
    activityOpen,
  );
  const taskActivityQuery = useBoardActivity(
    activeEnvironmentId,
    resolvedBoardId,
    selectedTaskId ?? undefined,
    selectedTaskId !== null,
  );

  const detail = boardDetailQuery.data;
  const activeBoard: Board | null =
    detail?.board ?? boards.find((board) => board.id === resolvedBoardId) ?? null;
  const allTasks = detail?.tasks ?? [];
  const customFields = detail?.customFields ?? [];
  const templates = detail?.templates ?? [];
  const savedFilters = detail?.savedFilters ?? [];
  const readinessMap = buildReadinessMap(readinessQuery.data);

  const activePopoutRef: BoardPopoutRef | null =
    !isPopout && activeEnvironmentId && activeBoard
      ? { environmentId: activeEnvironmentId, boardId: activeBoard.id }
      : null;
  const activeBoardPopout = useBoardPopout(activePopoutRef);

  const readOnly =
    !canWrite || activeBoard?.source === "github-readonly" || activeBoard?.archivedAt !== null;

  const currentViewState: BoardViewState = (() => {
    if (!activeBoard) return defaultBoardViewState(initialView ?? "kanban");
    const cached = viewStateByBoard[activeBoard.id];
    if (cached) return cached;
    const stored = readStoredBoardViewState(activeBoard.id, activeBoard.defaultView);
    if (stored) {
      return initialView && activeBoard.id === initialBoardId
        ? { ...stored, view: initialView }
        : stored;
    }
    const fromBoard = prefsToViewState(
      activeBoard.viewPrefs,
      initialView && activeBoard.id === initialBoardId ? initialView : activeBoard.defaultView,
    );
    return fromBoard;
  })();

  const updateViewState = (updater: (prev: BoardViewState) => BoardViewState) => {
    if (!activeBoard) return;
    const next = updater(currentViewState);
    setViewStateByBoard((prev) => ({ ...prev, [activeBoard.id]: next }));
    writeStoredBoardViewState(activeBoard.id, next);
    if (next.view !== currentViewState.view && activeEnvironmentId) {
      onLocationChange?.({
        environmentId: activeEnvironmentId,
        boardId: activeBoard.id,
        view: next.view,
        ...(selectedTaskId ? { taskId: selectedTaskId } : {}),
      });
    }
  };

  const filteredTasks = filterTasks(allTasks, currentViewState.filter, readinessMap);
  const visibleTasks = sortTasks(
    filteredTasks,
    currentViewState.sortField,
    currentViewState.sortDirection,
  );
  const availableLabels = collectBoardLabels(allTasks);
  const availableAssignees = collectBoardAssignees(allTasks);

  const activeTask: BoardTask | null = selectedTaskId
    ? (allTasks.find((task) => task.id === selectedTaskId) ?? null)
    : null;
  const readyRunnableTasks = activeBoard
    ? selectReadyRunnableTasks(activeBoard, allTasks, readinessMap)
    : [];

  const projectOptions: ReadonlyArray<BoardProjectOption> = projects
    .filter(
      (project) =>
        project.environmentId === activeEnvironmentId &&
        !project.isScratch &&
        project.archivedAt == null,
    )
    .map((project) => ({ id: project.id, name: project.title }));

  const linkedProject = activeBoard?.projectId
    ? projectOptions.find((project) => project.id === activeBoard.projectId)
    : undefined;

  const writableOtherBoards = boards.filter(
    (board) =>
      board.id !== activeBoard?.id &&
      board.archivedAt === null &&
      board.source !== "github-readonly",
  );

  // Atom commands
  const createBoardCmd = useAtomCommand(boardEnvironment.create, { reportFailure: false });
  const updateBoardCmd = useAtomCommand(boardEnvironment.update, { reportFailure: false });
  const duplicateBoardCmd = useAtomCommand(boardEnvironment.duplicate, { reportFailure: false });
  const archiveBoardCmd = useAtomCommand(boardEnvironment.archive, { reportFailure: false });
  const deleteBoardCmd = useAtomCommand(boardEnvironment.delete, { reportFailure: false });
  const createColumnCmd = useAtomCommand(boardEnvironment.createColumn, { reportFailure: false });
  const updateColumnCmd = useAtomCommand(boardEnvironment.updateColumn, { reportFailure: false });
  const reorderColumnCmd = useAtomCommand(boardEnvironment.reorderColumn, { reportFailure: false });
  const deleteColumnCmd = useAtomCommand(boardEnvironment.deleteColumn, { reportFailure: false });
  const createTaskCmd = useAtomCommand(boardEnvironment.createTask, { reportFailure: false });
  const updateTaskCmd = useAtomCommand(boardEnvironment.updateTask, { reportFailure: false });
  const moveTaskCmd = useAtomCommand(boardEnvironment.moveTask, { reportFailure: false });
  const deleteTaskCmd = useAtomCommand(boardEnvironment.deleteTask, { reportFailure: false });
  const bulkTasksCmd = useAtomCommand(boardEnvironment.bulkTasks, { reportFailure: false });
  const copyTaskCmd = useAtomCommand(boardEnvironment.copyTask, { reportFailure: false });
  const transferTaskCmd = useAtomCommand(boardEnvironment.transferTask, { reportFailure: false });
  const addDependencyCmd = useAtomCommand(boardEnvironment.addDependency, { reportFailure: false });
  const removeDependencyCmd = useAtomCommand(boardEnvironment.removeDependency, {
    reportFailure: false,
  });
  const saveTemplateCmd = useAtomCommand(boardEnvironment.saveTemplate, { reportFailure: false });
  const deleteTemplateCmd = useAtomCommand(boardEnvironment.deleteTemplate, {
    reportFailure: false,
  });
  const saveFilterCmd = useAtomCommand(boardEnvironment.saveFilter, { reportFailure: false });
  const deleteFilterCmd = useAtomCommand(boardEnvironment.deleteFilter, { reportFailure: false });
  const saveFieldCmd = useAtomCommand(boardEnvironment.saveField, { reportFailure: false });
  const deleteFieldCmd = useAtomCommand(boardEnvironment.deleteField, { reportFailure: false });
  const commentCmd = useAtomCommand(boardEnvironment.comment, { reportFailure: false });
  const undoCmd = useAtomCommand(boardEnvironment.undo, { reportFailure: false });
  const cancelRunCmd = useAtomCommand(boardEnvironment.cancelRun, { reportFailure: false });

  const handleFailure = (cause: Parameters<typeof boardFailureMessage>[0]) => {
    const message = boardFailureMessage(cause, m);
    if (extractBoardVersionConflict(cause) !== null) {
      setConflictNotice(message);
    }
    toastManager.add({ type: "error", title: message });
  };

  const confirmDestructive = async (message: string): Promise<boolean> => {
    const pending = requestConfirmDialog(message, { variant: "destructive" });
    if (pending === undefined) return false;
    return await pending;
  };

  const selectBoard = (boardId: BoardId) => {
    setSelectedBoardId(boardId);
    setSelectedTaskId(null);
    setSelectedTaskIds(new Set());
    setConflictNotice(null);
    if (activeEnvironmentId) {
      onLocationChange?.({
        environmentId: activeEnvironmentId,
        boardId,
      });
    }
  };

  const selectTask = (taskId: BoardTaskId | null) => {
    setSelectedTaskId(taskId);
    if (activeEnvironmentId && activeBoard) {
      onLocationChange?.({
        environmentId: activeEnvironmentId,
        boardId: activeBoard.id,
        view: currentViewState.view,
        ...(taskId ? { taskId } : {}),
      });
    }
  };

  const handleSelectEnvironment = (envId: EnvironmentId) => {
    setSelectedEnvironmentId(envId);
    setSelectedBoardId(null);
    setSelectedTaskId(null);
    setSelectedTaskIds(new Set());
    setConflictNotice(null);
    onLocationChange?.({ environmentId: envId });
  };

  const handleRefresh = () => {
    if (!activeEnvironmentId) return;
    setConflictNotice(null);
    refreshBoardData(activeEnvironmentId, activeBoard?.id);
  };

  const handleBoardFormSubmit = async (values: BoardFormValues): Promise<boolean> => {
    if (!activeEnvironmentId) return false;
    setMutating(true);
    setConflictNotice(null);
    if (boardFormState.mode === "create") {
      const result = await createBoardCmd({
        environmentId: activeEnvironmentId,
        input: {
          name: values.name,
          description: values.description,
          color: values.color,
          scope: values.scope,
          projectId: values.projectId,
          defaultView: values.defaultView,
          pinned: values.pinned,
          favorite: values.favorite,
        },
      });
      setMutating(false);
      if (result._tag === "Failure") {
        handleFailure(result.cause);
        return false;
      }
      selectBoard(result.value.board.id);
      toastManager.add({ type: "success", title: gt`Board created` });
      return true;
    }

    const target = boardFormState.board;
    if (!target) {
      setMutating(false);
      return false;
    }
    const result = await updateBoardCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: target.id,
        version: target.version,
        patch: {
          name: values.name,
          description: values.description,
          color: values.color,
          scope: values.scope,
          projectId: values.projectId,
          defaultView: values.defaultView,
          pinned: values.pinned,
          favorite: values.favorite,
        },
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    toastManager.add({ type: "success", title: gt`Board updated` });
    return true;
  };

  const handleDuplicateBoard = async (name: string): Promise<boolean> => {
    if (!activeEnvironmentId || !duplicateBoardTarget) return false;
    setMutating(true);
    const result = await duplicateBoardCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: duplicateBoardTarget.id,
        version: duplicateBoardTarget.version,
        name,
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    selectBoard(result.value.board.id);
    toastManager.add({ type: "success", title: gt`Board duplicated` });
    return true;
  };

  const handleTogglePinBoard = async (board: Board) => {
    if (!activeEnvironmentId) return;
    const result = await updateBoardCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: board.id, version: board.version, patch: { pinned: !board.pinned } },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleToggleFavoriteBoard = async (board: Board) => {
    if (!activeEnvironmentId) return;
    const result = await updateBoardCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: board.id, version: board.version, patch: { favorite: !board.favorite } },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleToggleArchiveBoard = async (board: Board) => {
    if (!activeEnvironmentId) return;
    const archiving = board.archivedAt === null;
    const result = await archiveBoardCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: board.id, version: board.version, archived: archiving },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    toastManager.add({
      type: "success",
      title: archiving ? gt`Board archived` : gt`Board restored`,
    });
  };

  const handleDeleteBoard = async (board: Board) => {
    if (!activeEnvironmentId) return;
    const confirmed = await confirmDestructive(
      gt`Delete board "${{ name: board.name }}"? This removes the local board and all its tasks. Remote GitHub data is never deleted.`,
    );
    if (!confirmed) return;
    const result = await deleteBoardCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: board.id, version: board.version },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    if (activeBoard?.id === board.id) {
      setSelectedBoardId(null);
      setSelectedTaskId(null);
      setSelectedTaskIds(new Set());
    }
    toastManager.add({ type: "success", title: gt`Board deleted` });
  };

  const handleColumnFormSubmit = async (values: ColumnFormValues): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    setMutating(true);
    if (columnFormState.mode === "create") {
      const result = await createColumnCmd({
        environmentId: activeEnvironmentId,
        input: {
          boardId: activeBoard.id,
          version: activeBoard.version,
          name: values.name,
          color: values.color,
          role: values.role,
          wipLimit: values.wipLimit,
        },
      });
      setMutating(false);
      if (result._tag === "Failure") {
        handleFailure(result.cause);
        return false;
      }
      return true;
    }
    const target = columnFormState.column;
    if (!target) {
      setMutating(false);
      return false;
    }
    const result = await updateColumnCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId: target.id,
        patch: {
          name: values.name,
          color: values.color,
          role: values.role,
          wipLimit: values.wipLimit,
        },
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleReorderColumn = async (
    columnId: BoardColumnId,
    beforeColumnId: BoardColumnId | undefined,
  ) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await reorderColumnCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId,
        ...(beforeColumnId ? { beforeColumnId } : {}),
      },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleToggleColumnCollapse = async (column: BoardColumn) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await updateColumnCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId: column.id,
        patch: { collapsed: !column.collapsed },
      },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleConfirmDeleteColumn = async (
    columnId: BoardColumnId,
    moveToColumnId?: BoardColumnId,
  ): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    setMutating(true);
    const result = await deleteColumnCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId,
        ...(moveToColumnId ? { moveToColumnId } : {}),
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleQuickCreateTask = async (
    columnId: BoardColumnId,
    title: string,
  ): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    const result = await createTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId,
        title,
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleCreateTaskSubmit = async (input: {
    readonly columnId: BoardColumnId;
    readonly draft: BoardTaskDraft;
  }): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    setMutating(true);
    const result = await createTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId: input.columnId,
        ...input.draft,
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleUpdateTask = async (taskId: BoardTaskId, patch: BoardTaskPatch): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    const result = await updateTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId,
        patch,
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleMoveTask = async (
    taskId: BoardTaskId,
    columnId: BoardColumnId,
    beforeTaskId?: BoardTaskId,
  ) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await moveTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId,
        columnId,
        ...(beforeTaskId ? { beforeTaskId } : {}),
      },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleDuplicateTask = async (task: BoardTask) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await createTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId: task.columnId,
        title: gt`${{ title: task.title }} (Copy)`,
        descriptionMd: task.descriptionMd,
        priority: task.priority,
        labels: [...task.labels],
        assigneeLogin: task.assigneeLogin,
        projectId: task.projectId,
        repo: task.repo,
        startDate: task.startDate,
        dueDate: task.dueDate,
        estimateMinutes: task.estimateMinutes,
        checklist: task.checklist.map((item) => ({ ...item })),
        references: task.references.map((ref) => ({ ...ref })),
        customFields: { ...task.customFields },
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    toastManager.add({ type: "success", title: gt`Task duplicated` });
  };

  const handleDeleteTask = async (task: BoardTask) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const confirmed = await confirmDestructive(
      gt`Delete task "${{ title: task.title }}"? You can undo this from the board toolbar.`,
    );
    if (!confirmed) return;
    const result = await deleteTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId: task.id,
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    if (selectedTaskId === task.id) selectTask(null);
    setSelectedTaskIds((prev) => {
      if (!prev.has(task.id)) return prev;
      const next = new Set(prev);
      next.delete(task.id);
      return next;
    });
  };

  const handleCreateSubtask = async (parentTask: BoardTask, title: string): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    const result = await createTaskCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        columnId: parentTask.columnId,
        parentTaskId: parentTask.id,
        title,
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleAddDependency = async (
    taskId: BoardTaskId,
    blockedByTaskId: BoardTaskId,
  ): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    const result = await addDependencyCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId,
        blockedByTaskId,
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleRemoveDependency = async (taskId: BoardTaskId, blockedByTaskId: BoardTaskId) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await removeDependencyCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId,
        blockedByTaskId,
      },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleComment = async (taskId: BoardTaskId, text: string): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    const result = await commentCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId,
        text,
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    taskActivityQuery.refresh();
    return true;
  };

  const handleSaveTemplateSubmit = async (name: string, task: BoardTask): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    setMutating(true);
    const result = await saveTemplateCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        name,
        task: {
          title: task.title,
          descriptionMd: task.descriptionMd,
          priority: task.priority,
          labels: [...task.labels],
          assigneeLogin: task.assigneeLogin,
          estimateMinutes: task.estimateMinutes,
          checklist: task.checklist.map((item) => ({ ...item, done: false })),
        },
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    toastManager.add({ type: "success", title: gt`Template saved` });
    return true;
  };

  const handleTransferSubmit = async (input: {
    readonly mode: "copy" | "transfer";
    readonly destinationBoard: Board;
    readonly destinationColumnId: BoardColumnId;
  }): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard || !transferTaskTarget) return false;
    setMutating(true);
    const payload = {
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskId: transferTaskTarget.id,
        destinationBoardId: input.destinationBoard.id,
        destinationVersion: input.destinationBoard.version,
        columnId: input.destinationColumnId,
      },
    };
    const result =
      input.mode === "copy" ? await copyTaskCmd(payload) : await transferTaskCmd(payload);
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    if (input.mode === "transfer" && selectedTaskId === transferTaskTarget.id) {
      selectTask(null);
    }
    toastManager.add({
      type: "success",
      title: input.mode === "copy" ? gt`Task copied to board` : gt`Task moved to board`,
    });
    return true;
  };

  const handleSaveField = async (input: {
    readonly id?: BoardFieldId;
    readonly name: string;
    readonly type: BoardCustomField["type"];
    readonly options: ReadonlyArray<string>;
  }): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    setMutating(true);
    const result = await saveFieldCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        ...(input.id ? { id: input.id } : {}),
        name: input.name,
        type: input.type,
        options: [...input.options],
      },
    });
    setMutating(false);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    return true;
  };

  const handleDeleteField = async (id: BoardFieldId) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await deleteFieldCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: activeBoard.id, version: activeBoard.version, id },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleDeleteTemplate = async (id: BoardTemplateId) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await deleteTemplateCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: activeBoard.id, version: activeBoard.version, id },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleSaveCurrentFilter = async (name: string): Promise<boolean> => {
    if (!activeEnvironmentId || !activeBoard) return false;
    const result = await saveFilterCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        name,
        prefs: viewStateToPrefs(currentViewState),
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return false;
    }
    toastManager.add({ type: "success", title: gt`Saved view created` });
    return true;
  };

  const handleDeleteSavedFilter = async (id: BoardFilterId) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await deleteFilterCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: activeBoard.id, version: activeBoard.version, id },
    });
    if (result._tag === "Failure") handleFailure(result.cause);
  };

  const handleSaveDefaultViewPrefs = async () => {
    if (!activeEnvironmentId || !activeBoard) return;
    const result = await updateBoardCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        patch: {
          defaultView: currentViewState.view,
          viewPrefs: viewStateToPrefs(currentViewState),
        },
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    toastManager.add({ type: "success", title: gt`Board default view updated` });
  };

  const handleUndo = async () => {
    if (!activeEnvironmentId || !activeBoard || readOnly) return;
    const result = await undoCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: activeBoard.id },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    toastManager.add({ type: "success", title: gt`Undid last board action` });
  };

  const handleBulkMove = async (columnId: BoardColumnId) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const ids = [...selectedTaskIds];
    if (ids.length === 0) return;
    const [first, ...rest] = ids;
    if (!first) return;
    const result = await bulkTasksCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskIds: [first, ...rest],
        action: { kind: "move", columnId },
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    setSelectedTaskIds(new Set());
  };

  const handleBulkPriority = async (priority: typeof BoardPriority.Type) => {
    if (!activeEnvironmentId || !activeBoard) return;
    const ids = [...selectedTaskIds];
    if (ids.length === 0) return;
    const [first, ...rest] = ids;
    if (!first) return;
    const result = await bulkTasksCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskIds: [first, ...rest],
        action: { kind: "update", patch: { priority } },
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    setSelectedTaskIds(new Set());
  };

  const handleBulkDelete = async () => {
    if (!activeEnvironmentId || !activeBoard) return;
    const ids = [...selectedTaskIds];
    if (ids.length === 0) return;
    const confirmed = await confirmDestructive(
      gt`Delete ${{ count: ids.length }} selected tasks? You can undo this from the board toolbar.`,
    );
    if (!confirmed) return;
    const [first, ...rest] = ids;
    if (!first) return;
    const result = await bulkTasksCmd({
      environmentId: activeEnvironmentId,
      input: {
        boardId: activeBoard.id,
        version: activeBoard.version,
        taskIds: [first, ...rest],
        action: { kind: "delete" },
      },
    });
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    if (selectedTaskId && selectedTaskIds.has(selectedTaskId)) {
      selectTask(null);
    }
    setSelectedTaskIds(new Set());
  };

  const handleToggleTaskSelected = (taskId: BoardTaskId) => {
    setSelectedTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  const handleToggleAllSelected = (taskIds: ReadonlyArray<BoardTaskId>) => {
    setSelectedTaskIds((prev) => {
      const allSelected = taskIds.length > 0 && taskIds.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(taskIds);
    });
  };

  const handleOpenThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    if (isPopout) {
      void window.desktopBridge?.revealWindow();
    }
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams({ environmentId, threadId }),
    });
  };

  const openCreateBoardDialog = () => {
    setDialogSeed((n) => n + 1);
    setBoardFormState({ open: true, mode: "create", board: null });
  };

  const openEditBoardDialog = (board: Board) => {
    setDialogSeed((n) => n + 1);
    setBoardFormState({ open: true, mode: "edit", board });
  };

  const openCreateColumnDialog = () => {
    setDialogSeed((n) => n + 1);
    setColumnFormState({ open: true, mode: "create", column: null });
  };

  const openEditColumnDialog = (column: BoardColumn) => {
    setDialogSeed((n) => n + 1);
    setColumnFormState({ open: true, mode: "edit", column });
  };

  const openCreateTaskDialog = (columnId?: BoardColumnId) => {
    setDialogSeed((n) => n + 1);
    setCreateTaskState({
      open: true,
      columnId:
        columnId ?? (activeBoard ? sortColumnsByOrder(activeBoard.columns)[0]?.id : undefined),
    });
  };

  const openGithubImportDialog = () => {
    setDialogSeed((n) => n + 1);
    setGithubImportOpen(true);
  };

  const openRunTaskDialog = (task: BoardTask) => {
    setDialogSeed((n) => n + 1);
    setRunDialogTarget({ mode: "task", task });
  };

  const openRunReadyDialog = () => {
    setDialogSeed((n) => n + 1);
    setRunDialogTarget({ mode: "ready", readyTasks: readyRunnableTasks });
  };

  const handleCancelRun = async (task: BoardTask) => {
    if (!activeEnvironmentId || !activeBoard || cancellingTaskId !== null) return;
    setCancellingTaskId(task.id);
    const result = await cancelRunCmd({
      environmentId: activeEnvironmentId,
      input: { boardId: activeBoard.id, taskId: task.id },
    });
    setCancellingTaskId(null);
    if (result._tag === "Failure") {
      handleFailure(result.cause);
      return;
    }
    toastManager.add({
      type: "success",
      title: gt`Cancelled run for "${{ title: task.title }}"`,
    });
  };

  const handleRunCompleted = (result: BoardRunResult) => {
    const queuedCount = result.queued.length;
    const skippedCount = result.skipped.length;
    if (queuedCount > 0 && skippedCount === 0) {
      toastManager.add({
        type: "success",
        title:
          queuedCount === 1
            ? gt`Agent run queued for 1 task`
            : gt`Agent runs queued for ${{ count: queuedCount }} tasks`,
      });
      return;
    }
    if (queuedCount > 0 && skippedCount > 0) {
      toastManager.add({
        type: "info",
        title: gt`Queued ${{ queued: queuedCount }} tasks (${{ skipped: skippedCount }} skipped)`,
      });
      return;
    }
    const firstSkip = result.skipped[0];
    if (!firstSkip) {
      toastManager.add({
        type: "info",
        title: gt`No tasks were queued`,
      });
      return;
    }
    const skipMessage =
      firstSkip.reason === "already-running"
        ? gt`Task already has an active run.`
        : firstSkip.reason === "completed"
          ? gt`Tasks in a Done column cannot be run.`
          : gt`No project is configured for the selected task.`;
    toastManager.add({
      type: "warning",
      title: gt`No tasks were queued`,
      description: skipMessage,
    });
  };

  const handleKeyDown = useStableCallback((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || isCommandPaletteOpen()) return;
    if (isEditableFocused(event.target)) return;
    if (
      boardFormState.open ||
      duplicateBoardTarget !== null ||
      githubImportOpen ||
      columnFormState.open ||
      deleteColumnTarget !== null ||
      createTaskState.open ||
      settingsOpen ||
      activityOpen ||
      transferTaskTarget !== null ||
      templateTaskTarget !== null ||
      runDialogTarget !== null
    ) {
      return;
    }

    if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      searchInputRef.current?.focus();
      return;
    }

    if (
      event.key.toLowerCase() === "n" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      activeBoard &&
      !readOnly
    ) {
      event.preventDefault();
      openCreateTaskDialog();
      return;
    }

    if (
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === "z" &&
      activeBoard &&
      !readOnly
    ) {
      event.preventDefault();
      void handleUndo();
      return;
    }

    if (!event.metaKey && !event.ctrlKey && !event.altKey && activeBoard) {
      if (event.key === "1") {
        event.preventDefault();
        updateViewState((prev) => ({ ...prev, view: "kanban" }));
        return;
      }
      if (event.key === "2") {
        event.preventDefault();
        updateViewState((prev) => ({ ...prev, view: "table" }));
        return;
      }
      if (event.key === "3") {
        event.preventDefault();
        updateViewState((prev) => ({ ...prev, view: "list" }));
        return;
      }
      if (event.key === "4") {
        event.preventDefault();
        updateViewState((prev) => ({ ...prev, view: "roadmap" }));
        return;
      }
    }

    if (event.key === "Escape") {
      if (selectedTaskId !== null) {
        event.preventDefault();
        selectTask(null);
      } else if (selectedTaskIds.size > 0) {
        event.preventDefault();
        setSelectedTaskIds(new Set());
      }
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- registers board keyboard shortcuts on the active window (main or pop-out)
  useEffect(() => {
    ownerWindow.addEventListener("keydown", handleKeyDown);
    return () => {
      ownerWindow.removeEventListener("keydown", handleKeyDown);
    };
  }, [ownerWindow, handleKeyDown]);

  const handleSortFieldFromTable = (field: BoardSortField) => {
    updateViewState((prev) => ({
      ...prev,
      sortField: field,
      sortDirection:
        prev.sortField === field ? (prev.sortDirection === "asc" ? "desc" : "asc") : "asc",
    }));
  };

  const handleApplySavedFilter = (saved: BoardSavedFilter) => {
    updateViewState((prev) => prefsToViewState(saved.prefs, prev.view));
  };

  const isLoadingBoards =
    activeEnvironmentId !== null && boardListQuery.isPending && boards.length === 0;
  const isLoadingDetail =
    activeEnvironmentId !== null &&
    resolvedBoardId !== null &&
    boardDetailQuery.isPending &&
    detail === null;
  const pageError = boardDetailQuery.error ?? boardListQuery.error;

  const content = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground">
      {isPopout && activeBoard ? <title>{activeBoard.name}</title> : null}

      <BoardsToolbar
        electron={isElectron}
        isPopout={isPopout}
        environments={environments.map((env) => ({ id: env.environmentId, label: env.label }))}
        activeEnvironmentId={activeEnvironmentId}
        onSelectEnvironment={handleSelectEnvironment}
        boards={boards}
        activeBoard={activeBoard}
        includeArchived={includeArchived}
        onToggleIncludeArchived={() => setIncludeArchived((prev) => !prev)}
        onSelectBoard={selectBoard}
        onCreateBoard={openCreateBoardDialog}
        onEditBoard={openEditBoardDialog}
        onDuplicateBoard={(board) => {
          setDialogSeed((n) => n + 1);
          setDuplicateBoardTarget(board);
        }}
        onTogglePinBoard={(board) => void handleTogglePinBoard(board)}
        onToggleFavoriteBoard={(board) => void handleToggleFavoriteBoard(board)}
        onToggleArchiveBoard={(board) => void handleToggleArchiveBoard(board)}
        onDeleteBoard={(board) => void handleDeleteBoard(board)}
        onOpenGithubImport={openGithubImportDialog}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenActivity={() => setActivityOpen(true)}
        onOpenCreateTask={() => openCreateTaskDialog()}
        onOpenRunReady={openRunReadyDialog}
        onSelectTask={selectTask}
        onUndo={() => void handleUndo()}
        onRefresh={handleRefresh}
        onPopoutBoard={
          boardPopoutsSupported && !isPopout && activePopoutRef
            ? () => void openBoardPopout(activePopoutRef)
            : null
        }
        refreshing={boardListQuery.isPending || boardDetailQuery.isPending}
        canWrite={canWrite}
        canRun={canRun}
        canSync={canSync}
        readOnly={readOnly}
        readyTaskCount={readyRunnableTasks.length}
        allTasks={allTasks}
        customFields={customFields}
        viewState={currentViewState}
        onChangeView={(view) => updateViewState((prev) => ({ ...prev, view }))}
        onChangeGroupBy={(groupBy: BoardGroupBy) =>
          updateViewState((prev) => ({ ...prev, groupBy }))
        }
        onChangeSortField={(sortField: BoardSortField) =>
          updateViewState((prev) => ({ ...prev, sortField }))
        }
        onToggleSortDirection={() =>
          updateViewState((prev) => ({
            ...prev,
            sortDirection: prev.sortDirection === "asc" ? "desc" : "asc",
          }))
        }
        onChangeFilter={(filter: BoardFilterState) =>
          updateViewState((prev) => ({ ...prev, filter }))
        }
        availableLabels={availableLabels}
        availableAssignees={availableAssignees}
        savedFilters={savedFilters}
        onApplySavedFilter={handleApplySavedFilter}
        onSaveCurrentFilter={handleSaveCurrentFilter}
        onDeleteSavedFilter={(id) => void handleDeleteSavedFilter(id)}
        onSaveDefaultViewPrefs={() => void handleSaveDefaultViewPrefs()}
        searchInputRef={searchInputRef}
        selectedCount={selectedTaskIds.size}
        onBulkMove={(columnId) => void handleBulkMove(columnId)}
        onBulkPriority={(priority) => void handleBulkPriority(priority)}
        onBulkDelete={() => void handleBulkDelete()}
        onClearSelection={() => setSelectedTaskIds(new Set())}
      />

      {/* Contextual status banners */}
      {isOffline ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-warning/30 bg-warning/10 px-4 py-1.5 text-xs text-warning-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <WifiOffIcon className="size-3.5 shrink-0" />
            <T>Connection offline or reconnecting. Board changes require a live connection.</T>
          </span>
          <Button size="xs" variant="outline" onClick={handleRefresh}>
            <T>Retry</T>
          </Button>
        </div>
      ) : null}

      {conflictNotice ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertCircleIcon className="size-3.5 shrink-0" />
            <span>{conflictNotice}</span>
          </span>
          <Button size="xs" variant="outline" onClick={handleRefresh}>
            <T>Refresh now</T>
          </Button>
        </div>
      ) : null}

      {activeBoard?.archivedAt ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <ArchiveIcon className="size-3.5 shrink-0" />
            <T>This board is archived. Restore it to make changes.</T>
          </span>
          {canWrite ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => void handleToggleArchiveBoard(activeBoard)}
            >
              <T>Restore board</T>
            </Button>
          ) : null}
        </div>
      ) : activeBoard?.source === "github-readonly" ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-4 py-1.5 text-xs text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1.5">
            <LockIcon className="size-3.5 shrink-0" />
            <T>This GitHub board is read-only. Duplicate it to create an editable copy.</T>
          </span>
          {canWrite ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setDialogSeed((n) => n + 1);
                setDuplicateBoardTarget(activeBoard);
              }}
            >
              <T>Duplicate board</T>
            </Button>
          ) : null}
        </div>
      ) : activeBoard && (activeBoard.description || linkedProject) ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-border/40 bg-muted/15 px-4 py-1 text-xs text-muted-foreground">
          {linkedProject ? (
            <Badge size="sm" variant="outline">
              {linkedProject.name}
            </Badge>
          ) : null}
          {activeBoard.description ? (
            <span className="min-w-0 truncate">{activeBoard.description}</span>
          ) : null}
        </div>
      ) : null}

      {/* Main workspace body */}
      {activeEnvironmentId === null ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <WifiOffIcon />
            </EmptyMedia>
            <EmptyTitle>
              <T>No environment connected</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>Connect an environment to view and manage project boards.</T>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : !canRead ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LockIcon />
            </EmptyMedia>
            <EmptyTitle>
              <T>Board access is restricted</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>Your current environment permissions do not allow reading boards.</T>
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : isLoadingBoards || isLoadingDetail ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          <Spinner className="size-5" />
          <span>
            <T>Loading boards...</T>
          </span>
        </div>
      ) : pageError && !activeBoard ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlertCircleIcon />
            </EmptyMedia>
            <EmptyTitle>
              <T>Could not load boards</T>
            </EmptyTitle>
            <EmptyDescription>{pageError}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Button size="sm" variant="outline" onClick={handleRefresh}>
              <RefreshCwIcon className="size-3.5" />
              <span>
                <T>Try again</T>
              </span>
            </Button>
          </EmptyContent>
        </Empty>
      ) : activeBoardPopout && activePopoutRef ? (
        <PoppedOutBoardState boardRef={activePopoutRef} />
      ) : !activeBoard ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <KanbanIcon />
            </EmptyMedia>
            <EmptyTitle>
              <T>Create your first board</T>
            </EmptyTitle>
            <EmptyDescription>
              <T>
                Organize work across Kanban, Table, List, and Roadmap views, or import an existing
                GitHub Project.
              </T>
            </EmptyDescription>
          </EmptyHeader>
          {canWrite ? (
            <EmptyContent className="flex-row justify-center">
              <Button size="sm" onClick={openCreateBoardDialog}>
                <PlusIcon className="size-3.5" />
                <span>
                  <T>New board</T>
                </span>
              </Button>
              <Button size="sm" variant="outline" onClick={openGithubImportDialog}>
                <DownloadIcon className="size-3.5" />
                <span>
                  <T>Import from GitHub</T>
                </span>
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      ) : currentViewState.view === "kanban" ? (
        <BoardKanbanView
          environmentId={activeEnvironmentId}
          board={activeBoard}
          allTasks={allTasks}
          visibleTasks={visibleTasks}
          readinessMap={readinessMap}
          selectedTaskId={selectedTaskId}
          selectedTaskIds={selectedTaskIds}
          readOnly={readOnly}
          canRun={canRun}
          cancellingTaskId={cancellingTaskId}
          onSelectTask={selectTask}
          onToggleTaskSelected={handleToggleTaskSelected}
          onQuickCreateTask={handleQuickCreateTask}
          onMoveTask={(taskId, columnId, beforeTaskId) =>
            void handleMoveTask(taskId, columnId, beforeTaskId)
          }
          onDuplicateTask={(task) => void handleDuplicateTask(task)}
          onDeleteTask={(task) => void handleDeleteTask(task)}
          onOpenThread={handleOpenThread}
          onRunTask={openRunTaskDialog}
          onCancelRun={(task) => void handleCancelRun(task)}
          onReorderColumn={(columnId, beforeColumnId) =>
            void handleReorderColumn(columnId, beforeColumnId)
          }
          onToggleColumnCollapse={(column) => void handleToggleColumnCollapse(column)}
          onEditColumn={openEditColumnDialog}
          onDeleteColumn={(column) => setDeleteColumnTarget(column)}
          onAddColumn={openCreateColumnDialog}
        />
      ) : currentViewState.view === "table" ? (
        <BoardTableView
          environmentId={activeEnvironmentId}
          board={activeBoard}
          tasks={visibleTasks}
          customFields={customFields}
          readinessMap={readinessMap}
          groupBy={currentViewState.groupBy}
          sortField={currentViewState.sortField}
          sortDirection={currentViewState.sortDirection}
          selectedTaskId={selectedTaskId}
          selectedTaskIds={selectedTaskIds}
          readOnly={readOnly}
          canRun={canRun}
          cancellingTaskId={cancellingTaskId}
          onChangeSort={handleSortFieldFromTable}
          onSelectTask={selectTask}
          onToggleTaskSelected={handleToggleTaskSelected}
          onToggleAllSelected={handleToggleAllSelected}
          onMoveTask={(taskId, columnId) => void handleMoveTask(taskId, columnId)}
          onChangePriority={(taskId, priority) => void handleUpdateTask(taskId, { priority })}
          onDuplicateTask={(task) => void handleDuplicateTask(task)}
          onDeleteTask={(task) => void handleDeleteTask(task)}
          onOpenThread={handleOpenThread}
          onRunTask={openRunTaskDialog}
          onCancelRun={(task) => void handleCancelRun(task)}
          onOpenCreateTask={openCreateTaskDialog}
        />
      ) : currentViewState.view === "list" ? (
        <BoardListView
          environmentId={activeEnvironmentId}
          board={activeBoard}
          allTasks={allTasks}
          visibleTasks={visibleTasks}
          readinessMap={readinessMap}
          groupBy={currentViewState.groupBy}
          selectedTaskId={selectedTaskId}
          selectedTaskIds={selectedTaskIds}
          readOnly={readOnly}
          canRun={canRun}
          cancellingTaskId={cancellingTaskId}
          onSelectTask={selectTask}
          onToggleTaskSelected={handleToggleTaskSelected}
          onMoveTask={(taskId, columnId, beforeTaskId) =>
            void handleMoveTask(taskId, columnId, beforeTaskId)
          }
          onDuplicateTask={(task) => void handleDuplicateTask(task)}
          onDeleteTask={(task) => void handleDeleteTask(task)}
          onOpenThread={handleOpenThread}
          onRunTask={openRunTaskDialog}
          onCancelRun={(task) => void handleCancelRun(task)}
          onOpenCreateTask={openCreateTaskDialog}
        />
      ) : (
        <BoardRoadmapView
          board={activeBoard}
          tasks={visibleTasks}
          readinessMap={readinessMap}
          selectedTaskId={selectedTaskId}
          readOnly={readOnly}
          onSelectTask={selectTask}
          onScheduleTask={(taskId, startDate, dueDate) =>
            void handleUpdateTask(taskId, { startDate, dueDate })
          }
          onOpenCreateTask={() => openCreateTaskDialog()}
        />
      )}

      {/* Task detail slide-over */}
      {activeEnvironmentId && activeBoard ? (
        <BoardTaskDetailSheet
          open={activeTask !== null}
          environmentId={activeEnvironmentId}
          board={activeBoard}
          task={activeTask}
          allTasks={allTasks}
          customFields={customFields}
          readiness={activeTask ? readinessMap.get(activeTask.id) : undefined}
          activities={taskActivityQuery.data ?? []}
          projects={projectOptions}
          otherBoardsCount={writableOtherBoards.length}
          readOnly={readOnly}
          canRun={canRun}
          cancellingRun={activeTask !== null && cancellingTaskId === activeTask.id}
          onClose={() => selectTask(null)}
          onSelectTask={selectTask}
          onUpdateTask={handleUpdateTask}
          onMoveTask={(taskId, columnId) => void handleMoveTask(taskId, columnId)}
          onCreateSubtask={handleCreateSubtask}
          onAddDependency={handleAddDependency}
          onRemoveDependency={(taskId, depId) => void handleRemoveDependency(taskId, depId)}
          onComment={handleComment}
          onDuplicateTask={(task) => void handleDuplicateTask(task)}
          onSaveAsTemplate={(task) => {
            setDialogSeed((n) => n + 1);
            setTemplateTaskTarget(task);
          }}
          onTransferTask={(task) => {
            setDialogSeed((n) => n + 1);
            setTransferTaskTarget(task);
          }}
          onDeleteTask={(task) => void handleDeleteTask(task)}
          onOpenThread={handleOpenThread}
          onRunTask={openRunTaskDialog}
          onCancelRun={(task) => void handleCancelRun(task)}
        />
      ) : null}

      {/* Dialogs */}
      <BoardFormDialog
        key={`board-form:${dialogSeed}`}
        open={boardFormState.open}
        mode={boardFormState.mode}
        initialBoard={boardFormState.board}
        projects={projectOptions}
        busy={mutating}
        onOpenChange={(open) => setBoardFormState((prev) => ({ ...prev, open }))}
        onSubmit={handleBoardFormSubmit}
      />

      {duplicateBoardTarget ? (
        <BoardDuplicateDialog
          key={`duplicate-board:${dialogSeed}`}
          open
          board={duplicateBoardTarget}
          busy={mutating}
          onOpenChange={(open) => {
            if (!open) setDuplicateBoardTarget(null);
          }}
          onSubmit={handleDuplicateBoard}
        />
      ) : null}

      {activeEnvironmentId ? (
        <BoardGithubImportDialog
          key={`github-import:${dialogSeed}`}
          open={githubImportOpen}
          environmentId={activeEnvironmentId}
          projects={projectOptions}
          onOpenChange={setGithubImportOpen}
          onImported={(board, count) => {
            selectBoard(board.id);
            toastManager.add({
              type: "success",
              title: gt`Imported "${{ name: board.name }}" (${{ count }} tasks)`,
            });
          }}
        />
      ) : null}

      {activeBoard ? (
        <>
          <ColumnFormDialog
            key={`column-form:${dialogSeed}`}
            open={columnFormState.open}
            mode={columnFormState.mode}
            initialColumn={columnFormState.column}
            busy={mutating}
            onOpenChange={(open) => setColumnFormState((prev) => ({ ...prev, open }))}
            onSubmit={handleColumnFormSubmit}
          />

          <DeleteColumnDialog
            key={`delete-column:${deleteColumnTarget?.id ?? "none"}`}
            open={deleteColumnTarget !== null}
            column={deleteColumnTarget}
            columns={activeBoard.columns}
            taskCount={
              deleteColumnTarget
                ? allTasks.filter((task) => task.columnId === deleteColumnTarget.id).length
                : 0
            }
            busy={mutating}
            onOpenChange={(open) => {
              if (!open) setDeleteColumnTarget(null);
            }}
            onConfirm={handleConfirmDeleteColumn}
          />

          <CreateTaskDialog
            key={`create-task:${dialogSeed}`}
            open={createTaskState.open}
            columns={activeBoard.columns}
            defaultColumnId={createTaskState.columnId}
            templates={templates}
            busy={mutating}
            onOpenChange={(open) => setCreateTaskState((prev) => ({ ...prev, open }))}
            onSubmit={handleCreateTaskSubmit}
          />

          <BoardSettingsDialog
            open={settingsOpen}
            customFields={customFields}
            templates={templates}
            savedFilters={savedFilters}
            readOnly={readOnly}
            busy={mutating}
            onOpenChange={setSettingsOpen}
            onSaveField={handleSaveField}
            onDeleteField={(id) => void handleDeleteField(id)}
            onDeleteTemplate={(id) => void handleDeleteTemplate(id)}
            onDeleteFilter={(id) => void handleDeleteSavedFilter(id)}
          />

          <BoardActivityDialog
            open={activityOpen}
            activities={boardActivityQuery.data ?? []}
            tasks={allTasks}
            onOpenChange={setActivityOpen}
            onSelectTask={selectTask}
          />

          <TransferTaskDialog
            key={`transfer-task:${dialogSeed}`}
            open={transferTaskTarget !== null}
            task={transferTaskTarget}
            destinationBoards={writableOtherBoards}
            busy={mutating}
            onOpenChange={(open) => {
              if (!open) setTransferTaskTarget(null);
            }}
            onSubmit={handleTransferSubmit}
          />

          <SaveTemplateDialog
            key={`save-template:${dialogSeed}`}
            open={templateTaskTarget !== null}
            task={templateTaskTarget}
            busy={mutating}
            onOpenChange={(open) => {
              if (!open) setTemplateTaskTarget(null);
            }}
            onSubmit={handleSaveTemplateSubmit}
          />

          {activeEnvironmentId ? (
            <BoardRunDialog
              key={`run-dialog:${dialogSeed}`}
              open={runDialogTarget !== null}
              environmentId={activeEnvironmentId}
              board={activeBoard}
              target={runDialogTarget}
              onOpenChange={(open) => {
                if (!open) setRunDialogTarget(null);
              }}
              onCompleted={handleRunCompleted}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );

  if (isPopout) {
    return content;
  }

  return <SidebarInset className="h-dvh min-h-0 overflow-hidden">{content}</SidebarInset>;
}
