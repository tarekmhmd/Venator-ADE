import { BoardId, BoardTaskId, BoardView, EnvironmentId } from "@t3tools/contracts";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { BoardsWorkspace, type BoardsSearch } from "../components/boards/BoardsPage";

const decodeEnvironmentId = Schema.decodeUnknownOption(EnvironmentId);
const decodeBoardId = Schema.decodeUnknownOption(BoardId);
const decodeBoardTaskId = Schema.decodeUnknownOption(BoardTaskId);
const decodeBoardView = Schema.decodeUnknownOption(BoardView);

function BoardsRoutePage() {
  const search = Route.useSearch();
  const navigate = useNavigate();

  return (
    <BoardsWorkspace
      {...(search.environmentId !== undefined
        ? { initialEnvironmentId: search.environmentId }
        : {})}
      {...(search.boardId !== undefined ? { initialBoardId: search.boardId } : {})}
      {...(search.view !== undefined ? { initialView: search.view } : {})}
      {...(search.taskId !== undefined ? { initialTaskId: search.taskId } : {})}
      onLocationChange={(next) => {
        void navigate({ to: "/boards", search: next, replace: true });
      }}
    />
  );
}

export const Route = createFileRoute("/_chat/boards")({
  validateSearch: (raw: Record<string, unknown>): BoardsSearch => {
    const environmentId = Option.getOrUndefined(decodeEnvironmentId(raw.environmentId));
    const boardId = Option.getOrUndefined(decodeBoardId(raw.boardId));
    const view = Option.getOrUndefined(decodeBoardView(raw.view));
    const taskId = Option.getOrUndefined(decodeBoardTaskId(raw.taskId));
    return {
      ...(environmentId !== undefined ? { environmentId } : {}),
      ...(boardId !== undefined ? { boardId } : {}),
      ...(view !== undefined ? { view } : {}),
      ...(taskId !== undefined ? { taskId } : {}),
    };
  },
  component: BoardsRoutePage,
});
