# Permissions and approvals

Each thread runs in one of four runtime modes. The mode decides which tool calls Claude asks you about.

## Runtime modes

| Mode                | Claude permission mode (Claude provider)                                                      |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `approval-required` | `default`. Each tool call that needs a decision asks you.                                     |
| `auto-accept-edits` | `acceptEdits`. File edits proceed without asking; other calls that need a decision still ask. |
| `auto`              | `auto`. Claude decides on routine calls.                                                      |
| `full-access`       | `bypassPermissions`. Tool calls run without prompts.                                          |

The mapping is in `permissionModeForClaudeRuntimePolicy` in `apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts`. Read-only sandbox policies, `plan` interaction mode, and `approvalPolicy` settings change the result. Downgrades can also apply when bypass is unavailable on the host.

## Approval prompts

Under `approval-required`, a tool call that needs a decision produces a prompt with these choices:

- **Approve**: allow this call once.
- **Always allow this session**: allow matching calls for the rest of the session. This is a session-scoped SDK rule and ends with the session.
- **Decline**: refuse the call.

**Always allow in this project** is not offered in this release. Persistent grants are gated off by `CLAUDE_PERSISTENT_TOOL_GRANTS_ENABLED = false` in `ClaudeAdapterV2.ts`. While the gate is off, "always" choices fall back to session approval.

Destructive-operation checks, such as dangerous `rm` or removal commands, always prompt or deny. A session allow rule does not bypass them.

## Subagents and delegated threads

- A delegated child thread runs at a mode never broader than its parent. A request for a broader mode is refused with `runtime_mode_escalation_denied`. Logic is in `apps/server/src/mcp/delegatedTaskModes.ts` (`resolveRuntimeMode`).
- If the child's provider does not offer the inherited mode, the child steps down to the broadest mode it offers that is no broader than the parent.
- Native Claude subagents share the parent's query permission mode.

## Provider allow rules

Claude Code reads allow and deny rules from `.claude/settings.json` (user, project, and local sources) and applies them, including to subagents. To reduce prompts for routine commands, add allow rules for those commands to one of these files. The repository's own `.claude/settings.json` is an example: it allows read tools, file edits, and common read-only and build commands, and denies force pushes, history rewrites, and similar operations.

Rules in these files are enforced by Claude Code, not by VENATOR. Review any rule before adding it.

## Limits

- Prompts can still repeat for commands that no allow rule covers. This is not fully solved.
- There is no user-facing screen yet to review or revoke session or persistent grants. See [Known limitations](./KNOWN-LIMITATIONS.md).
