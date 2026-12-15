import type {
  Board,
  BoardActivity,
  BoardColumn,
  BoardColumnId,
  BoardCustomField,
  BoardFieldId,
  BoardPriority,
  BoardTask,
  BoardTaskId,
  BoardTaskPatch,
  BoardTaskReference,
  EnvironmentId,
  ProjectId,
  ThreadId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import {
  AlertTriangleIcon,
  ArrowRightLeftIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileCodeIcon,
  GitBranchIcon,
  Link2Icon,
  PaperclipIcon,
  PlusIcon,
  SaveIcon,
  SendIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import ChatMarkdown from "../ChatMarkdown";
import { IssueGlyph } from "../issue/issuePresentation";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Separator } from "../ui/separator";
import { Sheet, SheetDescription, SheetHeader, SheetPopup, SheetTitle } from "../ui/sheet";
import { Textarea } from "../ui/textarea";
import {
  BoardTaskDetailExecutionSection,
  useBoardActivityKindLabel,
  useBoardPriorityLabel,
} from "./BoardPresenters";
import {
  BOARD_PRIORITIES,
  sortColumnsByOrder,
  subtasksForTask,
  wouldCreateDependencyCycle,
  type BoardReadinessEntry,
} from "./boards.logic";

export interface BoardProjectOption {
  readonly id: ProjectId;
  readonly name: string;
}

export interface BoardTaskDetailSheetProps {
  readonly open: boolean;
  readonly environmentId: EnvironmentId;
  readonly board: Board;
  readonly task: BoardTask | null;
  readonly allTasks: ReadonlyArray<BoardTask>;
  readonly customFields: ReadonlyArray<BoardCustomField>;
  readonly readiness: BoardReadinessEntry | undefined;
  readonly activities: ReadonlyArray<BoardActivity>;
  readonly projects: ReadonlyArray<BoardProjectOption>;
  readonly otherBoardsCount: number;
  readonly readOnly: boolean;
  readonly canRun: boolean;
  readonly cancellingRun: boolean;
  readonly onClose: () => void;
  readonly onSelectTask: (taskId: BoardTaskId) => void;
  readonly onUpdateTask: (taskId: BoardTaskId, patch: BoardTaskPatch) => Promise<boolean>;
  readonly onMoveTask: (taskId: BoardTaskId, columnId: BoardColumnId) => void;
  readonly onCreateSubtask: (parentTask: BoardTask, title: string) => Promise<boolean>;
  readonly onAddDependency: (taskId: BoardTaskId, blockedByTaskId: BoardTaskId) => Promise<boolean>;
  readonly onRemoveDependency: (taskId: BoardTaskId, blockedByTaskId: BoardTaskId) => void;
  readonly onComment: (taskId: BoardTaskId, text: string) => Promise<boolean>;
  readonly onDuplicateTask: (task: BoardTask) => void;
  readonly onSaveAsTemplate: (task: BoardTask) => void;
  readonly onTransferTask: (task: BoardTask) => void;
  readonly onDeleteTask: (task: BoardTask) => void;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
  readonly onRunTask: (task: BoardTask) => void;
  readonly onCancelRun: (task: BoardTask) => void;
}

function TaskDetailContent({
  environmentId,
  board,
  task,
  allTasks,
  customFields,
  readiness,
  activities,
  projects,
  otherBoardsCount,
  readOnly,
  canRun,
  cancellingRun,
  onSelectTask,
  onUpdateTask,
  onMoveTask,
  onCreateSubtask,
  onAddDependency,
  onRemoveDependency,
  onComment,
  onDuplicateTask,
  onSaveAsTemplate,
  onTransferTask,
  onDeleteTask,
  onOpenThread,
  onRunTask,
  onCancelRun,
}: Omit<BoardTaskDetailSheetProps, "open" | "onClose" | "task"> & {
  readonly task: BoardTask;
}) {
  const gt = useGT();
  const priorityLabel = useBoardPriorityLabel();
  const activityKindLabel = useBoardActivityKindLabel();

  const [titleDraft, setTitleDraft] = useState(task.title);
  const [descriptionDraft, setDescriptionDraft] = useState(task.descriptionMd);
  const [editingDescription, setEditingDescription] = useState(false);
  const [assigneeDraft, setAssigneeDraft] = useState(task.assigneeLogin ?? "");
  const [repoDraft, setRepoDraft] = useState(task.repo ?? "");
  const [estimateDraft, setEstimateDraft] = useState(
    task.estimateMinutes !== null ? String(task.estimateMinutes) : "",
  );
  const [newLabel, setNewLabel] = useState("");
  const [newChecklistText, setNewChecklistText] = useState("");
  const [newSubtaskTitle, setNewSubtaskTitle] = useState("");
  const [selectedDependencyId, setSelectedDependencyId] = useState<string>("");
  const [dependencyError, setDependencyError] = useState<string | null>(null);
  const [newRefKind, setNewRefKind] = useState<(typeof BoardTaskReference.Type)["kind"]>("url");
  const [newRefValue, setNewRefValue] = useState("");
  const [newRefLabel, setNewRefLabel] = useState("");
  const [newBranch, setNewBranch] = useState(task.links.branch ?? "");
  const [newGithubIssue, setNewGithubIssue] = useState(task.links.githubIssue ?? "");
  const [commentText, setCommentText] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  const orderedColumns = sortColumnsByOrder(board.columns);
  const currentColumn = orderedColumns.find((col) => col.id === task.columnId);
  const taskById = new Map<BoardTaskId, BoardTask>(allTasks.map((t) => [t.id, t]));
  const subtasks = subtasksForTask(allTasks, task.id);
  const parentTask = task.parentTaskId ? taskById.get(task.parentTaskId) : undefined;
  const isBlocked = readiness ? !readiness.ready : task.blockedByTaskIds.length > 0;
  const unresolvedSet = new Set(readiness?.unresolved ?? task.blockedByTaskIds);

  const dependencyCandidates = allTasks.filter(
    (candidate) => candidate.id !== task.id && !task.blockedByTaskIds.includes(candidate.id),
  );

  const saveTitle = () => {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === task.title || readOnly) {
      setTitleDraft(task.title);
      return;
    }
    void onUpdateTask(task.id, { title: trimmed });
  };

  const saveDescription = async () => {
    if (readOnly) return;
    if (descriptionDraft === task.descriptionMd) {
      setEditingDescription(false);
      return;
    }
    const ok = await onUpdateTask(task.id, { descriptionMd: descriptionDraft });
    if (ok) setEditingDescription(false);
  };

  const saveAssignee = () => {
    if (readOnly) return;
    const trimmed = assigneeDraft.trim();
    const next = trimmed.length > 0 ? trimmed : null;
    if (next !== task.assigneeLogin) {
      void onUpdateTask(task.id, { assigneeLogin: next });
    }
  };

  const saveRepo = () => {
    if (readOnly) return;
    const trimmed = repoDraft.trim();
    const next = trimmed.length > 0 ? trimmed : null;
    if (next !== task.repo) {
      void onUpdateTask(task.id, { repo: next });
    }
  };

  const saveEstimate = () => {
    if (readOnly) return;
    const trimmed = estimateDraft.trim();
    if (trimmed === "") {
      if (task.estimateMinutes !== null) void onUpdateTask(task.id, { estimateMinutes: null });
      return;
    }
    const parsed = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setEstimateDraft(task.estimateMinutes !== null ? String(task.estimateMinutes) : "");
      return;
    }
    if (parsed !== task.estimateMinutes) {
      void onUpdateTask(task.id, { estimateMinutes: parsed });
    }
  };

  const addLabel = () => {
    if (readOnly) return;
    const trimmed = newLabel.trim();
    if (!trimmed || task.labels.includes(trimmed)) {
      setNewLabel("");
      return;
    }
    void onUpdateTask(task.id, { labels: [...task.labels, trimmed] });
    setNewLabel("");
  };

  const removeLabel = (label: string) => {
    if (readOnly) return;
    void onUpdateTask(task.id, { labels: task.labels.filter((item) => item !== label) });
  };

  const addChecklistItem = () => {
    if (readOnly) return;
    const trimmed = newChecklistText.trim();
    if (!trimmed) return;
    const id = `chk-${Date.now()}-${task.checklist.length + 1}`;
    void onUpdateTask(task.id, {
      checklist: [...task.checklist, { id, text: trimmed, done: false }],
    });
    setNewChecklistText("");
  };

  const toggleChecklistItem = (id: string) => {
    if (readOnly) return;
    void onUpdateTask(task.id, {
      checklist: task.checklist.map((item) =>
        item.id === id ? { ...item, done: !item.done } : item,
      ),
    });
  };

  const deleteChecklistItem = (id: string) => {
    if (readOnly) return;
    void onUpdateTask(task.id, {
      checklist: task.checklist.filter((item) => item.id !== id),
    });
  };

  const handleCreateSubtask = async () => {
    if (readOnly) return;
    const trimmed = newSubtaskTitle.trim();
    if (!trimmed) return;
    const ok = await onCreateSubtask(task, trimmed);
    if (ok) setNewSubtaskTitle("");
  };

  const handleAddDependency = async () => {
    if (readOnly || !selectedDependencyId) return;
    const depId = selectedDependencyId as BoardTaskId;
    if (wouldCreateDependencyCycle(allTasks, task.id, depId)) {
      setDependencyError(gt`Adding that dependency would create a circular cycle.`);
      return;
    }
    setDependencyError(null);
    const ok = await onAddDependency(task.id, depId);
    if (ok) setSelectedDependencyId("");
  };

  const updateCustomFieldValue = (fieldId: BoardFieldId, value: string | number | null) => {
    if (readOnly) return;
    void onUpdateTask(task.id, {
      customFields: {
        ...task.customFields,
        [fieldId]: value,
      },
    });
  };

  const addReference = () => {
    if (readOnly) return;
    const value = newRefValue.trim();
    if (!value) return;
    const label = newRefLabel.trim();
    const entry: typeof BoardTaskReference.Type = label
      ? { kind: newRefKind, value, label }
      : { kind: newRefKind, value };
    void onUpdateTask(task.id, { references: [...task.references, entry] });
    setNewRefValue("");
    setNewRefLabel("");
  };

  const removeReference = (index: number) => {
    if (readOnly) return;
    void onUpdateTask(task.id, {
      references: task.references.filter((_, i) => i !== index),
    });
  };

  const saveLinks = () => {
    if (readOnly) return;
    const branch = newBranch.trim();
    const githubIssue = newGithubIssue.trim();
    const nextLinks = {
      threadIds: task.links.threadIds,
      commits: task.links.commits,
      pullRequests: task.links.pullRequests,
      ...(task.links.worktreePath ? { worktreePath: task.links.worktreePath } : {}),
      ...(branch ? { branch } : {}),
      ...(githubIssue ? { githubIssue } : {}),
    };
    void onUpdateTask(task.id, { links: nextLinks });
  };

  const handlePostComment = async () => {
    if (readOnly || postingComment) return;
    const trimmed = commentText.trim();
    if (!trimmed) return;
    setPostingComment(true);
    const ok = await onComment(task.id, trimmed);
    setPostingComment(false);
    if (ok) setCommentText("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 pb-6">
      <div className="flex flex-col gap-4">
        {/* Title & actions */}
        <div className="flex flex-col gap-2">
          {readOnly ? (
            <h2 className="text-base font-semibold text-foreground">{task.title}</h2>
          ) : (
            <Input
              value={titleDraft}
              onChange={(event) => setTitleDraft(event.target.value)}
              onBlur={saveTitle}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur();
                }
              }}
              aria-label={gt`Task title`}
            />
          )}

          {!readOnly ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <Button size="xs" variant="outline" onClick={() => onDuplicateTask(task)}>
                <CopyIcon className="size-3" />
                <span>
                  <T>Duplicate</T>
                </span>
              </Button>
              <Button size="xs" variant="outline" onClick={() => onSaveAsTemplate(task)}>
                <SaveIcon className="size-3" />
                <span>
                  <T>Save template</T>
                </span>
              </Button>
              {otherBoardsCount > 0 ? (
                <Button size="xs" variant="outline" onClick={() => onTransferTask(task)}>
                  <ArrowRightLeftIcon className="size-3" />
                  <span>
                    <T>Copy or move</T>
                  </span>
                </Button>
              ) : null}
              <Button size="xs" variant="destructive-outline" onClick={() => onDeleteTask(task)}>
                <Trash2Icon className="size-3" />
                <span>
                  <T>Delete</T>
                </span>
              </Button>
            </div>
          ) : null}
        </div>

        {/* Core metadata grid */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <Label>
              <T>Column</T>
            </Label>
            <Select
              disabled={readOnly}
              value={task.columnId}
              onValueChange={(value) => {
                if (typeof value === "string" && value !== task.columnId) {
                  onMoveTask(task.id, value as BoardColumnId);
                }
              }}
            >
              <SelectTrigger size="sm">
                <SelectValue>{currentColumn?.name ?? ""}</SelectValue>
              </SelectTrigger>
              <SelectPopup>
                {orderedColumns.map((column: BoardColumn) => (
                  <SelectItem key={column.id} value={column.id}>
                    {column.name}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>

          <div className="flex flex-col gap-1">
            <Label>
              <T>Priority</T>
            </Label>
            <Select
              disabled={readOnly}
              value={task.priority}
              onValueChange={(value) => {
                if (typeof value === "string" && value !== task.priority) {
                  void onUpdateTask(task.id, { priority: value as typeof BoardPriority.Type });
                }
              }}
            >
              <SelectTrigger size="sm">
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

          <div className="flex flex-col gap-1">
            <Label>
              <T>Assignee</T>
            </Label>
            <Input
              size="sm"
              disabled={readOnly}
              value={assigneeDraft}
              placeholder={gt`Unassigned`}
              onChange={(event) => setAssigneeDraft(event.target.value)}
              onBlur={saveAssignee}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label>
              <T>Estimate (minutes)</T>
            </Label>
            <Input
              size="sm"
              type="number"
              min={0}
              disabled={readOnly}
              value={estimateDraft}
              placeholder={gt`None`}
              onChange={(event) => setEstimateDraft(event.target.value)}
              onBlur={saveEstimate}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label>
              <T>Start date</T>
            </Label>
            <Input
              size="sm"
              type="date"
              disabled={readOnly}
              value={task.startDate ?? ""}
              onChange={(event) => {
                const value = event.target.value.trim();
                void onUpdateTask(task.id, { startDate: value ? value : null });
              }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <Label>
              <T>Due date</T>
            </Label>
            <Input
              size="sm"
              type="date"
              disabled={readOnly}
              value={task.dueDate ?? ""}
              onChange={(event) => {
                const value = event.target.value.trim();
                void onUpdateTask(task.id, { dueDate: value ? value : null });
              }}
            />
          </div>

          {projects.length > 0 ? (
            <div className="flex flex-col gap-1">
              <Label>
                <T>Project</T>
              </Label>
              <Select
                disabled={readOnly}
                value={task.projectId ?? "__none__"}
                onValueChange={(value) => {
                  const next = value === "__none__" || !value ? null : (value as ProjectId);
                  if (next !== task.projectId) {
                    void onUpdateTask(task.id, { projectId: next });
                  }
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue>
                    {projects.find((p) => p.id === task.projectId)?.name ?? gt`None`}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="__none__">
                    <T>None</T>
                  </SelectItem>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          ) : null}

          <div className="flex flex-col gap-1">
            <Label>
              <T>Repository</T>
            </Label>
            <Input
              size="sm"
              disabled={readOnly}
              value={repoDraft}
              placeholder={gt`owner/repo`}
              onChange={(event) => setRepoDraft(event.target.value)}
              onBlur={saveRepo}
            />
          </div>
        </div>

        {/* Labels */}
        <div className="flex flex-col gap-1.5">
          <Label>
            <T>Labels</T>
          </Label>
          <div className="flex flex-wrap items-center gap-1.5">
            {task.labels.map((label) => (
              <Badge key={label} size="sm" variant="secondary">
                <span>{label}</span>
                {!readOnly ? (
                  <button
                    type="button"
                    aria-label={gt`Remove label ${{ label }}`}
                    onClick={() => removeLabel(label)}
                    className="ml-0.5 hover:text-destructive"
                  >
                    <XIcon className="size-2.5" />
                  </button>
                ) : null}
              </Badge>
            ))}
            {!readOnly ? (
              <div className="flex items-center gap-1">
                <div className="w-32">
                  <Input
                    size="sm"
                    value={newLabel}
                    placeholder={gt`Add label`}
                    onChange={(event) => setNewLabel(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addLabel();
                      }
                    }}
                  />
                </div>
                <Button size="xs" variant="outline" onClick={addLabel}>
                  <PlusIcon className="size-3" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <Separator />

        {/* Markdown Description (sanitized, parseRawHtml=false for untrusted imported content) */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label>
              <T>Description</T>
            </Label>
            {!readOnly ? (
              editingDescription ? (
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={() => {
                      setDescriptionDraft(task.descriptionMd);
                      setEditingDescription(false);
                    }}
                  >
                    <T>Cancel</T>
                  </Button>
                  <Button size="xs" onClick={() => void saveDescription()}>
                    <CheckIcon className="size-3" />
                    <span>
                      <T>Save</T>
                    </span>
                  </Button>
                </div>
              ) : (
                <Button size="xs" variant="ghost" onClick={() => setEditingDescription(true)}>
                  <T>Edit</T>
                </Button>
              )
            ) : null}
          </div>

          {editingDescription && !readOnly ? (
            <Textarea
              rows={6}
              value={descriptionDraft}
              onChange={(event) => setDescriptionDraft(event.target.value)}
              placeholder={gt`Write a markdown description`}
            />
          ) : task.descriptionMd.trim().length > 0 ? (
            <div className="rounded-lg border border-border/60 bg-muted/20 p-3 text-sm">
              <ChatMarkdown
                text={task.descriptionMd}
                cwd={undefined}
                environmentId={environmentId}
                parseRawHtml={false}
              />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>No description yet.</T>
            </p>
          )}
        </div>

        {/* Agent execution extension point */}
        <BoardTaskDetailExecutionSection
          board={board}
          task={task}
          environmentId={environmentId}
          readOnly={readOnly}
          canRun={canRun}
          cancelling={cancellingRun}
          onOpenThread={onOpenThread}
          onRunTask={onRunTask}
          onCancelRun={onCancelRun}
        />

        {/* Custom Fields */}
        {customFields.length > 0 ? (
          <div className="flex flex-col gap-2">
            <Label>
              <T>Custom fields</T>
            </Label>
            <div className="grid grid-cols-2 gap-2.5">
              {customFields.map((field) => {
                const value = task.customFields[field.id];
                return (
                  <div key={field.id} className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">{field.name}</span>
                    {field.type === "select" || field.type === "iteration" ? (
                      <Select
                        disabled={readOnly}
                        value={typeof value === "string" ? value : "__empty__"}
                        onValueChange={(next) => {
                          updateCustomFieldValue(
                            field.id,
                            next === "__empty__" || !next ? null : String(next),
                          );
                        }}
                      >
                        <SelectTrigger size="sm">
                          <SelectValue>
                            {typeof value === "string" && value ? value : gt`Unset`}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectPopup>
                          <SelectItem value="__empty__">
                            <T>Unset</T>
                          </SelectItem>
                          {field.options.map((opt) => (
                            <SelectItem key={opt} value={opt}>
                              {opt}
                            </SelectItem>
                          ))}
                        </SelectPopup>
                      </Select>
                    ) : field.type === "number" ? (
                      <Input
                        size="sm"
                        type="number"
                        disabled={readOnly}
                        defaultValue={typeof value === "number" ? String(value) : ""}
                        onBlur={(event) => {
                          const raw = event.target.value.trim();
                          if (raw === "") {
                            updateCustomFieldValue(field.id, null);
                          } else {
                            const parsed = Number(raw);
                            if (Number.isFinite(parsed)) updateCustomFieldValue(field.id, parsed);
                          }
                        }}
                      />
                    ) : field.type === "date" ? (
                      <Input
                        size="sm"
                        type="date"
                        disabled={readOnly}
                        value={typeof value === "string" ? value : ""}
                        onChange={(event) => {
                          const raw = event.target.value.trim();
                          updateCustomFieldValue(field.id, raw ? raw : null);
                        }}
                      />
                    ) : (
                      <Input
                        size="sm"
                        disabled={readOnly}
                        defaultValue={typeof value === "string" ? value : ""}
                        onBlur={(event) => {
                          const raw = event.target.value.trim();
                          updateCustomFieldValue(field.id, raw ? raw : null);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        <Separator />

        {/* Checklist */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label>
              <T>Checklist</T>
            </Label>
            {task.checklist.length > 0 ? (
              <span className="text-xs text-muted-foreground">
                {task.checklist.filter((item) => item.done).length}/{task.checklist.length}
              </span>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            {task.checklist.map((item) => (
              <div key={item.id} className="flex items-center gap-2">
                <Checkbox
                  disabled={readOnly}
                  checked={item.done}
                  onCheckedChange={() => toggleChecklistItem(item.id)}
                  aria-label={item.text}
                />
                <span
                  className={
                    item.done
                      ? "min-w-0 flex-1 text-sm text-muted-foreground line-through"
                      : "min-w-0 flex-1 text-sm text-foreground"
                  }
                >
                  {item.text}
                </span>
                {!readOnly ? (
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Delete checklist item`}
                    onClick={() => deleteChecklistItem(item.id)}
                  >
                    <XIcon className="size-3" />
                  </Button>
                ) : null}
              </div>
            ))}
            {!readOnly ? (
              <div className="flex items-center gap-1.5">
                <Input
                  size="sm"
                  value={newChecklistText}
                  placeholder={gt`Add checklist item`}
                  onChange={(event) => setNewChecklistText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addChecklistItem();
                    }
                  }}
                />
                <Button size="xs" variant="outline" onClick={addChecklistItem}>
                  <PlusIcon className="size-3.5" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        <Separator />

        {/* Subtasks */}
        <div className="flex flex-col gap-2">
          <Label>
            <T>Subtasks</T>
          </Label>
          {parentTask ? (
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span>
                <T>Parent task:</T>
              </span>
              <button
                type="button"
                onClick={() => onSelectTask(parentTask.id)}
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                {parentTask.title}
              </button>
            </div>
          ) : null}
          {subtasks.length > 0 ? (
            <div className="flex flex-col gap-1">
              {subtasks.map((subtask) => (
                <button
                  key={subtask.id}
                  type="button"
                  onClick={() => onSelectTask(subtask.id)}
                  className="flex items-center justify-between rounded-md border border-border/60 px-2.5 py-1.5 text-left text-sm hover:bg-accent/50"
                >
                  <span className="truncate">{subtask.title}</span>
                  <span className="text-xs text-muted-foreground">
                    {orderedColumns.find((c) => c.id === subtask.columnId)?.name ?? ""}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {!readOnly ? (
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                value={newSubtaskTitle}
                placeholder={gt`New subtask title`}
                onChange={(event) => setNewSubtaskTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleCreateSubtask();
                  }
                }}
              />
              <Button size="xs" variant="outline" onClick={() => void handleCreateSubtask()}>
                <PlusIcon className="size-3.5" />
              </Button>
            </div>
          ) : null}
        </div>

        <Separator />

        {/* Dependencies & Readiness */}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label>
              <T>Dependencies (blocked by)</T>
            </Label>
            {isBlocked ? (
              <Badge size="sm" variant="error">
                <AlertTriangleIcon className="size-3" />
                <span>
                  <T>Blocked</T>
                </span>
              </Badge>
            ) : (
              <Badge size="sm" variant="success">
                <T>Ready</T>
              </Badge>
            )}
          </div>
          {task.blockedByTaskIds.length > 0 ? (
            <div className="flex flex-col gap-1">
              {task.blockedByTaskIds.map((depId) => {
                const depTask = taskById.get(depId);
                const unresolved = unresolvedSet.has(depId);
                return (
                  <div
                    key={depId}
                    className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2.5 py-1.5 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTask(depId)}
                      className="min-w-0 flex-1 truncate text-left font-medium text-foreground hover:underline"
                    >
                      {depTask?.title ?? depId}
                    </button>
                    <Badge size="sm" variant={unresolved ? "warning" : "success"}>
                      {unresolved ? <T>Unresolved</T> : <T>Done</T>}
                    </Badge>
                    {!readOnly ? (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={gt`Remove dependency`}
                        onClick={() => onRemoveDependency(task.id, depId)}
                      >
                        <XIcon className="size-3" />
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              <T>No blocking dependencies.</T>
            </p>
          )}
          {!readOnly && dependencyCandidates.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <Select
                  value={selectedDependencyId}
                  onValueChange={(value) => {
                    setSelectedDependencyId(typeof value === "string" ? value : "");
                    setDependencyError(null);
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue placeholder={gt`Select blocking task`}>
                      {dependencyCandidates.find((c) => c.id === selectedDependencyId)?.title ??
                        gt`Select blocking task`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {dependencyCandidates.map((candidate) => (
                      <SelectItem key={candidate.id} value={candidate.id}>
                        {candidate.title}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
              <Button
                size="xs"
                variant="outline"
                disabled={!selectedDependencyId}
                onClick={() => void handleAddDependency()}
              >
                <PlusIcon className="size-3.5" />
                <span>
                  <T>Add</T>
                </span>
              </Button>
            </div>
          ) : null}
          {dependencyError ? <p className="text-xs text-destructive">{dependencyError}</p> : null}
        </div>

        <Separator />

        {/* References & Links */}
        <div className="flex flex-col gap-2">
          <Label>
            <T>Links and references</T>
          </Label>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <GitBranchIcon className="size-3" />
                <T>Branch</T>
              </span>
              <Input
                size="sm"
                disabled={readOnly}
                value={newBranch}
                placeholder={gt`feature/my-branch`}
                onChange={(event) => setNewBranch(event.target.value)}
                onBlur={saveLinks}
              />
            </div>
            <div className="flex flex-col gap-1">
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <IssueGlyph.issue className="size-3" />
                <T>GitHub issue</T>
              </span>
              <Input
                size="sm"
                disabled={readOnly}
                value={newGithubIssue}
                placeholder={gt`https://github.com/...`}
                onChange={(event) => setNewGithubIssue(event.target.value)}
                onBlur={saveLinks}
              />
            </div>
          </div>

          {task.links.pullRequests.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {task.links.pullRequests.map((pr) =>
                /^https?:\/\//i.test(pr) ? (
                  <a
                    key={pr}
                    href={pr}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-foreground hover:bg-accent"
                  >
                    <PullRequestGlyph.pullRequest className="size-3" />
                    <span className="max-w-44 truncate">{pr}</span>
                    <ExternalLinkIcon className="size-3" />
                  </a>
                ) : (
                  <span
                    key={pr}
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground"
                  >
                    <PullRequestGlyph.pullRequest className="size-3" />
                    <span className="max-w-44 truncate">{pr}</span>
                  </span>
                ),
              )}
            </div>
          ) : null}

          {task.references.length > 0 ? (
            <div className="flex flex-col gap-1">
              {task.references.map((ref, index) => (
                <div
                  key={`${ref.kind}:${ref.value}:${ref.label ?? ""}`}
                  className="flex items-center justify-between gap-2 rounded-md border border-border/60 px-2.5 py-1.5 text-xs"
                >
                  <span className="inline-flex min-w-0 flex-1 items-center gap-1.5">
                    {ref.kind === "url" ? (
                      <Link2Icon className="size-3 shrink-0 text-muted-foreground" />
                    ) : ref.kind === "file" ? (
                      <FileCodeIcon className="size-3 shrink-0 text-muted-foreground" />
                    ) : (
                      <PaperclipIcon className="size-3 shrink-0 text-muted-foreground" />
                    )}
                    {ref.kind === "url" && /^https?:\/\//i.test(ref.value) ? (
                      <a
                        href={ref.value}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="truncate text-primary hover:underline"
                      >
                        {ref.label ?? ref.value}
                      </a>
                    ) : (
                      <span className="truncate">{ref.label ?? ref.value}</span>
                    )}
                  </span>
                  {!readOnly ? (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={gt`Remove reference`}
                      onClick={() => removeReference(index)}
                    >
                      <XIcon className="size-3" />
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {!readOnly ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="w-24">
                <Select
                  value={newRefKind}
                  onValueChange={(value) => {
                    if (value === "url" || value === "file" || value === "attachment") {
                      setNewRefKind(value);
                    }
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {newRefKind === "url"
                        ? gt`URL`
                        : newRefKind === "file"
                          ? gt`File`
                          : gt`Attachment`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="url">
                      <T>URL</T>
                    </SelectItem>
                    <SelectItem value="file">
                      <T>File</T>
                    </SelectItem>
                    <SelectItem value="attachment">
                      <T>Attachment</T>
                    </SelectItem>
                  </SelectPopup>
                </Select>
              </div>
              <div className="min-w-32 flex-1">
                <Input
                  size="sm"
                  value={newRefValue}
                  placeholder={gt`URL or file path`}
                  onChange={(event) => setNewRefValue(event.target.value)}
                />
              </div>
              <div className="w-28">
                <Input
                  size="sm"
                  value={newRefLabel}
                  placeholder={gt`Label (optional)`}
                  onChange={(event) => setNewRefLabel(event.target.value)}
                />
              </div>
              <Button size="xs" variant="outline" onClick={addReference}>
                <PlusIcon className="size-3.5" />
              </Button>
            </div>
          ) : null}
        </div>

        <Separator />

        {/* Comments & Activity */}
        <div className="flex flex-col gap-2.5">
          <Label>
            <T>Comments and activity</T>
          </Label>
          {!readOnly ? (
            <div className="flex flex-col gap-1.5">
              <Textarea
                rows={2}
                value={commentText}
                placeholder={gt`Write a comment`}
                onChange={(event) => setCommentText(event.target.value)}
              />
              <div className="flex justify-end">
                <Button
                  size="xs"
                  disabled={postingComment || commentText.trim().length === 0}
                  onClick={() => void handlePostComment()}
                >
                  <SendIcon className="size-3" />
                  <span>
                    <T>Comment</T>
                  </span>
                </Button>
              </div>
            </div>
          ) : null}

          {activities.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              <T>No activity recorded yet.</T>
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {activities.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-lg border border-border/50 bg-muted/20 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-muted-foreground">
                    <span>
                      <strong className="font-medium text-foreground">{entry.actor}</strong>{" "}
                      {activityKindLabel(entry.kind)}
                    </span>
                    <time dateTime={entry.createdAt}>
                      {new Date(entry.createdAt).toLocaleString()}
                    </time>
                  </div>
                  {entry.text ? (
                    <div className="mt-1.5 text-sm text-foreground">
                      <ChatMarkdown
                        text={entry.text}
                        cwd={undefined}
                        environmentId={environmentId}
                        parseRawHtml={false}
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function BoardTaskDetailSheet(props: BoardTaskDetailSheetProps) {
  const { open, task, onClose } = props;

  return (
    <Sheet
      open={open && task !== null}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <SheetPopup side="right" className="max-w-xl">
        <SheetHeader>
          <SheetTitle>
            <T>Task details</T>
          </SheetTitle>
          {task ? (
            <SheetDescription>
              <T>
                Updated <Var>{new Date(task.updatedAt).toLocaleString()}</Var>
              </T>
            </SheetDescription>
          ) : null}
        </SheetHeader>
        {task ? (
          <TaskDetailContent
            key={`${task.id}:${task.version}`}
            environmentId={props.environmentId}
            board={props.board}
            task={task}
            allTasks={props.allTasks}
            customFields={props.customFields}
            readiness={props.readiness}
            activities={props.activities}
            projects={props.projects}
            otherBoardsCount={props.otherBoardsCount}
            readOnly={props.readOnly}
            canRun={props.canRun}
            cancellingRun={props.cancellingRun}
            onSelectTask={props.onSelectTask}
            onUpdateTask={props.onUpdateTask}
            onMoveTask={props.onMoveTask}
            onCreateSubtask={props.onCreateSubtask}
            onAddDependency={props.onAddDependency}
            onRemoveDependency={props.onRemoveDependency}
            onComment={props.onComment}
            onDuplicateTask={props.onDuplicateTask}
            onSaveAsTemplate={props.onSaveAsTemplate}
            onTransferTask={props.onTransferTask}
            onDeleteTask={props.onDeleteTask}
            onOpenThread={props.onOpenThread}
            onRunTask={props.onRunTask}
            onCancelRun={props.onCancelRun}
          />
        ) : null}
      </SheetPopup>
    </Sheet>
  );
}
