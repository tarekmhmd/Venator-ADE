# VENATOR Boards

Boards is VENATOR's native project board: Kanban, Table, List, and Roadmap views over the same tasks.
Boards can be created locally, or imported from a GitHub Projects V2 project and kept in sync with it.
Tasks can be handed to a VENATOR agent, which runs through the same thread and approval rules as any other thread.

![Native Kanban board](../assets/venator/boards/boards-native-kanban.png)

## Native boards

- Create a board from the Boards page with **New board**. A board starts with Backlog, To Do, In Progress,
  In Review, Blocked, and Done. Columns can be renamed, reordered, and added.
- Each task has a title, description, priority, labels, dates, checklist, and dependencies.
- Board data is stored in VENATOR's own database and survives restarts.

## GitHub Projects

- **Import from GitHub** lists the Projects V2 projects you can read with your GitHub account.
  Preview shows what will be created before anything is written.
- Imported text is treated as untrusted data. It is rendered with the sanitized markdown renderer and is
  wrapped in a clearly marked data block when it is sent to an agent.
- Sync pulls remote changes and pushes local status changes back. Field conflicts are listed for you to resolve;
  nothing is overwritten silently.
- Disconnecting a board never deletes anything on GitHub.

Requirements: the GitHub account must have the `read:project` scope to read Projects, and `project` to write to them.

## Running tasks with agents

- **Run** on a task opens the run dialog: provider and model, destination thread, runtime mode, and an optional
  isolated git worktree. Nothing starts without this explicit step.
- **Run ready** starts every task whose dependencies are done, in parallel, subject to the board's limits.
- Execution state is separate from the column. An agent finishing a turn moves the task to In Review, never to Done.
  Done is set only by you.
- Runs can be cancelled. A cancelled or failed run leaves the task's last thread and error visible on the task.

## Limits

- Dependencies that would form a cycle are rejected.
- Deleting a board or task asks for confirmation. Remote GitHub data is never deleted.
