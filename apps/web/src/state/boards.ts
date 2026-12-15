import { useAtomValue } from "@effect/atom-react";
import { createBoardEnvironmentAtoms } from "@t3tools/client-runtime/state/boards";
import type { BoardId, BoardTaskId, EnvironmentId } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { useEnvironmentQuery } from "./query";

export const boardEnvironment = createBoardEnvironmentAtoms(connectionAtomRuntime);

export function useBoardReadPermission(environmentId: EnvironmentId | null): boolean {
  return useAtomValue(boardEnvironment.readPermissionAtom(environmentId));
}

export function useBoardWritePermission(environmentId: EnvironmentId | null): boolean {
  return useAtomValue(boardEnvironment.writePermissionAtom(environmentId));
}

export function useBoardRunPermission(environmentId: EnvironmentId | null): boolean {
  return useAtomValue(boardEnvironment.runPermissionAtom(environmentId));
}

export function useBoardSyncPermission(environmentId: EnvironmentId | null): boolean {
  return useAtomValue(boardEnvironment.syncPermissionAtom(environmentId));
}

export function useBoardList(environmentId: EnvironmentId | null, includeArchived: boolean) {
  return useEnvironmentQuery(
    environmentId === null
      ? null
      : boardEnvironment.list({ environmentId, input: { includeArchived } }),
  );
}

export function useBoardDetail(environmentId: EnvironmentId | null, boardId: BoardId | null) {
  return useEnvironmentQuery(
    environmentId === null || boardId === null
      ? null
      : boardEnvironment.detail({ environmentId, input: { boardId } }),
  );
}

export function useBoardReadiness(environmentId: EnvironmentId | null, boardId: BoardId | null) {
  return useEnvironmentQuery(
    environmentId === null || boardId === null
      ? null
      : boardEnvironment.readiness({ environmentId, input: { boardId } }),
  );
}

export function useBoardActivity(
  environmentId: EnvironmentId | null,
  boardId: BoardId | null,
  taskId?: BoardTaskId,
  enabled = true,
) {
  return useEnvironmentQuery(
    !enabled || environmentId === null || boardId === null
      ? null
      : boardEnvironment.activity({
          environmentId,
          input: taskId === undefined ? { boardId } : { boardId, taskId },
        }),
  );
}

export function useBoardGithubStatus(
  environmentId: EnvironmentId | null,
  boardId: BoardId | null,
  enabled = true,
) {
  return useEnvironmentQuery(
    !enabled || environmentId === null || boardId === null
      ? null
      : boardEnvironment.githubStatus({
          environmentId,
          input: { boardId },
        }),
  );
}

export function refreshBoardData(environmentId: EnvironmentId, boardId?: BoardId): void {
  boardEnvironment.refreshLists(appAtomRegistry, environmentId);
  if (boardId !== undefined) {
    boardEnvironment.refreshBoard(appAtomRegistry, environmentId, boardId);
  }
}
