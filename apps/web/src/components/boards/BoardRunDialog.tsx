import { useAtomValue } from "@effect/atom-react";
import { boardFailureMessage } from "@t3tools/client-runtime/state/boards";
import {
  clampManagedRuntimeMode,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  PositiveInt,
  ProviderInstanceId,
  type Board,
  type BoardRunConfig,
  type BoardRunResult,
  type BoardTask,
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type ProviderInteractionMode,
  type RuntimeMode,
  type ThreadId,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  AlertCircleIcon,
  BotIcon,
  GitBranchIcon,
  MessageSquareIcon,
  PlayIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "~/modelSelection";
import {
  providerInstanceEntriesFor,
  resolveProjectDefaultProviderModelSelection,
} from "~/providerInstances";
import { boardEnvironment } from "~/state/boards";
import { useProjects, useVisibleThreadShells } from "~/state/entities";
import { useManagedPolicy } from "~/state/managedPolicy";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { resolveRuntimeModeOptions, runtimeModeOptions } from "../chat/runtimeModeConfig";
import { TraitsPicker } from "../chat/TraitsPicker";
import { SETTINGS_PICKER_TRIGGER_CLASSNAME } from "../settings/settingsLayout";
import { ThreadLinkPicker } from "../ThreadLinkPicker";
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
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { WorktreeBaseBranchPicker } from "../WorktreeBaseBranchPicker";
import { buildBoardRunConfig, canRetryTaskExecution } from "./boards.logic";

export type BoardRunDialogTarget =
  | { readonly mode: "task"; readonly task: BoardTask }
  | { readonly mode: "ready"; readonly readyTasks: ReadonlyArray<BoardTask> };

export interface BoardRunDialogProps {
  readonly open: boolean;
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly target: BoardRunDialogTarget | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCompleted: (result: BoardRunResult) => void;
}

const DEFAULT_MAX_PARALLEL = 3;
const MAX_PARALLEL_LIMIT = 20;
const MAX_INSTRUCTIONS_LENGTH = 20_000;

export function BoardRunDialog({
  open,
  environmentId,
  board,
  target,
  onOpenChange,
  onCompleted,
}: BoardRunDialogProps) {
  const gt = useGT();
  const m = useMessages();
  const settings = useEnvironmentSettings(environmentId);
  const managedPolicy = useManagedPolicy(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  const allProjects = useProjects();
  const threads = useVisibleThreadShells();

  const runTaskCmd = useAtomCommand(boardEnvironment.runTask, { reportFailure: false });
  const runReadyCmd = useAtomCommand(boardEnvironment.runReady, { reportFailure: false });

  const envProjects = allProjects.filter(
    (project) =>
      project.environmentId === environmentId && !project.isScratch && project.archivedAt == null,
  );
  const taskTarget = target?.mode === "task" ? target.task : null;
  const readyTasks = target?.mode === "ready" ? target.readyTasks : [];
  const isRetry = taskTarget !== null && canRetryTaskExecution(taskTarget.executionState);

  const initialProjectId: ProjectId | null =
    taskTarget?.projectId ?? board.projectId ?? envProjects[0]?.id ?? null;

  const [selectedProjectId, setSelectedProjectId] = useState<ProjectId | null>(initialProjectId);
  const [targetKind, setTargetKind] = useState<"new" | "existing">("new");
  const [selectedThreadId, setSelectedThreadId] = useState<ThreadId | null>(
    taskTarget?.lastThreadId ?? null,
  );
  const [useWorktree, setUseWorktree] = useState(true);
  const [baseRef, setBaseRef] = useState("");
  const [startFromOrigin, setStartFromOrigin] = useState(false);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>(() => {
    return clampManagedRuntimeMode(managedPolicy, DEFAULT_RUNTIME_MODE) ?? DEFAULT_RUNTIME_MODE;
  });
  const [interactionMode, setInteractionMode] = useState<ProviderInteractionMode>(
    DEFAULT_PROVIDER_INTERACTION_MODE,
  );
  const [instructions, setInstructions] = useState("");
  const [maxParallelText, setMaxParallelText] = useState(String(DEFAULT_MAX_PARALLEL));
  const [draftModelSelection, setDraftModelSelection] = useState<ModelSelection | null>(() => {
    const assigned = taskTarget?.assignedAgent;
    if (!assigned) return null;
    return createModelSelection(assigned.providerInstanceId, assigned.model, assigned.options);
  });
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedProject =
    selectedProjectId !== null
      ? (envProjects.find((project) => project.id === selectedProjectId) ?? null)
      : null;

  const instanceEntries = providerInstanceEntriesFor(
    providers,
    settings,
    selectedProject?.id ?? null,
  );

  const defaultSelection = resolveProjectDefaultProviderModelSelection(
    providers,
    settings,
    selectedProject?.id ?? null,
  );

  const activeSelection: ModelSelection | null =
    draftModelSelection &&
    instanceEntries.some(
      (entry) => entry.instanceId === draftModelSelection.instanceId && entry.enabled,
    )
      ? draftModelSelection
      : defaultSelection;

  const activeInstanceId =
    activeSelection?.instanceId ??
    instanceEntries[0]?.instanceId ??
    ProviderInstanceId.make("codex");
  const activeModel = activeSelection?.model ?? "";
  const activeEntry = instanceEntries.find((entry) => entry.instanceId === activeInstanceId);
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providers,
    activeInstanceId,
    activeModel,
  );

  const resolvedRuntimeOptions = resolveRuntimeModeOptions(runtimeModeOptions, managedPolicy, m);
  const selectedRuntimeOption =
    resolvedRuntimeOptions.find((option) => option.mode === runtimeMode) ??
    resolvedRuntimeOptions[0];
  const runtimeModeDenied = selectedRuntimeOption?.disabledReason !== undefined;

  const selectedThread =
    selectedThreadId !== null
      ? (threads.find(
          (thread) => thread.environmentId === environmentId && thread.id === selectedThreadId,
        ) ?? null)
      : null;

  const parsedMaxParallel = Number.parseInt(maxParallelText.trim(), 10);
  const maxParallelValid =
    Number.isInteger(parsedMaxParallel) &&
    parsedMaxParallel >= 1 &&
    parsedMaxParallel <= MAX_PARALLEL_LIMIT;

  const usingExistingThread = target?.mode === "task" && targetKind === "existing";
  const effectiveProjectId = selectedProjectId ?? taskTarget?.projectId ?? board.projectId ?? null;
  const needsProject =
    !usingExistingThread &&
    (target?.mode === "task"
      ? effectiveProjectId === null
      : readyTasks.some((task) => !task.projectId && !board.projectId) &&
        selectedProjectId === null);

  const canSubmit =
    target !== null &&
    !submitting &&
    activeSelection !== null &&
    activeSelection.model.trim().length > 0 &&
    !runtimeModeDenied &&
    (!usingExistingThread || selectedThreadId !== null) &&
    !needsProject &&
    (target.mode === "task" || (readyTasks.length > 0 && maxParallelValid));

  const handleSubmit = async () => {
    if (!target || !activeSelection || !canSubmit) return;
    setSubmitting(true);
    setErrorMessage(null);

    const { threadId: _threadId, ...sharedConfig } = buildBoardRunConfig({
      modelSelection: activeSelection,
      runtimeMode,
      interactionMode,
      usingExistingThread,
      selectedThreadId,
      useWorktree,
      baseRef,
      startFromOrigin,
      selectedProjectId,
      instructions,
    });

    if (target.mode === "task") {
      const config: BoardRunConfig = {
        ...sharedConfig,
        ...(usingExistingThread && selectedThreadId !== null ? { threadId: selectedThreadId } : {}),
      };
      const result = await runTaskCmd({
        environmentId,
        input: {
          boardId: board.id,
          taskId: target.task.id,
          // Explicit user click authorizes launching the agent.
          authorize: true,
          config,
        },
      });
      setSubmitting(false);
      if (result._tag === "Failure") {
        setErrorMessage(boardFailureMessage(result.cause, m));
        return;
      }
      onCompleted(result.value);
      onOpenChange(false);
      return;
    }

    const result = await runReadyCmd({
      environmentId,
      input: {
        boardId: board.id,
        // Explicit user click authorizes launching ready tasks.
        authorize: true,
        config: sharedConfig,
        maxParallel: PositiveInt.make(parsedMaxParallel),
      },
    });
    setSubmitting(false);
    if (result._tag === "Failure") {
      setErrorMessage(boardFailureMessage(result.cause, m));
      return;
    }
    onCompleted(result.value);
    onOpenChange(false);
  };

  return (
    <Dialog open={open && target !== null} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {target?.mode === "ready" ? (
              <T>Run ready tasks</T>
            ) : isRetry ? (
              <T>Retry agent run</T>
            ) : (
              <T>Run agent on task</T>
            )}
          </DialogTitle>
          <DialogDescription>
            {target?.mode === "ready" ? (
              <T>
                Launch agents for ready, idle tasks on <Var>{board.name}</Var>. Runs never mark a
                task Done automatically.
              </T>
            ) : taskTarget ? (
              <T>
                Configure how the agent should run for <Var>{taskTarget.title}</Var>.
              </T>
            ) : null}
          </DialogDescription>
        </DialogHeader>

        <DialogPanel>
          <div className="flex flex-col gap-4">
            {errorMessage ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            ) : null}

            {target?.mode === "ready" ? (
              readyTasks.length === 0 ? (
                <div
                  role="status"
                  className="rounded-lg border border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground"
                >
                  <T>
                    There are no ready, idle tasks to run on this board. Tasks in Done columns,
                    blocked tasks, or tasks with prior runs are not included.
                  </T>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-muted/20 p-3">
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-foreground">
                    <span>
                      <T>Ready tasks to queue</T>
                    </span>
                    <Badge size="sm" variant="info">
                      {readyTasks.length}
                    </Badge>
                  </div>
                  <div className="flex max-h-24 flex-col gap-1 overflow-y-auto text-xs text-muted-foreground">
                    {readyTasks.slice(0, 8).map((task) => (
                      <span key={task.id} className="truncate">
                        {task.title}
                      </span>
                    ))}
                    {readyTasks.length > 8 ? (
                      <span>
                        <T>
                          And <Var>{readyTasks.length - 8}</Var> more tasks
                        </T>
                      </span>
                    ) : null}
                  </div>
                </div>
              )
            ) : null}

            {/* Provider & model */}
            <div className="flex flex-col gap-1.5">
              <Label>
                <T>Provider and model</T>
              </Label>
              {activeSelection ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <ProviderModelPicker
                    environmentId={environmentId}
                    workspaceCwd={selectedProject?.workspaceRoot ?? null}
                    activeInstanceId={activeInstanceId}
                    model={activeModel}
                    lockedProvider={null}
                    instanceEntries={instanceEntries}
                    modelOptionsByInstance={modelOptionsByInstance}
                    isComposerOwned={false}
                    disabled={submitting}
                    triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                    onInstanceModelChange={(instanceId, model) => {
                      setDraftModelSelection(createModelSelection(instanceId, model));
                    }}
                  />
                  {activeEntry ? (
                    <TraitsPicker
                      provider={activeEntry.driverKind}
                      models={activeEntry.models}
                      model={activeModel}
                      modelOptions={activeSelection.options ?? []}
                      allowPromptInjectedEffort={false}
                      includePlanAgent={selectsPlanAgent(activeSelection.options)}
                      disabled={submitting}
                      triggerClassName={SETTINGS_PICKER_TRIGGER_CLASSNAME}
                      onModelOptionsChange={(options) => {
                        setDraftModelSelection(
                          createModelSelection(activeInstanceId, activeModel, options),
                        );
                      }}
                    />
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-destructive">
                  <T>
                    No enabled agent providers are available on this environment. Enable a provider
                    in Settings before running tasks.
                  </T>
                </p>
              )}
            </div>

            {/* Thread destination for single task */}
            {target?.mode === "task" ? (
              <div className="flex flex-col gap-2">
                <Label>
                  <T>Destination thread</T>
                </Label>
                <div
                  className="flex flex-wrap gap-1.5"
                  role="group"
                  aria-label={gt`Destination thread`}
                >
                  <Button
                    size="xs"
                    variant={targetKind === "new" ? "secondary" : "outline"}
                    aria-pressed={targetKind === "new"}
                    disabled={submitting}
                    onClick={() => setTargetKind("new")}
                  >
                    <BotIcon className="size-3.5" />
                    <span>
                      <T>Start new thread</T>
                    </span>
                  </Button>
                  <Button
                    size="xs"
                    variant={targetKind === "existing" ? "secondary" : "outline"}
                    aria-pressed={targetKind === "existing"}
                    disabled={submitting}
                    onClick={() => setTargetKind("existing")}
                  >
                    <MessageSquareIcon className="size-3.5" />
                    <span>
                      <T>Assign to existing thread</T>
                    </span>
                  </Button>
                </div>

                {targetKind === "existing" ? (
                  <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/15 p-2.5">
                    {selectedThreadId ? (
                      <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background px-2.5 py-1.5 text-xs">
                        <span className="inline-flex min-w-0 items-center gap-1.5">
                          <MessageSquareIcon className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate font-medium text-foreground">
                            {selectedThread?.title || selectedThreadId}
                          </span>
                        </span>
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt`Clear selected thread`}
                          disabled={submitting}
                          onClick={() => setSelectedThreadId(null)}
                        >
                          <XIcon className="size-3" />
                        </Button>
                      </div>
                    ) : null}
                    <div className="overflow-hidden rounded-md border border-border/60 bg-background">
                      <ThreadLinkPicker
                        environmentId={environmentId}
                        pending={submitting}
                        isLinked={(thread) => thread.id === selectedThreadId}
                        onSelect={(threadId) => setSelectedThreadId(threadId)}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        The task prompt will be queued on the selected thread and run in that
                        thread's project workspace.
                      </T>
                    </p>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Project, runtime mode, interaction mode */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {!usingExistingThread ? (
                <div className="flex flex-col gap-1 sm:col-span-2">
                  <Label>
                    {target?.mode === "ready" ? <T>Fallback project</T> : <T>Project</T>}
                  </Label>
                  {envProjects.length > 0 ? (
                    <Select
                      disabled={submitting}
                      value={selectedProjectId ?? "__none__"}
                      onValueChange={(value) => {
                        setSelectedProjectId(
                          value === "__none__" || !value ? null : (value as ProjectId),
                        );
                        setBaseRef("");
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>{selectedProject?.title ?? gt`Select a project`}</SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="__none__">
                          <T>None</T>
                        </SelectItem>
                        {envProjects.map((project) => (
                          <SelectItem key={project.id} value={project.id}>
                            {project.title}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  ) : (
                    <p className="text-xs text-destructive">
                      <T>
                        No projects found on this environment. Add a project before running agents.
                      </T>
                    </p>
                  )}
                  {needsProject && envProjects.length > 0 ? (
                    <p className="text-xs text-warning-foreground">
                      <T>Choose a project so tasks without an assigned project can run.</T>
                    </p>
                  ) : null}
                </div>
              ) : null}

              {!usingExistingThread ? (
                <>
                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Runtime mode</T>
                    </Label>
                    <Select
                      disabled={submitting}
                      value={runtimeMode}
                      onValueChange={(value) => {
                        if (
                          value === "approval-required" ||
                          value === "auto-accept-edits" ||
                          value === "auto" ||
                          value === "full-access"
                        ) {
                          setRuntimeMode(value);
                        }
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>{selectedRuntimeOption?.label ?? runtimeMode}</SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        {resolvedRuntimeOptions.map((option) => (
                          <SelectItem
                            key={option.mode}
                            value={option.mode}
                            disabled={option.disabledReason !== undefined}
                          >
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                    {selectedRuntimeOption?.disabledReason ? (
                      <p className="text-xs text-destructive">
                        {selectedRuntimeOption.disabledReason}
                      </p>
                    ) : selectedRuntimeOption ? (
                      <p className="text-xs text-muted-foreground">
                        {selectedRuntimeOption.description}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Interaction mode</T>
                    </Label>
                    <Select
                      disabled={submitting}
                      value={interactionMode}
                      onValueChange={(value) => {
                        if (value === "default" || value === "plan") {
                          setInteractionMode(value);
                        }
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>
                          {interactionMode === "plan" ? <T>Plan mode</T> : <T>Default</T>}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="default">
                          <T>Default</T>
                        </SelectItem>
                        <SelectItem value="plan">
                          <T>Plan mode</T>
                        </SelectItem>
                      </SelectPopup>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {interactionMode === "plan" ? (
                        <T>Ask the agent to propose a plan before editing files.</T>
                      ) : (
                        <T>Allow the agent to work directly on the task.</T>
                      )}
                    </p>
                  </div>
                </>
              ) : selectedThread ? (
                <div className="col-span-full flex flex-wrap items-center gap-3 rounded-md border border-border/60 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span>
                      <T>Runtime mode</T>:
                    </span>
                    <Badge size="sm" variant="secondary">
                      {resolvedRuntimeOptions.find(
                        (option) => option.mode === selectedThread.runtimeMode,
                      )?.label ?? selectedThread.runtimeMode}
                    </Badge>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span>
                      <T>Interaction mode</T>:
                    </span>
                    <Badge size="sm" variant="secondary">
                      {selectedThread.interactionMode === "plan" ? (
                        <T>Plan mode</T>
                      ) : (
                        <T>Default</T>
                      )}
                    </Badge>
                  </span>
                </div>
              ) : null}
            </div>

            {/* Isolated worktree and base ref */}
            {!usingExistingThread ? (
              <div className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/15 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-medium text-foreground">
                      <T>Isolated git worktree</T>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      <T>Create a separate worktree per task. Non-git folders run in place.</T>
                    </span>
                  </div>
                  <Switch
                    checked={useWorktree}
                    disabled={submitting}
                    aria-label={gt`Isolated git worktree`}
                    onCheckedChange={setUseWorktree}
                  />
                </div>

                {useWorktree ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <Label>
                        <T>Base ref (optional)</T>
                      </Label>
                      {baseRef ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={submitting}
                          onClick={() => setBaseRef("")}
                        >
                          <T>Use HEAD</T>
                        </Button>
                      ) : null}
                    </div>
                    {selectedProject?.workspaceRoot ? (
                      <WorktreeBaseBranchPicker
                        key={`${environmentId}:${selectedProject.id}`}
                        environmentId={environmentId}
                        cwd={selectedProject.workspaceRoot}
                        value={baseRef}
                        onValueChange={setBaseRef}
                        startFromOrigin={startFromOrigin}
                        onStartFromOriginChange={setStartFromOrigin}
                        disabled={submitting}
                      />
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
                        <Input
                          size="sm"
                          disabled={submitting}
                          value={baseRef}
                          placeholder={gt`HEAD`}
                          aria-label={gt`Base ref`}
                          onChange={(event) => setBaseRef(event.target.value)}
                        />
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Parallel limit for run ready */}
            {target?.mode === "ready" ? (
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Maximum parallel runs</T>
                </Label>
                <div className="w-32">
                  <Input
                    size="sm"
                    type="number"
                    min={1}
                    max={MAX_PARALLEL_LIMIT}
                    disabled={submitting}
                    value={maxParallelText}
                    aria-label={gt`Maximum parallel runs`}
                    onChange={(event) => setMaxParallelText(event.target.value)}
                  />
                </div>
                {!maxParallelValid ? (
                  <p className="text-xs text-destructive">
                    <T>
                      Enter a whole number between 1 and <Var>{MAX_PARALLEL_LIMIT}</Var>.
                    </T>
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Extra instructions */}
            <div className="flex flex-col gap-1">
              <Label>
                <T>Extra instructions (optional)</T>
              </Label>
              <Textarea
                rows={3}
                maxLength={MAX_INSTRUCTIONS_LENGTH}
                disabled={submitting}
                value={instructions}
                placeholder={gt`Add extra context, constraints, or verification steps for the agent`}
                onChange={(event) => setInstructions(event.target.value)}
              />
            </div>
          </div>
        </DialogPanel>

        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={submitting} />}>
            <T>Cancel</T>
          </DialogClose>
          <Button disabled={!canSubmit} onClick={() => void handleSubmit()}>
            {submitting ? (
              <Spinner className="size-3.5" />
            ) : isRetry ? (
              <RotateCcwIcon className="size-3.5" />
            ) : (
              <PlayIcon className="size-3.5" />
            )}
            <span>
              {target?.mode === "ready" ? (
                <T>Run ready tasks</T>
              ) : isRetry ? (
                <T>Retry run</T>
              ) : (
                <T>Run agent</T>
              )}
            </span>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
