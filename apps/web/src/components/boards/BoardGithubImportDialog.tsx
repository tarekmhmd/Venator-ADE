import {
  extractGithubProjectsRpcError,
  githubProjectsFailureMessage,
} from "@t3tools/client-runtime/state/boards";
import {
  PositiveInt,
  type Board,
  type BoardScope,
  type EnvironmentId,
  type GithubOrganizationDiscoveryItem,
  type GithubProjectDiscoveryItem,
  type GithubProjectsAuthorizeResult,
  type GithubProjectsPreviewResult,
  type ProjectId,
} from "@t3tools/contracts";
import { T, useGT, useMessages, Var } from "gt-react";
import {
  AlertCircleIcon,
  ArrowLeftIcon,
  CheckCircle2Icon,
  ExternalLinkIcon,
  LockIcon,
  RefreshCwIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { ensureLocalApi } from "../../localApi";
import { boardEnvironment } from "~/state/boards";
import { useAtomCommand } from "~/state/use-atom-command";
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
import { useBoardColumnRoleLabel } from "./BoardPresenters";
import type { BoardProjectOption } from "./BoardTaskDetailSheet";
import { defaultBoardFormScope, isBoardScopeValid } from "./boards.logic";

export interface BoardGithubImportDialogProps {
  readonly open: boolean;
  readonly environmentId: EnvironmentId;
  readonly projects: ReadonlyArray<BoardProjectOption>;
  readonly onOpenChange: (open: boolean) => void;
  readonly onImported: (board: Board, importedTaskCount: number) => void;
}

export function BoardGithubImportDialog({
  open,
  environmentId,
  projects,
  onOpenChange,
  onImported,
}: BoardGithubImportDialogProps) {
  const gt = useGT();
  const m = useMessages();
  const roleLabel = useBoardColumnRoleLabel();

  const discoverCmd = useAtomCommand(boardEnvironment.githubDiscover, { reportFailure: false });
  const previewCmd = useAtomCommand(boardEnvironment.githubPreview, { reportFailure: false });
  const importCmd = useAtomCommand(boardEnvironment.githubImport, { reportFailure: false });

  const [step, setStep] = useState<"discover" | "preview">("discover");
  const [host, setHost] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<string>("__viewer__");
  const [manualOwner, setManualOwner] = useState("");
  const [manualNumber, setManualNumber] = useState("");

  const [discovering, setDiscovering] = useState(false);
  const [hasDiscovered, setHasDiscovered] = useState(false);
  const [discoveredProjects, setDiscoveredProjects] = useState<
    ReadonlyArray<GithubProjectDiscoveryItem>
  >([]);
  const [organizations, setOrganizations] = useState<
    ReadonlyArray<GithubOrganizationDiscoveryItem>
  >([]);

  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<GithubProjectsPreviewResult | null>(null);
  const [boardName, setBoardName] = useState("");
  const [scope, setScope] = useState<typeof BoardScope.Type>(() => defaultBoardFormScope());
  const [projectIdRef, setProjectIdRef] = useState<ProjectId | null>(null);
  const [sourceMode, setSourceMode] = useState<"github-import" | "github-readonly" | "github-sync">(
    "github-import",
  );
  const [statusFieldId, setStatusFieldId] = useState<string>("");
  const [includeArchivedItems, setIncludeArchivedItems] = useState(false);
  const [importing, setImporting] = useState(false);

  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recordFailure = (cause: Parameters<typeof githubProjectsFailureMessage>[0]) => {
    const rpcErr = extractGithubProjectsRpcError(cause);
    setErrorCode(rpcErr?.code ?? null);
    setErrorMessage(githubProjectsFailureMessage(cause, m));
  };

  const authorizeCmd = useAtomCommand(boardEnvironment.githubAuthorize, { reportFailure: false });
  const [authorization, setAuthorization] = useState<GithubProjectsAuthorizeResult | null>(null);
  const authorizationRunRef = useRef(0);

  // Closing the dialog stops the approval polling; a new run supersedes an older one.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stops the approval polling timer when the dialog unmounts; nothing is set during render
  useEffect(
    () => () => {
      authorizationRunRef.current += 1;
    },
    [],
  );

  const waitForAuthorization = async (run: number) => {
    for (let attempt = 0; attempt < 450; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      if (authorizationRunRef.current !== run) return;
      const status = await authorizeCmd({
        environmentId,
        input: { action: "status", ...(host.trim() ? { host: host.trim() } : {}) },
      });
      if (authorizationRunRef.current !== run) return;
      if (status._tag === "Failure") {
        setAuthorization(null);
        recordFailure(status.cause);
        return;
      }
      if (status.value.state === "pending") {
        setAuthorization(status.value);
        continue;
      }
      setAuthorization(null);
      if (status.value.state === "authorized") {
        // The server refreshed the credential; reload the projects this grant unlocks.
        setErrorCode(null);
        setErrorMessage(null);
        await runDiscover();
        return;
      }
      if (status.value.state === "failed") {
        setErrorCode("insufficient-scope");
        setErrorMessage(status.value.message ?? gt`GitHub did not grant Projects access.`);
      }
      return;
    }
  };

  const startAuthorization = async () => {
    const run = authorizationRunRef.current + 1;
    authorizationRunRef.current = run;
    setErrorCode(null);
    setErrorMessage(null);
    const result = await authorizeCmd({
      environmentId,
      input: { action: "start", ...(host.trim() ? { host: host.trim() } : {}) },
    });
    if (authorizationRunRef.current !== run) return;
    if (result._tag === "Failure") {
      recordFailure(result.cause);
      return;
    }
    if (result.value.state === "authorized") {
      setAuthorization(null);
      await runDiscover();
      return;
    }
    if (result.value.state === "failed") {
      setErrorCode("insufficient-scope");
      setErrorMessage(result.value.message ?? gt`GitHub did not grant Projects access.`);
      return;
    }
    setAuthorization(result.value);
    void waitForAuthorization(run);
  };

  const runDiscover = async (selectedOwner = ownerFilter) => {
    setDiscovering(true);
    setErrorCode(null);
    setErrorMessage(null);
    const trimmedHost = host.trim();
    const ownerLogin = selectedOwner && selectedOwner !== "__viewer__" ? selectedOwner : undefined;
    const result = await discoverCmd({
      environmentId,
      input: {
        ...(trimmedHost ? { host: trimmedHost } : {}),
        ...(ownerLogin ? { ownerLogin } : {}),
        includeOrganizations: true,
      },
    });
    setDiscovering(false);
    setHasDiscovered(true);
    if (result._tag === "Failure") {
      recordFailure(result.cause);
      return;
    }
    setDiscoveredProjects(result.value.projects);
    if (result.value.organizations.length > 0 || ownerLogin === undefined) {
      setOrganizations(result.value.organizations);
    }
  };

  const runPreview = async (input: {
    readonly projectId?: string;
    readonly ownerLogin?: string;
    readonly projectNumber?: number;
  }) => {
    setPreviewing(true);
    setErrorCode(null);
    setErrorMessage(null);
    const trimmedHost = host.trim();
    const result = await previewCmd({
      environmentId,
      input: {
        ...(trimmedHost ? { host: trimmedHost } : {}),
        ...(input.projectId ? { projectId: input.projectId } : {}),
        ...(input.ownerLogin ? { ownerLogin: input.ownerLogin } : {}),
        ...(input.projectNumber !== undefined
          ? { projectNumber: PositiveInt.make(input.projectNumber) }
          : {}),
        includeItems: true,
        maxItems: PositiveInt.make(25),
      },
    });
    setPreviewing(false);
    if (result._tag === "Failure") {
      recordFailure(result.cause);
      return;
    }
    setPreview(result.value);
    setBoardName(result.value.project.title);
    setStatusFieldId(result.value.suggestedStatusFieldId ?? "");
    setStep("preview");
  };

  const handleManualPreview = () => {
    const owner = manualOwner.trim();
    const num = Number.parseInt(manualNumber.trim(), 10);
    if (!owner || !Number.isInteger(num) || num <= 0) {
      setErrorCode("validation");
      setErrorMessage(gt`Enter a valid owner login and positive project number.`);
      return;
    }
    void runPreview({ ownerLogin: owner, projectNumber: num });
  };

  const scopeValid = isBoardScopeValid(scope, projectIdRef);

  const handleImport = async () => {
    if (!preview || importing || !scopeValid) return;
    setImporting(true);
    setErrorCode(null);
    setErrorMessage(null);
    const trimmedHost = host.trim();
    const trimmedName = boardName.trim();
    const result = await importCmd({
      environmentId,
      input: {
        ...(trimmedHost ? { host: trimmedHost } : {}),
        projectId: preview.project.id,
        ...(trimmedName ? { boardName: trimmedName } : {}),
        scope,
        ...(projectIdRef ? { projectIdRef } : {}),
        source: sourceMode,
        ...(statusFieldId ? { statusFieldId } : {}),
        includeArchivedItems,
      },
    });
    setImporting(false);
    if (result._tag === "Failure") {
      recordFailure(result.cause);
      return;
    }
    onImported(result.value.board, result.value.importedTaskCount);
    onOpenChange(false);
  };

  const singleSelectFields =
    preview?.fields.filter((field) => (field.options?.length ?? 0) > 0) ?? [];

  const activeStatusField = singleSelectFields.find((f) => f.id === statusFieldId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            <T>Import from GitHub Projects</T>
          </DialogTitle>
          <DialogDescription>
            {step === "discover" ? (
              <T>
                Discover GitHub Projects V2 from your authenticated account or an organization, then
                preview columns before importing.
              </T>
            ) : (
              <T>
                Review the status field, columns, and sample items before creating a board. Imported
                text is treated as untrusted data.
              </T>
            )}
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
                <div className="flex flex-col gap-0.5">
                  {errorCode ? <span className="font-semibold uppercase">{errorCode}</span> : null}
                  <span>{errorMessage}</span>
                  {errorCode === "insufficient-scope" && authorization === null ? (
                    <div className="pt-1">
                      <Button size="sm" variant="outline" onClick={() => void startAuthorization()}>
                        <T>Grant Projects access</T>
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            {authorization?.state === "pending" && authorization.userCode ? (
              <div
                role="status"
                className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 text-xs"
              >
                <span className="font-medium">
                  <T>Approve Projects access on GitHub</T>
                </span>
                <span className="text-muted-foreground">
                  <T>Enter this code on the GitHub page. VENATOR continues once you approve it.</T>
                </span>
                <code className="w-fit rounded bg-muted px-2 py-1 font-mono text-sm tracking-widest">
                  {authorization.userCode}
                </code>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void navigator.clipboard?.writeText(authorization.userCode ?? "")
                    }
                  >
                    <T>Copy code</T>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() =>
                      void ensureLocalApi().shell.openExternal(
                        authorization.verificationUri ?? "https://github.com/login/device",
                      )
                    }
                  >
                    <ExternalLinkIcon className="size-3.5" />
                    <T>Open GitHub</T>
                  </Button>
                  <span className="flex items-center gap-1.5 text-muted-foreground">
                    <Spinner className="size-3" />
                    <T>Waiting for approval…</T>
                  </span>
                </div>
              </div>
            ) : null}

            {step === "discover" ? (
              <>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>GitHub host (optional)</T>
                    </Label>
                    <Input
                      size="sm"
                      value={host}
                      placeholder={gt`github.com`}
                      onChange={(event) => setHost(event.target.value)}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Account or organization</T>
                    </Label>
                    <Select
                      value={ownerFilter}
                      onValueChange={(value) => {
                        const next = typeof value === "string" ? value : "__viewer__";
                        setOwnerFilter(next);
                        void runDiscover(next);
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>
                          {ownerFilter === "__viewer__" ? gt`My account` : ownerFilter}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="__viewer__">
                          <T>My account</T>
                        </SelectItem>
                        {organizations.map((org) => (
                          <SelectItem key={org.id} value={org.login}>
                            {org.name ? `${org.name} (${org.login})` : org.login}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                  <div className="flex items-end">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={discovering}
                      onClick={() => void runDiscover()}
                    >
                      {discovering ? (
                        <Spinner className="size-3.5" />
                      ) : (
                        <RefreshCwIcon className="size-3.5" />
                      )}
                      <span>
                        {hasDiscovered ? <T>Refresh projects</T> : <T>Discover projects</T>}
                      </span>
                    </Button>
                  </div>
                </div>

                {discovering ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                    <Spinner className="size-4" />
                    <span>
                      <T>Loading GitHub projects...</T>
                    </span>
                  </div>
                ) : discoveredProjects.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <Label>
                      <T>Discovered projects</T>
                    </Label>
                    <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto pr-1">
                      {discoveredProjects.map((project) => (
                        <div
                          key={project.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-card px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-sm font-medium text-foreground">
                                {project.title}
                              </span>
                              <Badge size="sm" variant="secondary">
                                #{project.number}
                              </Badge>
                              {project.closed ? (
                                <Badge size="sm" variant="outline">
                                  <T>Closed</T>
                                </Badge>
                              ) : null}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {project.owner.login}
                              {project.shortDescription ? ` - ${project.shortDescription}` : ""}
                            </div>
                          </div>
                          <Button
                            size="xs"
                            disabled={previewing}
                            onClick={() => void runPreview({ projectId: project.id })}
                          >
                            <T>Preview</T>
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : hasDiscovered && !errorMessage ? (
                  <p className="py-4 text-center text-xs text-muted-foreground">
                    <T>No GitHub Projects V2 found for this scope. You can enter one below.</T>
                  </p>
                ) : null}

                <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-muted/20 p-3">
                  <span className="text-xs font-medium text-foreground">
                    <T>Or preview by owner and project number</T>
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Input
                      size="sm"
                      value={manualOwner}
                      placeholder={gt`Owner or org login`}
                      onChange={(event) => setManualOwner(event.target.value)}
                    />
                    <Input
                      size="sm"
                      type="number"
                      min={1}
                      value={manualNumber}
                      placeholder={gt`Project number`}
                      onChange={(event) => setManualNumber(event.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={previewing}
                      onClick={handleManualPreview}
                    >
                      {previewing ? <Spinner className="size-3.5" /> : null}
                      <span>
                        <T>Load preview</T>
                      </span>
                    </Button>
                  </div>
                </div>
              </>
            ) : preview ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <span>{preview.project.title}</span>
                      <Badge size="sm" variant="secondary">
                        {preview.project.owner.login} #{preview.project.number}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      <T>
                        <Var>{preview.totalItemCount}</Var> items,{" "}
                        <Var>{preview.fields.length}</Var> fields, <Var>{preview.views.length}</Var>{" "}
                        views
                      </T>
                    </p>
                  </div>
                  {/^https?:\/\//i.test(preview.project.url) ? (
                    <a
                      href={preview.project.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      <T>Open on GitHub</T>
                      <ExternalLinkIcon className="size-3" />
                    </a>
                  ) : null}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Board name</T>
                    </Label>
                    <Input
                      size="sm"
                      value={boardName}
                      onChange={(event) => setBoardName(event.target.value)}
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Status column field</T>
                    </Label>
                    <Select
                      value={statusFieldId || "__default__"}
                      onValueChange={(value) => {
                        setStatusFieldId(value === "__default__" || !value ? "" : String(value));
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>
                          {activeStatusField?.name ?? gt`Default status mapping`}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="__default__">
                          <T>Default status mapping</T>
                        </SelectItem>
                        {singleSelectFields.map((field) => (
                          <SelectItem key={field.id} value={field.id}>
                            {field.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Import mode</T>
                    </Label>
                    <Select
                      value={sourceMode}
                      onValueChange={(value) => {
                        if (
                          value === "github-import" ||
                          value === "github-readonly" ||
                          value === "github-sync"
                        ) {
                          setSourceMode(value);
                        }
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>
                          {sourceMode === "github-readonly" ? (
                            <T>Read-only mirror</T>
                          ) : sourceMode === "github-sync" ? (
                            <T>Two-way sync</T>
                          ) : (
                            <T>Editable snapshot</T>
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="github-import">
                          <T>Editable snapshot</T>
                        </SelectItem>
                        <SelectItem value="github-sync">
                          <T>Two-way sync</T>
                        </SelectItem>
                        <SelectItem value="github-readonly">
                          <T>Read-only mirror</T>
                        </SelectItem>
                      </SelectPopup>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Scope</T>
                    </Label>
                    <Select
                      value={scope}
                      onValueChange={(value) => {
                        if (value === "personal" || value === "workspace" || value === "global") {
                          setScope(value);
                          if (
                            value === "workspace" &&
                            projectIdRef === null &&
                            projects.length > 0
                          ) {
                            setProjectIdRef(projects[0]!.id);
                          }
                        }
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>
                          {scope === "workspace"
                            ? gt`Workspace`
                            : scope === "personal"
                              ? gt`Personal`
                              : gt`Global`}
                        </SelectValue>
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
                </div>

                {projects.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    <Label>
                      <T>Linked project / workspace</T>
                    </Label>
                    <Select
                      value={projectIdRef ?? "__none__"}
                      onValueChange={(value) => {
                        setProjectIdRef(
                          value === "__none__" || !value ? null : (value as ProjectId),
                        );
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue>
                          {projects.find((p) => p.id === projectIdRef)?.name ?? gt`None`}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="__none__">
                          <T>None</T>
                        </SelectItem>
                        {projects.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={includeArchivedItems}
                      onCheckedChange={setIncludeArchivedItems}
                      aria-label={gt`Include archived GitHub items`}
                    />
                    <span className="text-xs text-foreground">
                      <T>Include archived GitHub items</T>
                    </span>
                  </div>
                  {sourceMode === "github-readonly" ? (
                    <Badge size="sm" variant="warning">
                      <LockIcon className="size-3" />
                      <span>
                        <T>Editing will be disabled</T>
                      </span>
                    </Badge>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label>
                    <T>Columns to create</T>
                  </Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(activeStatusField?.options ?? []).length > 0
                      ? activeStatusField!.options!.map((opt) => (
                          <Badge key={opt.id} size="sm" variant="secondary">
                            {opt.name}
                          </Badge>
                        ))
                      : preview.suggestedColumns.map((col) => (
                          <Badge key={col.optionId ?? col.name} size="sm" variant="secondary">
                            <span>{col.name}</span>
                            <span className="text-muted-foreground">({roleLabel(col.role)})</span>
                          </Badge>
                        ))}
                  </div>
                </div>

                {preview.items.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    <Label>
                      <T>
                        Sample items (<Var>{preview.items.length}</Var> of{" "}
                        <Var>{preview.totalItemCount}</Var>)
                      </T>
                    </Label>
                    <div className="max-h-36 divide-y divide-border/50 overflow-y-auto rounded-lg border border-border/60">
                      {preview.items.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                        >
                          <span className="min-w-0 flex-1 truncate text-foreground">
                            {item.title}
                          </span>
                          {item.statusName ? (
                            <Badge size="sm" variant="outline">
                              {item.statusName}
                            </Badge>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        </DialogPanel>

        <DialogFooter>
          {step === "preview" ? (
            <Button
              variant="ghost"
              disabled={importing}
              onClick={() => {
                setStep("discover");
                setErrorCode(null);
                setErrorMessage(null);
              }}
            >
              <ArrowLeftIcon className="size-3.5" />
              <span>
                <T>Back</T>
              </span>
            </Button>
          ) : null}
          <DialogClose render={<Button variant="outline" />}>
            <T>Cancel</T>
          </DialogClose>
          {step === "preview" ? (
            <Button
              disabled={importing || boardName.trim().length === 0 || !scopeValid}
              onClick={() => void handleImport()}
            >
              {importing ? (
                <Spinner className="size-3.5" />
              ) : (
                <CheckCircle2Icon className="size-3.5" />
              )}
              <span>
                <T>Import board</T>
              </span>
            </Button>
          ) : null}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
