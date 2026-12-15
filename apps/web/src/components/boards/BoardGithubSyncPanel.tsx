import {
  boardSyncErrorMessage,
  extractGithubProjectsSyncRpcError,
  githubProjectsSyncFailureMessage,
} from "@t3tools/client-runtime/state/boards";
import {
  BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS,
  type Board,
  type BoardCustomField,
  type BoardSyncErrorCode,
  type BoardSyncMode,
  type BoardSyncState,
  type BoardTask,
  type BoardTaskId,
  type EnvironmentId,
  type GithubProjectsStatusResult,
  type GithubProjectsSyncResult,
} from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircle2Icon,
  ClockIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  InfoIcon,
  LockIcon,
  RefreshCwIcon,
  WifiOffIcon,
} from "lucide-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { boardEnvironment, useBoardGithubStatus } from "~/state/boards";
import { useAtomCommand } from "~/state/use-atom-command";
import {
  formatDateTimeTimestamp,
  formatRelativeTimeLabel,
  formatUpcomingTimestamp,
} from "~/timestampFormat";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Separator } from "../ui/separator";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import {
  BOARD_AUTO_SYNC_INTERVAL_OPTIONS,
  formatConflictValue,
  parseConflictFieldKey,
  syncModeForBoardSource,
} from "./boards.logic";

export interface BoardGithubSyncPanelProps {
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly readOnly: boolean;
  readonly canSync: boolean;
  readonly tasks: ReadonlyArray<BoardTask>;
  readonly customFields: ReadonlyArray<BoardCustomField>;
  readonly onSelectTask?: (taskId: BoardTaskId) => void;
}

export function BoardGithubSyncPanel({
  environmentId,
  board,
  readOnly,
  canSync,
  tasks,
  customFields,
  onSelectTask,
}: BoardGithubSyncPanelProps) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);

  const isLinked = board.source !== "native" || board.githubLink !== undefined;
  const statusQuery = useBoardGithubStatus(environmentId, board.id, isLinked);

  const syncCmd = useAtomCommand(boardEnvironment.githubSync, { reportFailure: false });
  const resolveConflictCmd = useAtomCommand(boardEnvironment.githubResolveConflict, {
    reportFailure: false,
  });
  const setSyncModeCmd = useAtomCommand(boardEnvironment.githubSetSyncMode, {
    reportFailure: false,
  });

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [syncingNow, setSyncingNow] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [resolvingKey, setResolvingKey] = useState<string | null>(null);
  const [actionError, setActionError] = useState<{
    readonly message: string;
    readonly retryAt: string | null;
  } | null>(null);
  const [lastSyncResult, setLastSyncResult] = useState<GithubProjectsSyncResult | null>(null);

  if (!isLinked) return null;

  const statusData: GithubProjectsStatusResult | null = statusQuery.data;
  const syncState: BoardSyncState | null =
    statusData?.syncState ?? lastSyncResult?.syncState ?? null;
  const currentMode: BoardSyncMode = syncState?.mode ?? syncModeForBoardSource(board.source);
  const autoSync = statusData?.autoSync ??
    lastSyncResult?.autoSync ?? {
      enabled: false,
      intervalMs: BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS,
    };
  const unsupportedFields =
    statusData?.unsupportedFields ?? lastSyncResult?.unsupportedFields ?? [];
  const lastRunSummary = statusData?.lastRunSummary ?? lastSyncResult?.summary ?? null;
  const conflicts = syncState?.conflicts ?? [];
  const pendingQueueCount = syncState?.queue.length ?? 0;

  const persistedErrorCode: BoardSyncErrorCode | null =
    statusData?.lastErrorCode ?? lastSyncResult?.lastErrorCode ?? null;
  const persistedErrorMessage: string | null =
    statusData?.lastErrorMessage ?? lastSyncResult?.lastErrorMessage ?? null;
  const retryAt: string | null =
    actionError?.retryAt ?? statusData?.nextRetryAt ?? lastSyncResult?.nextRetryAt ?? null;

  const isSyncing = syncingNow || syncState?.status === "syncing";
  const isArchived = board.archivedAt !== null;
  const controlsDisabled = !canSync || isArchived;
  const isReadonlyMode = currentMode === "readonly" || board.source === "github-readonly";

  const taskTitleById = new Map<BoardTaskId, string>(tasks.map((task) => [task.id, task.title]));

  const syncModeLabel = (mode: BoardSyncMode): string => {
    switch (mode) {
      case "sync":
        return gt`Two-way sync`;
      case "readonly":
        return gt`Read-only mirror`;
      case "import":
        return gt`Manual snapshot`;
    }
  };

  const intervalLabel = (ms: number): string => {
    const minutes = Math.round(ms / 60_000);
    if (minutes < 60) return gt`Every ${{ minutes }} min`;
    const hours = Math.round(minutes / 60);
    return hours === 1 ? gt`Every hour` : gt`Every ${{ hours }} hours`;
  };

  const shortErrorBadgeLabel = (code: BoardSyncErrorCode): string => {
    switch (code) {
      case "auth-expired":
        return gt`Auth expired`;
      case "missing-scope":
        return gt`Missing scope`;
      case "rate-limited":
        return gt`Rate limited`;
      case "offline":
        return gt`Offline`;
      case "not-found":
        return gt`Project missing`;
      case "conflict":
        return gt`Sync conflict`;
      case "partial-failure":
        return gt`Partial sync`;
      case "unknown":
        return gt`Sync error`;
    }
  };

  const conflictFieldLabel = (field: string): string => {
    const parsed = parseConflictFieldKey(field, customFields);
    switch (parsed.kind) {
      case "title":
        return gt`Title`;
      case "descriptionMd":
        return gt`Description`;
      case "status":
        return gt`Status`;
      case "customField":
        return parsed.customFieldName ?? gt`Custom field`;
      case "unknown":
        return field;
    }
  };

  const handleSyncNow = async (force = false) => {
    if (controlsDisabled || isSyncing) return;
    setSyncingNow(true);
    setActionError(null);
    const result = await syncCmd({
      environmentId,
      input: { boardId: board.id, ...(force ? { force: true } : {}) },
    });
    setSyncingNow(false);
    if (result._tag === "Failure") {
      const rpcErr = extractGithubProjectsSyncRpcError(result.cause);
      const message = githubProjectsSyncFailureMessage(result.cause, m);
      setActionError({ message, retryAt: rpcErr?.retryAt ?? null });
      toastManager.add({ type: "error", title: message });
      return;
    }
    setLastSyncResult(result.value);
    if (result.value.summary.conflicts > 0) {
      toastManager.add({
        type: "warning",
        title: gt`GitHub sync finished with ${{ count: result.value.summary.conflicts }} conflicts`,
      });
    } else if (result.value.summary.failed > 0) {
      toastManager.add({
        type: "warning",
        title: gt`GitHub sync completed with ${{ count: result.value.summary.failed }} item failures`,
      });
    } else {
      toastManager.add({ type: "success", title: gt`GitHub board synced` });
    }
  };

  const handleUpdateSyncMode = async (next: {
    readonly mode: BoardSyncMode;
    readonly autoSyncEnabled: boolean;
    readonly autoSyncIntervalMs: number;
  }) => {
    if (controlsDisabled || savingSettings) return;
    setSavingSettings(true);
    setActionError(null);
    const result = await setSyncModeCmd({
      environmentId,
      input: {
        boardId: board.id,
        mode: next.mode,
        autoSyncEnabled: next.autoSyncEnabled,
        autoSyncIntervalMs: next.autoSyncIntervalMs,
      },
    });
    setSavingSettings(false);
    if (result._tag === "Failure") {
      const rpcErr = extractGithubProjectsSyncRpcError(result.cause);
      const message = githubProjectsSyncFailureMessage(result.cause, m);
      setActionError({ message, retryAt: rpcErr?.retryAt ?? null });
      toastManager.add({ type: "error", title: message });
      return;
    }
    toastManager.add({ type: "success", title: gt`GitHub sync settings updated` });
  };

  const handleResolveConflict = async (
    taskId: BoardTaskId,
    field: string,
    resolution: "local" | "remote",
  ) => {
    if (controlsDisabled || resolvingKey !== null) return;
    const key = `${taskId}:${field}`;
    setResolvingKey(key);
    setActionError(null);
    const result = await resolveConflictCmd({
      environmentId,
      input: {
        boardId: board.id,
        taskId,
        field,
        resolution,
      },
    });
    setResolvingKey(null);
    if (result._tag === "Failure") {
      const rpcErr = extractGithubProjectsSyncRpcError(result.cause);
      const message = githubProjectsSyncFailureMessage(result.cause, m);
      setActionError({ message, retryAt: rpcErr?.retryAt ?? null });
      toastManager.add({ type: "error", title: message });
      return;
    }
    toastManager.add({
      type: "success",
      title:
        resolution === "local"
          ? gt`Conflict resolved with local value`
          : gt`Conflict resolved with remote value`,
    });
  };

  const lastSyncedRelative = syncState?.lastSyncedAt
    ? formatRelativeTimeLabel(syncState.lastSyncedAt, undefined, m)
    : null;
  const lastSyncedFull = syncState?.lastSyncedAt
    ? formatDateTimeTimestamp(syncState.lastSyncedAt, timestampFormat)
    : null;
  const retryTimeFormatted = retryAt
    ? formatUpcomingTimestamp(retryAt, timestampFormat, undefined, undefined, m)
    : null;

  const hasError =
    actionError !== null ||
    persistedErrorCode !== null ||
    syncState?.status === "error" ||
    syncState?.status === "offline" ||
    statusQuery.error !== null;

  const triggerVariant =
    conflicts.length > 0 || syncState?.status === "conflict"
      ? "warning"
      : hasError
        ? "destructive"
        : isReadonlyMode || readOnly
          ? "warning"
          : "secondary";

  const triggerLabel = isSyncing
    ? gt`Syncing...`
    : conflicts.length > 0
      ? gt`${{ count: conflicts.length }} conflicts`
      : persistedErrorCode !== null
        ? shortErrorBadgeLabel(persistedErrorCode)
        : syncState?.status === "offline"
          ? gt`Offline`
          : currentMode === "readonly"
            ? gt`GitHub read-only`
            : currentMode === "sync"
              ? gt`GitHub sync`
              : gt`GitHub import`;

  const displayErrorText =
    actionError?.message ??
    (persistedErrorCode !== null
      ? boardSyncErrorMessage(persistedErrorCode, m)
      : statusQuery.error);

  return (
    <div
      data-board-extension="board-header-sync"
      data-board-source={board.source}
      data-sync-status={syncState?.status ?? "idle"}
      className="flex items-center gap-1"
    >
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger
          render={
            <Button size="xs" variant="outline" aria-label={gt`GitHub sync status and settings`} />
          }
        >
          {statusQuery.isPending && statusData === null ? (
            <Spinner className="size-3" />
          ) : isSyncing ? (
            <RefreshCwIcon className="size-3 animate-spin" />
          ) : conflicts.length > 0 ? (
            <AlertTriangleIcon className="size-3 text-warning-foreground" />
          ) : syncState?.status === "offline" ? (
            <WifiOffIcon className="size-3 text-destructive" />
          ) : hasError ? (
            <AlertCircleIcon className="size-3 text-destructive" />
          ) : isReadonlyMode ? (
            <LockIcon className="size-3 text-muted-foreground" />
          ) : (
            <CheckCircle2Icon className="size-3 text-success-foreground" />
          )}
          <Badge size="sm" variant={triggerVariant}>
            {triggerLabel}
          </Badge>
          {!isSyncing && lastSyncedRelative ? (
            <span className="hidden text-2xs text-muted-foreground lg:inline">
              {lastSyncedRelative}
            </span>
          ) : null}
        </PopoverTrigger>

        <PopoverPopup align="start" width="lg">
          <div className="flex max-h-[75vh] flex-col gap-3 overflow-y-auto pr-0.5">
            {/* Header & Sync now */}
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-semibold text-foreground">
                  <T>GitHub Projects sync</T>
                </span>
                <span className="text-xs text-muted-foreground">
                  {statusQuery.isPending && statusData === null ? (
                    <T>Loading sync status...</T>
                  ) : isSyncing ? (
                    <T>Syncing with GitHub...</T>
                  ) : lastSyncedFull ? (
                    <T>
                      Last synced <Var>{lastSyncedFull}</Var>
                    </T>
                  ) : (
                    <T>Never synced yet</T>
                  )}
                </span>
              </div>

              {!controlsDisabled ? (
                <Button size="xs" disabled={isSyncing} onClick={() => void handleSyncNow(false)}>
                  {isSyncing ? (
                    <Spinner className="size-3" />
                  ) : (
                    <RefreshCwIcon className="size-3" />
                  )}
                  <span>
                    <T>Sync now</T>
                  </span>
                </Button>
              ) : null}
            </div>

            {/* Error state */}
            {displayErrorText ? (
              <div
                role="alert"
                className="flex flex-col gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
              >
                <div className="flex items-start gap-1.5">
                  <AlertCircleIcon className="mt-0.5 size-3.5 shrink-0" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="font-medium">{displayErrorText}</span>
                    {persistedErrorMessage && persistedErrorMessage !== displayErrorText ? (
                      <span className="break-words text-destructive/80">
                        {persistedErrorMessage}
                      </span>
                    ) : null}
                  </div>
                </div>
                {retryTimeFormatted ? (
                  <div className="flex items-center gap-1 text-2xs font-medium">
                    <ClockIcon className="size-3 shrink-0" />
                    <span>
                      <T>
                        Retry after <Var>{retryTimeFormatted}</Var>
                      </T>
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Last sync run summary & pending queue */}
            {lastRunSummary || pendingQueueCount > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5 text-2xs text-muted-foreground">
                {lastRunSummary ? (
                  <>
                    <Badge size="sm" variant="outline">
                      <T>
                        Pulled <Var>{lastRunSummary.pulled}</Var>
                      </T>
                    </Badge>
                    <Badge size="sm" variant="outline">
                      <T>
                        Pushed <Var>{lastRunSummary.pushed}</Var>
                      </T>
                    </Badge>
                    {lastRunSummary.createdRemote > 0 ? (
                      <Badge size="sm" variant="outline">
                        <T>
                          Created <Var>{lastRunSummary.createdRemote}</Var>
                        </T>
                      </Badge>
                    ) : null}
                    {lastRunSummary.failed > 0 ? (
                      <Badge size="sm" variant="destructive">
                        <T>
                          Failed <Var>{lastRunSummary.failed}</Var>
                        </T>
                      </Badge>
                    ) : null}
                  </>
                ) : null}
                {pendingQueueCount > 0 ? (
                  <Badge size="sm" variant="warning">
                    <T>
                      <Var>{pendingQueueCount}</Var> pending outbound
                    </T>
                  </Badge>
                ) : null}
              </div>
            ) : null}

            <Separator />

            {/* Sync mode & Auto-sync */}
            <div className="flex flex-col gap-2.5">
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Sync mode</T>
                </Label>
                <Select
                  disabled={controlsDisabled || savingSettings}
                  value={currentMode}
                  onValueChange={(value) => {
                    if (value === "import" || value === "readonly" || value === "sync") {
                      void handleUpdateSyncMode({
                        mode: value,
                        autoSyncEnabled: autoSync.enabled,
                        autoSyncIntervalMs: autoSync.intervalMs,
                      });
                    }
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>{syncModeLabel(currentMode)}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="sync">
                      <T>Two-way sync</T>
                    </SelectItem>
                    <SelectItem value="readonly">
                      <T>Read-only mirror</T>
                    </SelectItem>
                    <SelectItem value="import">
                      <T>Manual snapshot</T>
                    </SelectItem>
                  </SelectPopup>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-medium text-foreground">
                    <T>Auto-sync</T>
                  </span>
                  <span className="text-2xs text-muted-foreground">
                    <T>Off by default. Periodically syncs in the background.</T>
                  </span>
                </div>
                <Switch
                  checked={autoSync.enabled}
                  disabled={controlsDisabled || savingSettings}
                  aria-label={gt`Enable auto-sync`}
                  onCheckedChange={(checked) => {
                    void handleUpdateSyncMode({
                      mode: currentMode,
                      autoSyncEnabled: checked,
                      autoSyncIntervalMs: autoSync.intervalMs,
                    });
                  }}
                />
              </div>

              {autoSync.enabled ? (
                <div className="flex flex-col gap-1">
                  <Label>
                    <T>Auto-sync interval</T>
                  </Label>
                  <Select
                    disabled={controlsDisabled || savingSettings}
                    value={String(autoSync.intervalMs)}
                    onValueChange={(value) => {
                      const parsed = Number.parseInt(String(value ?? ""), 10);
                      if (Number.isFinite(parsed) && parsed > 0) {
                        void handleUpdateSyncMode({
                          mode: currentMode,
                          autoSyncEnabled: true,
                          autoSyncIntervalMs: parsed,
                        });
                      }
                    }}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue>{intervalLabel(autoSync.intervalMs)}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {BOARD_AUTO_SYNC_INTERVAL_OPTIONS.map((ms) => (
                        <SelectItem key={ms} value={String(ms)}>
                          {intervalLabel(ms)}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              ) : null}
            </div>

            <Separator />

            {/* Conflicts */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label>
                  <T>Sync conflicts</T>
                </Label>
                <Badge size="sm" variant={conflicts.length > 0 ? "warning" : "secondary"}>
                  {conflicts.length}
                </Badge>
              </div>

              {conflicts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  <T>No sync conflicts.</T>
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {conflicts.map((conflict) => {
                    const key = `${conflict.taskId}:${conflict.field}`;
                    const taskTitle = taskTitleById.get(conflict.taskId);
                    const localText = formatConflictValue(conflict.field, conflict.local, board);
                    const remoteText = formatConflictValue(conflict.field, conflict.remote, board);
                    const resolvingThis = resolvingKey === key;

                    return (
                      <div
                        key={key}
                        className="flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/5 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            {onSelectTask ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectTask(conflict.taskId);
                                  setPopoverOpen(false);
                                }}
                                className="block max-w-full truncate text-left font-medium text-foreground hover:text-primary hover:underline"
                              >
                                {taskTitle ?? conflict.taskId}
                              </button>
                            ) : (
                              <span className="block truncate font-medium text-foreground">
                                {taskTitle ?? conflict.taskId}
                              </span>
                            )}
                            <span className="text-2xs text-muted-foreground">
                              {conflictFieldLabel(conflict.field)}
                            </span>
                          </div>
                          <span className="shrink-0 text-2xs text-muted-foreground">
                            {formatDateTimeTimestamp(conflict.remoteUpdatedAt, timestampFormat)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5">
                          <div className="rounded-md border border-border/60 bg-background p-2">
                            <span className="block text-2xs font-medium text-muted-foreground">
                              <T>Local value</T>
                            </span>
                            <p className="mt-0.5 max-h-20 overflow-y-auto break-words whitespace-pre-wrap text-xs text-foreground">
                              {localText ?? (
                                <span className="italic text-muted-foreground">
                                  <T>Empty</T>
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="rounded-md border border-border/60 bg-background p-2">
                            <span className="block text-2xs font-medium text-muted-foreground">
                              <T>Remote value</T>
                            </span>
                            <p className="mt-0.5 max-h-20 overflow-y-auto break-words whitespace-pre-wrap text-xs text-foreground">
                              {remoteText ?? (
                                <span className="italic text-muted-foreground">
                                  <T>Empty</T>
                                </span>
                              )}
                            </p>
                          </div>
                        </div>

                        {!controlsDisabled ? (
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={isReadonlyMode || resolvingKey !== null}
                              onClick={() =>
                                void handleResolveConflict(conflict.taskId, conflict.field, "local")
                              }
                            >
                              {resolvingThis ? <Spinner className="size-3" /> : null}
                              <span>
                                <T>Keep local</T>
                              </span>
                            </Button>
                            <Button
                              size="xs"
                              disabled={resolvingKey !== null}
                              onClick={() =>
                                void handleResolveConflict(
                                  conflict.taskId,
                                  conflict.field,
                                  "remote",
                                )
                              }
                            >
                              {resolvingThis ? <Spinner className="size-3" /> : null}
                              <span>
                                <T>Use remote</T>
                              </span>
                            </Button>
                          </div>
                        ) : null}
                        {isReadonlyMode ? (
                          <p className="text-2xs text-muted-foreground">
                            <T>Read-only boards can only accept remote values.</T>
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Unsupported fields */}
            {unsupportedFields.length > 0 ? (
              <>
                <Separator />
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <InfoIcon className="size-3.5 text-muted-foreground" />
                    <Label>
                      <T>Unsupported GitHub fields</T>
                    </Label>
                    <Badge size="sm" variant="outline">
                      {unsupportedFields.length}
                    </Badge>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {unsupportedFields.map((field) => (
                      <div
                        key={`${field.fieldId}:${field.kind}`}
                        className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-foreground">
                            {field.fieldName}
                          </span>
                          <Badge size="sm" variant="outline">
                            {field.kind}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-2xs text-muted-foreground">{field.reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </PopoverPopup>
      </Popover>

      {!controlsDisabled ? (
        <SharedTooltipTrigger
          label={gt`Sync with GitHub now`}
          render={
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Sync with GitHub now`}
              disabled={isSyncing}
              onClick={() => void handleSyncNow(false)}
            >
              <RefreshCwIcon className={isSyncing ? "size-3 animate-spin" : "size-3"} />
            </Button>
          }
        />
      ) : null}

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
