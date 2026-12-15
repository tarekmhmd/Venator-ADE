import type {
  Board,
  BoardActivity,
  BoardColumn,
  BoardColumnId,
  BoardCustomField,
  BoardFieldId,
  BoardFilterId,
  BoardId,
  BoardPriority,
  BoardSavedFilter,
  BoardScope,
  BoardTask,
  BoardTaskDraft,
  BoardTemplate,
  BoardTemplateId,
  ProjectId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";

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
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import {
  useBoardActivityKindLabel,
  useBoardColumnRoleLabel,
  useBoardPriorityLabel,
} from "./BoardPresenters";
import {
  BOARD_COLUMN_COLORS,
  BOARD_COLUMN_ROLES,
  BOARD_PRIORITIES,
  defaultBoardFormScope,
  isBoardScopeValid,
  sortColumnsByOrder,
  type BoardViewMode,
} from "./boards.logic";
import type { BoardProjectOption } from "./BoardTaskDetailSheet";

export interface BoardFormValues {
  readonly name: string;
  readonly description: string;
  readonly color: string;
  readonly scope: typeof BoardScope.Type;
  readonly projectId: ProjectId | null;
  readonly defaultView: BoardViewMode;
  readonly pinned: boolean;
  readonly favorite: boolean;
}

export function BoardFormDialog({
  open,
  mode,
  initialBoard,
  projects,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly mode: "create" | "edit";
  readonly initialBoard: Board | null;
  readonly projects: ReadonlyArray<BoardProjectOption>;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (values: BoardFormValues) => Promise<boolean>;
}) {
  const gt = useGT();
  const [name, setName] = useState(initialBoard?.name ?? "");
  const [description, setDescription] = useState(initialBoard?.description ?? "");
  const [color, setColor] = useState(initialBoard?.color ?? BOARD_COLUMN_COLORS[1]!);
  const [scope, setScope] = useState<typeof BoardScope.Type>(() =>
    defaultBoardFormScope(initialBoard),
  );
  const [projectId, setProjectId] = useState<ProjectId | null>(initialBoard?.projectId ?? null);
  const [defaultView, setDefaultView] = useState<BoardViewMode>(
    initialBoard?.defaultView ?? "kanban",
  );
  const [pinned, setPinned] = useState(initialBoard?.pinned ?? false);
  const [favorite, setFavorite] = useState(initialBoard?.favorite ?? false);

  const scopeValid = isBoardScopeValid(scope, projectId);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy || !scopeValid) return;
    const ok = await onSubmit({
      name: trimmed,
      description,
      color,
      scope,
      projectId,
      defaultView,
      pinned,
      favorite,
    });
    if (ok) onOpenChange(false);
  };

  const viewLabel = (view: BoardViewMode) => {
    switch (view) {
      case "kanban":
        return gt`Kanban`;
      case "table":
        return gt`Table`;
      case "list":
        return gt`List`;
      case "roadmap":
        return gt`Roadmap`;
    }
  };

  const scopeLabel = (value: typeof BoardScope.Type) => {
    switch (value) {
      case "personal":
        return gt`Personal`;
      case "workspace":
        return gt`Workspace`;
      case "global":
        return gt`Global`;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{mode === "create" ? <T>Create board</T> : <T>Edit board</T>}</DialogTitle>
          <DialogDescription>
            {mode === "create" ? (
              <T>Create a new board with default columns and views.</T>
            ) : (
              <T>Update board details, workspace association, and default view.</T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <Label>
                <T>Name</T>
              </Label>
              <Input
                autoFocus
                value={name}
                placeholder={gt`Sprint roadmap`}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleSave();
                  }
                }}
              />
            </div>

            <div className="flex flex-col gap-1">
              <Label>
                <T>Description</T>
              </Label>
              <Textarea
                rows={2}
                value={description}
                placeholder={gt`Optional board summary`}
                onChange={(event) => setDescription(event.target.value)}
              />
            </div>

            <div className="flex flex-col gap-1">
              <Label>
                <T>Color</T>
              </Label>
              <div className="flex flex-wrap gap-2">
                {BOARD_COLUMN_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={gt`Select color ${{ color: swatch }}`}
                    aria-pressed={color === swatch}
                    onClick={() => setColor(swatch)}
                    className={
                      color === swatch
                        ? "size-6 rounded-full ring-2 ring-ring ring-offset-2 ring-offset-background"
                        : "size-6 rounded-full opacity-80 hover:opacity-100"
                    }
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Scope</T>
                </Label>
                <Select
                  value={scope}
                  onValueChange={(value) => {
                    if (value === "personal" || value === "workspace" || value === "global") {
                      setScope(value);
                      if (value === "workspace" && projectId === null && projects.length > 0) {
                        setProjectId(projects[0]!.id);
                      }
                    }
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>{scopeLabel(scope)}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="workspace">
                      <T>Workspace</T>
                    </SelectItem>
                    <SelectItem value="personal">
                      <T>Personal</T>
                    </SelectItem>
                    <SelectItem value="global">
                      <T>Global</T>
                    </SelectItem>
                  </SelectPopup>
                </Select>
              </div>

              <div className="flex flex-col gap-1">
                <Label>
                  <T>Default view</T>
                </Label>
                <Select
                  value={defaultView}
                  onValueChange={(value) => {
                    if (
                      value === "kanban" ||
                      value === "table" ||
                      value === "list" ||
                      value === "roadmap"
                    ) {
                      setDefaultView(value);
                    }
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>{viewLabel(defaultView)}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="kanban">
                      <T>Kanban</T>
                    </SelectItem>
                    <SelectItem value="table">
                      <T>Table</T>
                    </SelectItem>
                    <SelectItem value="list">
                      <T>List</T>
                    </SelectItem>
                    <SelectItem value="roadmap">
                      <T>Roadmap</T>
                    </SelectItem>
                  </SelectPopup>
                </Select>
              </div>
            </div>

            {projects.length > 0 ? (
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Linked project / workspace</T>
                </Label>
                <Select
                  value={projectId ?? "__none__"}
                  onValueChange={(value) => {
                    setProjectId(value === "__none__" || !value ? null : (value as ProjectId));
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {projects.find((p) => p.id === projectId)?.name ?? gt`None`}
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

            <div className="flex items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-2">
                <Switch checked={pinned} onCheckedChange={setPinned} aria-label={gt`Pin board`} />
                <span className="text-sm text-foreground">
                  <T>Pin board</T>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Switch
                  checked={favorite}
                  onCheckedChange={setFavorite}
                  aria-label={gt`Favorite board`}
                />
                <span className="text-sm text-foreground">
                  <T>Favorite</T>
                </span>
              </div>
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            disabled={busy || name.trim().length === 0 || !scopeValid}
            onClick={() => void handleSave()}
          >
            {mode === "create" ? <T>Create</T> : <T>Save changes</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function BoardDuplicateDialog({
  open,
  board,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly board: Board;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (name: string) => Promise<boolean>;
}) {
  const gt = useGT();
  const [name, setName] = useState(`${board.name} (Copy)`);

  const handleDuplicate = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    const ok = await onSubmit(trimmed);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Duplicate board</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Create a copy of this board including columns, tasks, custom fields, and templates.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-1">
            <Label>
              <T>New board name</T>
            </Label>
            <Input
              autoFocus
              value={name}
              placeholder={gt`Board name`}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void handleDuplicate();
                }
              }}
            />
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            disabled={busy || name.trim().length === 0}
            onClick={() => void handleDuplicate()}
          >
            <T>Duplicate</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export interface ColumnFormValues {
  readonly name: string;
  readonly color: string;
  readonly role: BoardColumn["role"];
  readonly wipLimit: number | null;
}

export function ColumnFormDialog({
  open,
  mode,
  initialColumn,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly mode: "create" | "edit";
  readonly initialColumn: BoardColumn | null;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (values: ColumnFormValues) => Promise<boolean>;
}) {
  const gt = useGT();
  const roleLabel = useBoardColumnRoleLabel();
  const [name, setName] = useState(initialColumn?.name ?? "");
  const [color, setColor] = useState(initialColumn?.color ?? BOARD_COLUMN_COLORS[0]!);
  const [role, setRole] = useState<BoardColumn["role"]>(initialColumn?.role ?? "custom");
  const [wipDraft, setWipDraft] = useState(
    initialColumn?.wipLimit !== null && initialColumn?.wipLimit !== undefined
      ? String(initialColumn.wipLimit)
      : "",
  );

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    const wipParsed = wipDraft.trim() ? Number.parseInt(wipDraft.trim(), 10) : null;
    const wipLimit =
      wipParsed !== null && Number.isInteger(wipParsed) && wipParsed > 0 ? wipParsed : null;
    const ok = await onSubmit({ name: trimmed, color, role, wipLimit });
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{mode === "create" ? <T>Add column</T> : <T>Edit column</T>}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <Label>
                <T>Column name</T>
              </Label>
              <Input
                autoFocus
                value={name}
                placeholder={gt`In QA`}
                onChange={(event) => setName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleSave();
                  }
                }}
              />
            </div>

            <div className="flex flex-col gap-1">
              <Label>
                <T>Color</T>
              </Label>
              <div className="flex flex-wrap gap-2">
                {BOARD_COLUMN_COLORS.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    aria-label={gt`Select color ${{ color: swatch }}`}
                    aria-pressed={color === swatch}
                    onClick={() => setColor(swatch)}
                    className={
                      color === swatch
                        ? "size-6 rounded-full ring-2 ring-ring ring-offset-2 ring-offset-background"
                        : "size-6 rounded-full opacity-80 hover:opacity-100"
                    }
                    style={{ backgroundColor: swatch }}
                  />
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Role</T>
                </Label>
                <Select
                  value={role}
                  onValueChange={(value) => {
                    if (typeof value === "string") setRole(value as BoardColumn["role"]);
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>{roleLabel(role)}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {BOARD_COLUMN_ROLES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {roleLabel(item)}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              <div className="flex flex-col gap-1">
                <Label>
                  <T>WIP limit</T>
                </Label>
                <Input
                  size="sm"
                  type="number"
                  min={1}
                  value={wipDraft}
                  placeholder={gt`No limit`}
                  onChange={(event) => setWipDraft(event.target.value)}
                />
              </div>
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button disabled={busy || name.trim().length === 0} onClick={() => void handleSave()}>
            {mode === "create" ? <T>Add column</T> : <T>Save</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function DeleteColumnDialog({
  open,
  column,
  columns,
  taskCount,
  busy,
  onOpenChange,
  onConfirm,
}: {
  readonly open: boolean;
  readonly column: BoardColumn | null;
  readonly columns: ReadonlyArray<BoardColumn>;
  readonly taskCount: number;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onConfirm: (columnId: BoardColumnId, moveToColumnId?: BoardColumnId) => Promise<boolean>;
}) {
  const otherColumns = sortColumnsByOrder(columns).filter((c) => c.id !== column?.id);
  const [moveToColumnId, setMoveToColumnId] = useState<BoardColumnId | undefined>(
    otherColumns[0]?.id,
  );
  const targetId =
    moveToColumnId && otherColumns.some((c) => c.id === moveToColumnId)
      ? moveToColumnId
      : otherColumns[0]?.id;

  const handleDelete = async () => {
    if (!column || busy) return;
    const ok = await onConfirm(column.id, taskCount > 0 ? targetId : undefined);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open && column !== null} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Delete column</T>
          </DialogTitle>
          <DialogDescription>
            {taskCount > 0 ? (
              <T>
                This column has <Var>{taskCount}</Var> tasks. Choose where to move them before
                deleting <Var>{column?.name ?? ""}</Var>.
              </T>
            ) : (
              <T>
                Delete <Var>{column?.name ?? ""}</Var>? You can undo this from the board toolbar.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        {taskCount > 0 ? (
          <DialogPanel>
            <div className="flex flex-col gap-1">
              <Label>
                <T>Move tasks to</T>
              </Label>
              <Select
                value={targetId ?? ""}
                onValueChange={(value) => {
                  if (typeof value === "string") setMoveToColumnId(value as BoardColumnId);
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue>
                    {otherColumns.find((c) => c.id === targetId)?.name ?? ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {otherColumns.map((col) => (
                    <SelectItem key={col.id} value={col.id}>
                      {col.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          </DialogPanel>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={busy || (taskCount > 0 && !targetId)}
            onClick={() => void handleDelete()}
          >
            <T>Delete column</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function CreateTaskDialog({
  open,
  columns,
  defaultColumnId,
  templates,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly columns: ReadonlyArray<BoardColumn>;
  readonly defaultColumnId: BoardColumnId | undefined;
  readonly templates: ReadonlyArray<BoardTemplate>;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: {
    readonly columnId: BoardColumnId;
    readonly draft: BoardTaskDraft;
  }) => Promise<boolean>;
}) {
  const gt = useGT();
  const priorityLabel = useBoardPriorityLabel();
  const orderedColumns = sortColumnsByOrder(columns);
  const [columnId, setColumnId] = useState<BoardColumnId | undefined>(
    defaultColumnId ?? orderedColumns[0]?.id,
  );
  const [templateId, setTemplateId] = useState<string>("__none__");
  const [title, setTitle] = useState("");
  const [descriptionMd, setDescriptionMd] = useState("");
  const [priority, setPriority] = useState<typeof BoardPriority.Type>("none");
  const [assigneeLogin, setAssigneeLogin] = useState("");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [labelsInput, setLabelsInput] = useState("");

  const activeColumnId =
    columnId && orderedColumns.some((c) => c.id === columnId) ? columnId : orderedColumns[0]?.id;

  const applyTemplate = (selectedId: string) => {
    setTemplateId(selectedId);
    const tpl = templates.find((t) => t.id === selectedId);
    if (!tpl) return;
    setTitle(tpl.task.title);
    setDescriptionMd(tpl.task.descriptionMd ?? "");
    setPriority(tpl.task.priority ?? "none");
    setAssigneeLogin(tpl.task.assigneeLogin ?? "");
    setStartDate(tpl.task.startDate ?? "");
    setDueDate(tpl.task.dueDate ?? "");
    setLabelsInput((tpl.task.labels ?? []).join(", "));
  };

  const handleCreate = async () => {
    const trimmed = title.trim();
    if (!trimmed || !activeColumnId || busy) return;
    const labels = labelsInput
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    const selectedTemplate = templates.find((t) => t.id === templateId);
    const draft: BoardTaskDraft = {
      ...selectedTemplate?.task,
      title: trimmed,
      descriptionMd,
      priority,
      labels,
      assigneeLogin: assigneeLogin.trim() ? assigneeLogin.trim() : null,
      startDate: startDate.trim() ? startDate.trim() : null,
      dueDate: dueDate.trim() ? dueDate.trim() : null,
    };
    const ok = await onSubmit({ columnId: activeColumnId, draft });
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>New task</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3">
            {templates.length > 0 ? (
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Template</T>
                </Label>
                <Select
                  value={templateId}
                  onValueChange={(value) => {
                    if (typeof value === "string") applyTemplate(value);
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {templates.find((t) => t.id === templateId)?.name ?? gt`Blank task`}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="__none__">
                      <T>Blank task</T>
                    </SelectItem>
                    {templates.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {tpl.name}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>
            ) : null}

            <div className="flex flex-col gap-1">
              <Label>
                <T>Title</T>
              </Label>
              <Input
                autoFocus
                value={title}
                placeholder={gt`Implement feature`}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                    event.preventDefault();
                    void handleCreate();
                  }
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Column</T>
                </Label>
                <Select
                  value={activeColumnId ?? ""}
                  onValueChange={(value) => {
                    if (typeof value === "string") setColumnId(value as BoardColumnId);
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>
                      {orderedColumns.find((c) => c.id === activeColumnId)?.name ?? ""}
                    </SelectValue>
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

              <div className="flex flex-col gap-1">
                <Label>
                  <T>Priority</T>
                </Label>
                <Select
                  value={priority}
                  onValueChange={(value) => {
                    if (typeof value === "string") setPriority(value as typeof BoardPriority.Type);
                  }}
                >
                  <SelectTrigger size="sm">
                    <SelectValue>{priorityLabel(priority)}</SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {BOARD_PRIORITIES.map((item) => (
                      <SelectItem key={item} value={item}>
                        {priorityLabel(item)}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              <div className="flex flex-col gap-1">
                <Label>
                  <T>Start date</T>
                </Label>
                <Input
                  size="sm"
                  type="date"
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1">
                <Label>
                  <T>Due date</T>
                </Label>
                <Input
                  size="sm"
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Assignee</T>
                </Label>
                <Input
                  size="sm"
                  value={assigneeLogin}
                  placeholder={gt`Username`}
                  onChange={(event) => setAssigneeLogin(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>
                  <T>Labels (comma separated)</T>
                </Label>
                <Input
                  size="sm"
                  value={labelsInput}
                  placeholder={gt`ui, backend`}
                  onChange={(event) => setLabelsInput(event.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <Label>
                <T>Description (Markdown)</T>
              </Label>
              <Textarea
                rows={4}
                value={descriptionMd}
                placeholder={gt`Task details and acceptance criteria`}
                onChange={(event) => setDescriptionMd(event.target.value)}
              />
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            disabled={busy || title.trim().length === 0 || !activeColumnId}
            onClick={() => void handleCreate()}
          >
            <T>Create task</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function BoardSettingsDialog({
  open,
  customFields,
  templates,
  savedFilters,
  readOnly,
  busy,
  onOpenChange,
  onSaveField,
  onDeleteField,
  onDeleteTemplate,
  onDeleteFilter,
}: {
  readonly open: boolean;
  readonly customFields: ReadonlyArray<BoardCustomField>;
  readonly templates: ReadonlyArray<BoardTemplate>;
  readonly savedFilters: ReadonlyArray<BoardSavedFilter>;
  readonly readOnly: boolean;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaveField: (input: {
    readonly id?: BoardFieldId;
    readonly name: string;
    readonly type: BoardCustomField["type"];
    readonly options: ReadonlyArray<string>;
  }) => Promise<boolean>;
  readonly onDeleteField: (id: BoardFieldId) => void;
  readonly onDeleteTemplate: (id: BoardTemplateId) => void;
  readonly onDeleteFilter: (id: BoardFilterId) => void;
}) {
  const gt = useGT();
  const [tab, setTab] = useState<"fields" | "templates" | "filters">("fields");
  const [fieldName, setFieldName] = useState("");
  const [fieldType, setFieldType] = useState<BoardCustomField["type"]>("text");
  const [fieldOptionsInput, setFieldOptionsInput] = useState("");

  const handleAddField = async () => {
    const trimmed = fieldName.trim();
    if (!trimmed || readOnly || busy) return;
    const options =
      fieldType === "select" || fieldType === "iteration"
        ? fieldOptionsInput
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length > 0)
        : [];
    const ok = await onSaveField({ name: trimmed, type: fieldType, options });
    if (ok) {
      setFieldName("");
      setFieldOptionsInput("");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Board configuration</T>
          </DialogTitle>
          <DialogDescription>
            <T>Manage custom field definitions, task templates, and saved filters.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-1 border-b border-border/60 pb-2">
              <Button
                size="xs"
                variant={tab === "fields" ? "secondary" : "ghost"}
                onClick={() => setTab("fields")}
              >
                <T>Custom fields</T>
              </Button>
              <Button
                size="xs"
                variant={tab === "templates" ? "secondary" : "ghost"}
                onClick={() => setTab("templates")}
              >
                <T>Templates</T>
              </Button>
              <Button
                size="xs"
                variant={tab === "filters" ? "secondary" : "ghost"}
                onClick={() => setTab("filters")}
              >
                <T>Saved filters</T>
              </Button>
            </div>

            {tab === "fields" ? (
              <div className="flex flex-col gap-3">
                {customFields.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <T>No custom fields defined yet.</T>
                  </p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {customFields.map((field) => (
                      <div
                        key={field.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate font-medium">{field.name}</span>
                          <Badge size="sm" variant="secondary">
                            {field.type}
                          </Badge>
                          {field.options.length > 0 ? (
                            <span className="truncate text-xs text-muted-foreground">
                              {field.options.join(", ")}
                            </span>
                          ) : null}
                        </div>
                        {!readOnly ? (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label={gt`Delete field ${{ name: field.name }}`}
                            onClick={() => onDeleteField(field.id)}
                          >
                            <Trash2Icon className="size-3.5" />
                          </Button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}

                {!readOnly ? (
                  <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3">
                    <span className="text-xs font-medium text-foreground">
                      <T>Add custom field</T>
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        size="sm"
                        value={fieldName}
                        placeholder={gt`Field name`}
                        onChange={(event) => setFieldName(event.target.value)}
                      />
                      <Select
                        value={fieldType}
                        onValueChange={(value) => {
                          if (
                            value === "text" ||
                            value === "number" ||
                            value === "date" ||
                            value === "select" ||
                            value === "iteration"
                          ) {
                            setFieldType(value);
                          }
                        }}
                      >
                        <SelectTrigger size="sm">
                          <SelectValue>
                            {fieldType === "text"
                              ? gt`Text`
                              : fieldType === "number"
                                ? gt`Number`
                                : fieldType === "date"
                                  ? gt`Date`
                                  : fieldType === "select"
                                    ? gt`Select`
                                    : gt`Iteration`}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectPopup>
                          <SelectItem value="text">
                            <T>Text</T>
                          </SelectItem>
                          <SelectItem value="number">
                            <T>Number</T>
                          </SelectItem>
                          <SelectItem value="date">
                            <T>Date</T>
                          </SelectItem>
                          <SelectItem value="select">
                            <T>Select</T>
                          </SelectItem>
                          <SelectItem value="iteration">
                            <T>Iteration</T>
                          </SelectItem>
                        </SelectPopup>
                      </Select>
                    </div>
                    {fieldType === "select" || fieldType === "iteration" ? (
                      <Input
                        size="sm"
                        value={fieldOptionsInput}
                        placeholder={gt`Options (comma separated, e.g. Sprint 1, Sprint 2)`}
                        onChange={(event) => setFieldOptionsInput(event.target.value)}
                      />
                    ) : null}
                    <div className="flex justify-end">
                      <Button
                        size="xs"
                        disabled={busy || fieldName.trim().length === 0}
                        onClick={() => void handleAddField()}
                      >
                        <PlusIcon className="size-3.5" />
                        <span>
                          <T>Add field</T>
                        </span>
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === "templates" ? (
              <div className="flex flex-col gap-2">
                {templates.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <T>No task templates yet. Save any task as a template from its detail panel.</T>
                  </p>
                ) : (
                  templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{tpl.name}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {tpl.task.title}
                        </div>
                      </div>
                      {!readOnly ? (
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt`Delete template ${{ name: tpl.name }}`}
                          onClick={() => onDeleteTemplate(tpl.id)}
                        >
                          <Trash2Icon className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            ) : null}

            {tab === "filters" ? (
              <div className="flex flex-col gap-2">
                {savedFilters.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    <T>No saved filters yet. Save the current view from the filter toolbar.</T>
                  </p>
                ) : (
                  savedFilters.map((filter) => (
                    <div
                      key={filter.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm"
                    >
                      <span className="truncate font-medium">{filter.name}</span>
                      {!readOnly ? (
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          aria-label={gt`Delete saved filter ${{ name: filter.name }}`}
                          onClick={() => onDeleteFilter(filter.id)}
                        >
                          <Trash2Icon className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
            ) : null}
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Close</T>
          </DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function BoardActivityDialog({
  open,
  activities,
  tasks,
  onOpenChange,
  onSelectTask,
}: {
  readonly open: boolean;
  readonly activities: ReadonlyArray<BoardActivity>;
  readonly tasks: ReadonlyArray<BoardTask>;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelectTask: (taskId: BoardTask["id"]) => void;
}) {
  const activityKindLabel = useBoardActivityKindLabel();
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Board activity</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          {activities.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              <T>No activity recorded for this board yet.</T>
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {activities.map((entry) => {
                const task = taskById.get(entry.taskId);
                return (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-1 rounded-lg border border-border/60 bg-muted/20 p-2.5 text-xs"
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
                    {task ? (
                      <button
                        type="button"
                        onClick={() => {
                          onOpenChange(false);
                          onSelectTask(task.id);
                        }}
                        className="w-fit text-left font-medium text-primary hover:underline"
                      >
                        {task.title}
                      </button>
                    ) : null}
                    {entry.text ? <p className="text-foreground">{entry.text}</p> : null}
                  </div>
                );
              })}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Close</T>
          </DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}

export function TransferTaskDialog({
  open,
  task,
  destinationBoards,
  busy,
  onOpenChange,
  onSubmit,
}: {
  readonly open: boolean;
  readonly task: BoardTask | null;
  readonly destinationBoards: ReadonlyArray<Board>;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: {
    readonly mode: "copy" | "transfer";
    readonly destinationBoard: Board;
    readonly destinationColumnId: BoardColumnId;
  }) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<"copy" | "transfer">("copy");
  const [destinationBoardId, setDestinationBoardId] = useState<BoardId | undefined>(
    destinationBoards[0]?.id,
  );
  const selectedBoard =
    destinationBoards.find((b) => b.id === destinationBoardId) ?? destinationBoards[0];
  const destinationColumns = selectedBoard ? sortColumnsByOrder(selectedBoard.columns) : [];
  const [destinationColumnId, setDestinationColumnId] = useState<BoardColumnId | undefined>(
    destinationColumns[0]?.id,
  );
  const activeColumnId =
    destinationColumnId && destinationColumns.some((c) => c.id === destinationColumnId)
      ? destinationColumnId
      : destinationColumns[0]?.id;

  const handleConfirm = async () => {
    if (!selectedBoard || !activeColumnId || busy) return;
    const ok = await onSubmit({
      mode,
      destinationBoard: selectedBoard,
      destinationColumnId: activeColumnId,
    });
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open && task !== null} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Copy or move task</T>
          </DialogTitle>
          <DialogDescription>
            <T>
              Send <Var>{task?.title ?? ""}</Var> to another writable board.
            </T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Button
                size="xs"
                variant={mode === "copy" ? "secondary" : "outline"}
                onClick={() => setMode("copy")}
              >
                <T>Copy to board</T>
              </Button>
              <Button
                size="xs"
                variant={mode === "transfer" ? "secondary" : "outline"}
                onClick={() => setMode("transfer")}
              >
                <T>Move to board</T>
              </Button>
            </div>

            <div className="flex flex-col gap-1">
              <Label>
                <T>Destination board</T>
              </Label>
              <Select
                value={selectedBoard?.id ?? ""}
                onValueChange={(value) => {
                  if (typeof value === "string") setDestinationBoardId(value as BoardId);
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue>{selectedBoard?.name ?? ""}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {destinationBoards.map((board) => (
                    <SelectItem key={board.id} value={board.id}>
                      {board.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <Label>
                <T>Destination column</T>
              </Label>
              <Select
                value={activeColumnId ?? ""}
                onValueChange={(value) => {
                  if (typeof value === "string") setDestinationColumnId(value as BoardColumnId);
                }}
              >
                <SelectTrigger size="sm">
                  <SelectValue>
                    {destinationColumns.find((c) => c.id === activeColumnId)?.name ?? ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  {destinationColumns.map((col) => (
                    <SelectItem key={col.id} value={col.id}>
                      {col.name}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          </div>
        </DialogPanel>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          <Button
            disabled={busy || !selectedBoard || !activeColumnId}
            onClick={() => void handleConfirm()}
          >
            {mode === "copy" ? <T>Copy task</T> : <T>Move task</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
