// @effect-diagnostics nodeBuiltinImport:off
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as EffectAcpSchema from "effect-acp/compat";
import * as NodePath from "node:path";

import {
  acpClientExecuteDisposition,
  acpCommandDeleteGuardReason,
  acpCommandIsGuardedDelete,
  acpMcpToolApprovalElicitationDisposition,
  acpPermissionDisposition,
  acpPermissionRequestCommand,
  acpRequestDeleteGuardReason,
  acpRequestIsGuardedDelete,
  acpTerminalCommand,
  acpTerminalCommandCandidates,
  makeAcpClientPolicyGrants,
  type AcpRuntimePolicy,
} from "./clientPolicy.ts";

function permissionRequest(
  kind: EffectAcpSchema.RequestPermissionRequest["toolCall"]["kind"],
  locations?: ReadonlyArray<EffectAcpSchema.ToolCallLocation>,
): EffectAcpSchema.RequestPermissionRequest {
  return {
    options: [],
    sessionId: "permission-session",
    toolCall: {
      ...(kind === undefined ? {} : { kind }),
      ...(locations === undefined ? {} : { locations }),
      toolCallId: "permission-tool-call",
    },
  };
}

describe("acpPermissionDisposition", () => {
  const cwd = NodePath.resolve(process.cwd(), "acp-permission-workspace");
  const writableRoot = NodePath.resolve(process.cwd(), "acp-additional-writable-root");
  const policy: AcpRuntimePolicy = {
    runtimeMode: "full-access",
    cwd,
    approvalPolicy: "never",
    sandboxPolicy: {
      type: "workspaceWrite",
      writableRoots: [writableRoot],
      networkAccess: false,
    },
  };

  it("auto-allows mutations only when every location is in cwd or an additional writable root", () => {
    assert.equal(
      acpPermissionDisposition(policy, permissionRequest("edit", [{ path: "src/index.ts" }])),
      "allow",
    );
    assert.equal(
      acpPermissionDisposition(
        policy,
        permissionRequest("delete", [{ path: NodePath.join(writableRoot, "generated.ts") }]),
      ),
      "allow",
    );
    assert.equal(
      acpPermissionDisposition(
        policy,
        permissionRequest("move", [
          { path: NodePath.join(cwd, "from.ts") },
          { path: NodePath.join(writableRoot, "to.ts") },
        ]),
      ),
      "allow",
    );
    // A multi-folder thread's other folders are writable roots too.
    const tracked: AcpRuntimePolicy = {
      ...policy,
      sandboxPolicy: { type: "workspaceWrite", networkAccess: false },
      workspace: { extraRoots: [writableRoot] },
    };
    const edit = (path: string) =>
      acpPermissionDisposition(tracked, permissionRequest("edit", [{ path }]));
    assert.equal(edit(NodePath.join(writableRoot, "generated.ts")), "allow");
    assert.equal(edit(NodePath.resolve(process.cwd(), "untracked-folder", "file.ts")), "deny");
  });

  it("auto-accept-edits approves file changes inside the thread's folders and asks for the rest", () => {
    const autoAcceptEdits: AcpRuntimePolicy = { runtimeMode: "auto-accept-edits", cwd };
    const outside = NodePath.resolve(process.cwd(), "outside-acp-permission-workspace", "file.ts");
    for (const kind of ["edit", "delete", "move"] as const) {
      assert.equal(
        acpPermissionDisposition(autoAcceptEdits, permissionRequest(kind, [{ path: "src/a.ts" }])),
        "allow",
      );
      assert.equal(
        acpPermissionDisposition(autoAcceptEdits, permissionRequest(kind, [{ path: outside }])),
        "ask",
      );
      assert.equal(
        acpPermissionDisposition(
          autoAcceptEdits,
          permissionRequest(kind, [{ path: NodePath.join(cwd, "inside.ts") }, { path: outside }]),
        ),
        "ask",
      );
      assert.equal(
        acpPermissionDisposition(autoAcceptEdits, permissionRequest(kind, [{ path: "../up.ts" }])),
        "ask",
      );
      // Without a location there is no folder to check, so the user decides.
      assert.equal(acpPermissionDisposition(autoAcceptEdits, permissionRequest(kind)), "ask");
    }
    // A multi-folder thread's other folders count as its own.
    assert.equal(
      acpPermissionDisposition(
        { ...autoAcceptEdits, workspace: { extraRoots: [writableRoot] } },
        permissionRequest("edit", [{ path: NodePath.join(writableRoot, "generated.ts") }]),
      ),
      "allow",
    );
    for (const kind of ["execute", "fetch", "other"] as const) {
      assert.equal(acpPermissionDisposition(autoAcceptEdits, permissionRequest(kind)), "ask");
    }
    assert.equal(acpPermissionDisposition(autoAcceptEdits, permissionRequest("read")), "allow");
    for (const kind of [undefined, "edit", "read"] as const) {
      const commandSubjectRequest: EffectAcpSchema.RequestPermissionRequest = {
        ...permissionRequest(kind, [{ path: "src/a.ts" }]),
        subject: { type: "command", command: "rm -rf /tmp/probe", cwd },
      };
      assert.equal(acpPermissionDisposition(autoAcceptEdits, commandSubjectRequest), "ask");
      assert.equal(
        acpPermissionDisposition({ runtimeMode: "approval-required", cwd }, commandSubjectRequest),
        "ask",
      );
      assert.equal(
        acpPermissionDisposition(
          {
            runtimeMode: "full-access",
            cwd,
            approvalPolicy: "never",
            sandboxPolicy: { type: "workspaceWrite", writableRoots: [], networkAccess: false },
          },
          commandSubjectRequest,
        ),
        "deny",
      );
      assert.equal(
        acpPermissionDisposition(
          {
            runtimeMode: "full-access",
            cwd,
            approvalPolicy: "never",
            sandboxPolicy: { type: "readOnly" },
          },
          commandSubjectRequest,
        ),
        "deny",
      );
    }
    assert.equal(
      acpPermissionDisposition(
        { ...autoAcceptEdits, approvalPolicy: "on-request" },
        permissionRequest("edit", [{ path: "src/a.ts" }]),
      ),
      "ask",
    );
    // Full access and Auto are not narrowed.
    for (const runtimeMode of ["full-access", "auto"] as const) {
      assert.equal(
        acpPermissionDisposition(
          { runtimeMode, cwd },
          permissionRequest("edit", [{ path: outside }]),
        ),
        "allow",
      );
    }
  });

  it("asks about a file change whose path may mean another file to the agent", () => {
    const autoAcceptEdits: AcpRuntimePolicy = { runtimeMode: "auto-accept-edits", cwd };
    const edit = (path: unknown) =>
      acpPermissionDisposition(
        autoAcceptEdits,
        permissionRequest("edit", [{ path }] as ReadonlyArray<EffectAcpSchema.ToolCallLocation>),
      );
    assert.equal(edit("src/a.ts"), "allow");
    assert.equal(edit("./src/../src/a.ts"), "allow");
    for (const path of [
      "",
      " ",
      "\n",
      7,
      null,
      undefined,
      ["src/a.ts"],
      "~",
      "~/notes.txt",
      "~other/notes.txt",
      `file://${cwd}/src/a.ts`,
      "file:src/a.ts",
      "vscode-remote://host/src/a.ts",
      "src/a.ts\0",
      `${cwd}/src/a.ts\0.png`,
      "src/../../up.ts",
      `${cwd}/../up.ts`,
    ]) {
      assert.equal(edit(path), "ask", JSON.stringify(path));
    }
    if (NodePath.sep === "/") {
      for (const path of ["C:\\work\\a.ts", "C:a.ts", "\\\\host\\share\\a.ts", "src\\..\\a.ts"]) {
        assert.equal(edit(path), "ask", path);
      }
    }
  });

  it("reads a request's diffs and raw input as well as its locations", () => {
    const autoAcceptEdits: AcpRuntimePolicy = { runtimeMode: "auto-accept-edits", cwd };
    const outside = NodePath.resolve(process.cwd(), "outside-acp-permission-workspace", "file.ts");
    const edit = (toolCall: Record<string, unknown>) =>
      acpPermissionDisposition(autoAcceptEdits, {
        options: [],
        sessionId: "permission-session",
        toolCall: { kind: "edit", toolCallId: "permission-tool-call", ...toolCall },
      } as EffectAcpSchema.RequestPermissionRequest);
    const inside = [{ path: "src/a.ts" }];
    assert.equal(edit({ locations: inside, rawInput: { path: "src/a.ts" } }), "allow");
    assert.equal(edit({ content: [{ type: "diff", path: "src/a.ts", newText: "" }] }), "allow");
    assert.equal(edit({ rawInput: { file_path: "src/a.ts", command: "write" } }), "allow");
    for (const toolCall of [
      { locations: inside, content: [{ type: "diff", path: outside, newText: "" }] },
      { locations: inside, rawInput: { path: outside } },
      // The same key under another spelling still counts.
      { locations: inside, rawInput: { path: "src/a.ts", filePath: outside } },
      { locations: inside, rawInput: { path: "src/a.ts", file_path: outside } },
      { locations: inside, rawInput: { path: 7 } },
      { locations: inside, rawInput: { path: " " } },
      { locations: inside, content: [{ type: "diff", newText: "" }] },
      { locations: inside, content: [{ type: "diff", changes: {} }] },
      { locations: inside, content: [{ type: "_t3_unknown", originalType: "_patch", raw: {} }] },
      { locations: inside, content: "diff" },
      { locations: { path: "src/a.ts" } },
      // A diff that carries a path beside its changes changes both.
      {
        content: [
          { type: "diff", path: outside, changes: [{ operation: "modify", path: "src/a.ts" }] },
        ],
      },
      { content: [{ type: "diff", changes: [{ operation: "_swap", path: "src/a.ts" }] }] },
      {
        content: [
          { type: "diff", changes: [{ operation: "move", oldPath: outside, path: "src/a.ts" }] },
        ],
      },
      { content: [{ type: "diff", changes: [{ operation: "move", path: "src/a.ts" }] }] },
      // No path at all.
      {},
      { locations: [] },
      { rawInput: "src/a.ts" },
    ]) {
      assert.equal(edit(toolCall), "ask", JSON.stringify(toolCall));
    }
  });

  it("auto-allows read-kind permission requests under on-request approval", () => {
    for (const runtimePolicy of [
      { ...policy, approvalPolicy: "on-request" },
      { ...policy, approvalPolicy: "on-request", sandboxPolicy: { type: "readOnly" } },
      { runtimeMode: "approval-required", cwd },
    ] satisfies ReadonlyArray<AcpRuntimePolicy>) {
      for (const kind of ["read", "search", "think"] as const) {
        assert.equal(acpPermissionDisposition(runtimePolicy, permissionRequest(kind)), "allow");
      }
      for (const kind of ["edit", "delete", "move", "execute", "fetch", "other"] as const) {
        assert.equal(acpPermissionDisposition(runtimePolicy, permissionRequest(kind)), "ask");
      }
    }
  });

  it.effect("denies mutations through workspace symlinks that escape the writable roots", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const workspace = yield* fileSystem.makeTempDirectoryScoped({
        prefix: "t3-acp-permission-workspace-",
      });
      const outside = yield* fileSystem.makeTempDirectoryScoped({
        prefix: "t3-acp-permission-outside-",
      });
      const outsideFile = path.join(outside, "existing.ts");
      yield* fileSystem.writeFileString(outsideFile, "outside");
      yield* fileSystem.symlink(outsideFile, path.join(workspace, "linked-file.ts"));
      yield* fileSystem.symlink(outside, path.join(workspace, "linked-directory"));

      const realPolicy: AcpRuntimePolicy = {
        runtimeMode: "full-access",
        cwd: workspace,
        approvalPolicy: "never",
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots: [],
          networkAccess: false,
        },
      };

      assert.equal(
        acpPermissionDisposition(
          realPolicy,
          permissionRequest("edit", [{ path: "linked-file.ts" }]),
        ),
        "deny",
      );
      assert.equal(
        acpPermissionDisposition(
          realPolicy,
          permissionRequest("edit", [{ path: "linked-directory/new-file.ts" }]),
        ),
        "deny",
        "a missing leaf below an escaping directory symlink must not be auto-approved",
      );
      assert.equal(
        acpPermissionDisposition(
          realPolicy,
          permissionRequest("edit", [{ path: "linked-directory/../escaped-file.ts" }]),
        ),
        "deny",
        "physical symlink traversal must be resolved before parent segments",
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows existing and new files beneath canonical writable roots", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const workspace = yield* fileSystem.makeTempDirectoryScoped({
        prefix: "t3-acp-permission-workspace-",
      });
      const workspaceLinkParent = yield* fileSystem.makeTempDirectoryScoped({
        prefix: "t3-acp-permission-link-parent-",
      });
      const workspaceLink = path.join(workspaceLinkParent, "workspace-link");
      yield* fileSystem.makeDirectory(path.join(workspace, "src"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(workspace, "src", "existing.ts"), "existing");
      yield* fileSystem.symlink(workspace, workspaceLink);

      const realPolicy: AcpRuntimePolicy = {
        runtimeMode: "full-access",
        cwd: workspaceLink,
        approvalPolicy: "never",
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots: [],
          networkAccess: false,
        },
      };

      assert.equal(
        acpPermissionDisposition(
          realPolicy,
          permissionRequest("edit", [{ path: "src/existing.ts" }]),
        ),
        "allow",
      );
      assert.equal(
        acpPermissionDisposition(
          realPolicy,
          permissionRequest("edit", [{ path: "src/generated/new-file.ts" }]),
        ),
        "allow",
        "non-existent descendants of a real in-root ancestor remain writable",
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});

describe("acpMcpToolApprovalElicitationDisposition", () => {
  it("applies runtime policy only to explicitly tagged MCP approval elicitations", () => {
    const fullAccess: AcpRuntimePolicy = {
      runtimeMode: "full-access",
      cwd: process.cwd(),
    };
    const approvalRequired: AcpRuntimePolicy = {
      runtimeMode: "approval-required",
      cwd: process.cwd(),
    };
    const tagged = {
      sessionId: "session-1",
      message: "Approve this request?",
      mode: "form",
      requestedSchema: { type: "object", properties: {} },
      _meta: { codex_approval_kind: "mcp_tool_call" },
    } satisfies EffectAcpSchema.CreateElicitationRequest;

    assert.equal(acpMcpToolApprovalElicitationDisposition(fullAccess, tagged), "allow");
    assert.equal(acpMcpToolApprovalElicitationDisposition(approvalRequired, tagged), "ask");
    assert.equal(
      acpMcpToolApprovalElicitationDisposition(
        { ...fullAccess, approvalPolicy: "on-request" },
        tagged,
      ),
      "ask",
    );
    assert.equal(
      acpMcpToolApprovalElicitationDisposition(
        {
          runtimeMode: "auto-accept-edits",
          cwd: process.cwd(),
          approvalPolicy: "never",
          sandboxPolicy: {
            type: "workspaceWrite",
            writableRoots: [],
            networkAccess: false,
          },
        },
        tagged,
      ),
      "allow",
    );
    const { _meta: _tag, ...untagged } = tagged;
    assert.equal(
      acpMcpToolApprovalElicitationDisposition(
        fullAccess,
        untagged,
        "mcp_tool_call_approval_exec-123",
      ),
      "allow",
    );
    assert.isUndefined(
      acpMcpToolApprovalElicitationDisposition(fullAccess, {
        ...tagged,
        _meta: { codex_approval_kind: "ordinary_form" },
      }),
    );
    assert.isUndefined(
      acpMcpToolApprovalElicitationDisposition(fullAccess, {
        sessionId: "session-1",
        message: "Authenticate",
        mode: "url",
        elicitationId: "elicitation-1",
        url: "https://example.com/login",
        _meta: { codex_approval_kind: "mcp_tool_call" },
      }),
    );
  });
});

describe("client terminal disposition", () => {
  const cwd = NodePath.resolve(process.cwd(), "acp-client-policy-workspace");

  it("asks in approval-required and auto-accept-edits, allows in auto and full access", () => {
    assert.equal(acpClientExecuteDisposition({ runtimeMode: "approval-required", cwd }), "ask");
    assert.equal(acpClientExecuteDisposition({ runtimeMode: "auto-accept-edits", cwd }), "ask");
    assert.equal(acpClientExecuteDisposition({ runtimeMode: "auto", cwd }), "allow");
    assert.equal(acpClientExecuteDisposition({ runtimeMode: "full-access", cwd }), "allow");
  });

  it("denies terminals under explicit read-only and workspace-write sandboxes", () => {
    for (const sandboxPolicy of [
      { type: "readOnly" },
      { type: "workspaceWrite", writableRoots: [], networkAccess: false },
    ]) {
      assert.equal(
        acpClientExecuteDisposition({
          runtimeMode: "full-access",
          cwd,
          approvalPolicy: "never",
          sandboxPolicy,
        }),
        "deny",
      );
    }
  });
});

describe("makeAcpClientPolicyGrants", () => {
  it("grants terminals only from execute approvals, never from any other approved kind", () => {
    const grants = makeAcpClientPolicyGrants();
    for (const toolKind of ["read", "edit", "switch_mode", "other", "unknown", "browse"]) {
      grants.recordApproval({ toolKind, scope: "session", turnKey: "turn-1" });
    }
    assert.isFalse(grants.allowsExecute("turn-1"));
    grants.recordApproval({ toolKind: "execute", scope: "turn", turnKey: "turn-1" });
    assert.isTrue(grants.allowsExecute("turn-1"));
    assert.isFalse(grants.allowsExecute("turn-2"));
    assert.isFalse(grants.allowsExecute(null));
  });

  it("keeps accept-for-session command grants across turns", () => {
    const grants = makeAcpClientPolicyGrants();
    grants.recordApproval({ toolKind: "execute", scope: "session", turnKey: "turn-1" });
    assert.isTrue(grants.allowsExecute("turn-9"));
    assert.isTrue(grants.allowsExecute(null));
  });

  it("lets an approved guarded command run once, in its own turn, and nothing else", () => {
    const grants = makeAcpClientPolicyGrants();
    // A broad grant, or an approval naming no command, never covers a guarded command.
    grants.recordApproval({ toolKind: "execute", scope: "session", turnKey: "turn-1" });
    assert.isFalse(grants.consumeGuardedCommand("turn-1", ["rm -rf ../outside"]));
    // Another kind's approval naming the command does not either.
    grants.recordApproval({
      toolKind: "edit",
      scope: "turn",
      turnKey: "turn-1",
      command: "rm -rf ../outside",
    });
    assert.isFalse(grants.consumeGuardedCommand("turn-1", ["rm -rf ../outside"]));

    grants.recordApproval({
      toolKind: "execute",
      scope: "session",
      turnKey: "turn-1",
      command: "  rm  -rf ../outside ",
    });
    assert.isFalse(grants.consumeGuardedCommand("turn-2", ["rm -rf ../outside"]));
    assert.isFalse(grants.consumeGuardedCommand(null, ["rm -rf ../outside"]));
    assert.isFalse(grants.consumeGuardedCommand("turn-1", ["rm -rf ../other"]));
    assert.isTrue(grants.consumeGuardedCommand("turn-1", ["rm -rf ../outside"]));
    // One approval, one run.
    assert.isFalse(grants.consumeGuardedCommand("turn-1", ["rm -rf ../outside"]));

    // An approval in a later turn replaces the earlier turn's unused ones.
    grants.recordApproval({
      toolKind: "execute",
      scope: "turn",
      turnKey: "turn-1",
      command: "rm -rf ../a",
    });
    grants.recordApproval({
      toolKind: "execute",
      scope: "turn",
      turnKey: "turn-2",
      command: "rm -rf ../b",
    });
    assert.isFalse(grants.consumeGuardedCommand("turn-1", ["rm -rf ../a"]));
    assert.isTrue(grants.consumeGuardedCommand("turn-2", ["rm -rf ../b"]));
  });

  it("matches a terminal to the command line its shell wrapper runs", () => {
    assert.deepEqual(acpTerminalCommandCandidates({ command: "rm -rf ../outside" }), [
      "rm -rf ../outside",
    ]);
    assert.includeMembers(
      [...acpTerminalCommandCandidates({ command: "rm", args: ["-rf", "../outside dir"] })],
      ["rm -rf '../outside dir'", "rm -rf ../outside dir"],
    );
    assert.include(
      acpTerminalCommandCandidates({ command: "bash", args: ["-lc", "rm -rf ../outside"] }),
      "rm -rf ../outside",
    );
    assert.include(
      acpTerminalCommandCandidates({ command: "cmd.exe", args: ["/c", "rd /s /q ..\\x"] }),
      "rd /s /q ..\\x",
    );
  });
});

describe("ACP delete guard", () => {
  const posixPolicy: AcpRuntimePolicy = {
    runtimeMode: "full-access",
    cwd: "/workspace/repo",
    workspace: { extraRoots: ["/workspace/extra"] },
  };
  const winPolicy: AcpRuntimePolicy = {
    runtimeMode: "full-access",
    cwd: "C:\\work\\repo",
    workspace: { extraRoots: ["D:\\shared\\pkg"] },
  };

  it("reads Antigravity rawInput.CommandLine and Cwd alongside standard ACP command fields", () => {
    assert.isTrue(
      acpRequestIsGuardedDelete(
        posixPolicy,
        {
          options: [],
          sessionId: "s-1",
          toolCall: {
            toolCallId: "tc-ag-deny",
            kind: "execute",
            rawInput: { CommandLine: "rm -rf /tmp/outside", Cwd: "/workspace/repo" },
          },
        },
        "linux",
      ),
    );
    assert.isTrue(
      acpRequestIsGuardedDelete(
        posixPolicy,
        {
          options: [],
          sessionId: "s-1",
          toolCall: {
            toolCallId: "tc-ag-cwd",
            kind: "execute",
            rawInput: { CommandLine: "rm -rf victim", Cwd: "/tmp" },
          },
        },
        "linux",
      ),
    );
    assert.isFalse(
      acpRequestIsGuardedDelete(
        posixPolicy,
        {
          options: [],
          sessionId: "s-1",
          toolCall: {
            toolCallId: "tc-ag-allow",
            kind: "execute",
            rawInput: { CommandLine: "rm -rf dist", Cwd: "/workspace/repo" },
          },
        },
        "linux",
      ),
    );
    assert.isFalse(
      acpRequestIsGuardedDelete(
        posixPolicy,
        {
          options: [],
          sessionId: "s-1",
          toolCall: {
            toolCallId: "tc-ag-none",
            kind: "execute",
            rawInput: { CommandLine: "git status", Cwd: "/workspace/repo" },
          },
        },
        "linux",
      ),
    );
    assert.isFalse(
      acpRequestIsGuardedDelete(
        posixPolicy,
        {
          options: [],
          sessionId: "s-1",
          toolCall: {
            toolCallId: "tc-extra-root",
            kind: "execute",
            rawInput: { command: "rm -rf /workspace/extra/cache" },
          },
        },
        "linux",
      ),
    );
    assert.isTrue(
      acpRequestIsGuardedDelete(
        winPolicy,
        {
          options: [],
          sessionId: "s-1",
          toolCall: {
            toolCallId: "tc-win-deny",
            kind: "execute",
            rawInput: { CommandLine: "Remove-Item -Recurse -Force C:\\Users\\me\\AppData" },
          },
        },
        "win32",
      ),
    );
    assert.isTrue(
      acpCommandIsGuardedDelete(
        posixPolicy,
        { command: acpTerminalCommand({ command: "rm", args: ["-rf", "/tmp/outside"] }) },
        "linux",
      ),
    );
    assert.isFalse(
      acpCommandIsGuardedDelete(
        posixPolicy,
        { command: acpTerminalCommand({ command: "rm", args: ["-rf", "dist"] }) },
        "linux",
      ),
    );
  });

  it("gives the classifier's reason for a hold and none for a command it lets through", () => {
    const outside: EffectAcpSchema.RequestPermissionRequest = {
      options: [],
      sessionId: "s-1",
      toolCall: {
        toolCallId: "tc-reason",
        kind: "execute",
        rawInput: { CommandLine: "rm -rf /tmp/outside", Cwd: "/workspace/repo" },
      },
    };
    const reason = acpRequestDeleteGuardReason(posixPolicy, outside, "linux");
    assert.isString(reason);
    assert.isAbove(reason!.length, 0);
    assert.equal(
      acpCommandDeleteGuardReason(
        posixPolicy,
        { command: "rm -rf /tmp/outside", cwd: "/workspace/repo" },
        "linux",
      ),
      reason,
    );
    assert.isUndefined(
      acpCommandDeleteGuardReason(posixPolicy, { command: "git status" }, "linux"),
    );
    assert.deepEqual(acpPermissionRequestCommand(outside.toolCall), {
      command: "rm -rf /tmp/outside",
      cwd: "/workspace/repo",
    });
    // A request naming no command gives the guard nothing to hold.
    assert.isUndefined(
      acpRequestDeleteGuardReason(
        posixPolicy,
        { options: [], sessionId: "s-1", toolCall: { toolCallId: "tc-none" } },
        "linux",
      ),
    );
  });
});

describe("full-access requests the policy allows", () => {
  const policy: AcpRuntimePolicy = { runtimeMode: "full-access", cwd: "/workspace/repo" };

  it("allows every tool kind, including a missing or unknown one", () => {
    for (const kind of [
      undefined,
      "read",
      "edit",
      "delete",
      "move",
      "search",
      "execute",
      "think",
      "fetch",
      "switch_mode",
      "other",
    ] as const) {
      assert.equal(acpPermissionDisposition(policy, permissionRequest(kind)), "allow", kind);
    }
    assert.equal(
      acpPermissionDisposition(policy, {
        ...permissionRequest(undefined),
        toolCall: {
          toolCallId: "unknown-kind",
          kind: "browse" as EffectAcpSchema.RequestPermissionRequest["toolCall"]["kind"],
        },
      } as EffectAcpSchema.RequestPermissionRequest),
      "allow",
    );
    // A change whose paths cannot be read is still allowed: Full access has no folder bound.
    assert.equal(
      acpPermissionDisposition(policy, {
        ...permissionRequest("edit"),
        toolCall: {
          toolCallId: "unread",
          kind: "edit",
          content: [
            { type: "mystery" },
          ] as unknown as EffectAcpSchema.RequestPermissionRequest["toolCall"]["content"],
        },
      } as EffectAcpSchema.RequestPermissionRequest),
      "allow",
    );
  });
});

// The live failure: a full-access agent testing in a sibling worktree was stopped for approval,
// because the package shim it ran sits outside the folder its thread started in.
describe("tools outside the thread's folder in full access", () => {
  it.effect.each([
    { text: "echo building", held: false },
    { text: "rm -rf build", held: true },
  ])("holds only a script that deletes: $text", ({ text, held }) =>
    Effect.gen(function* () {
      const platform = yield* HostProcess.Platform;
      const shim = platform === "win32" ? "tool.cmd" : "tool.sh";
      const commandFor = (file: string) => (platform === "win32" ? file : `bash ${file}`);
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
      const cwd = path.join(root, "thread");
      const other = path.join(root, "worktree");
      yield* fs.makeDirectory(cwd);
      yield* fs.makeDirectory(other);
      yield* fs.writeFileString(path.join(other, shim), `${text}\n`);
      const request = {
        sessionId: "session",
        options: [],
        toolCall: {
          toolCallId: "call",
          kind: "execute",
          rawInput: { CommandLine: commandFor(path.join(other, shim)), Cwd: other },
        },
      } as unknown as EffectAcpSchema.RequestPermissionRequest;
      const policy = { runtimeMode: "full-access", cwd } as const;

      assert.strictEqual(acpPermissionDisposition(policy, request), "allow");
      assert.strictEqual(acpRequestIsGuardedDelete(policy, request, platform), held);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
