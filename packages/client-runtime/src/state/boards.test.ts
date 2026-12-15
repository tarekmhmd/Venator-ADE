import {
  BoardError,
  BoardId,
  BoardVersionConflict,
  GithubProjectsRpcError,
  PositiveInt,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { describe, expect, it } from "@effect/vitest";

import {
  boardErrorMessage,
  boardFailureMessage,
  extractBoardError,
  extractBoardVersionConflict,
  extractGithubProjectsRpcError,
  githubProjectsFailureMessage,
} from "./boards.ts";

const SAMPLE_BOARD_ID = BoardId.make("00000000-0000-4000-8000-000000000001");

describe("boards error helpers", () => {
  it("extracts typed BoardVersionConflict from an Effect Cause", () => {
    const conflict = new BoardVersionConflict({
      boardId: SAMPLE_BOARD_ID,
      expected: PositiveInt.make(2),
      actual: PositiveInt.make(4),
    });
    const cause = Cause.fail(conflict);

    expect(extractBoardVersionConflict(cause)).toBe(conflict);
    expect(extractBoardError(cause)).toBeNull();
    expect(boardFailureMessage(cause)).toContain("Refresh");
  });

  it("extracts typed BoardError reasons with human-readable copy", () => {
    const cycleError = new BoardError({ reason: "cycle" });
    const readOnlyError = new BoardError({ reason: "read-only" });
    const columnNotEmpty = new BoardError({ reason: "column-not-empty" });

    expect(extractBoardError(Cause.fail(cycleError))?.reason).toBe("cycle");
    expect(boardErrorMessage(cycleError)).toContain("circular cycle");
    expect(boardErrorMessage(readOnlyError)).toContain("read-only");
    expect(boardErrorMessage(columnNotEmpty)).toContain("Move tasks");
  });

  it("extracts GitHub Projects RPC errors for auth, forbidden, and rate limits", () => {
    const unauth = new GithubProjectsRpcError({
      code: "unauthenticated",
      message: "No token",
    });
    const forbidden = new GithubProjectsRpcError({
      code: "forbidden",
      message: "Missing read:project",
    });
    const rateLimited = new GithubProjectsRpcError({
      code: "rate-limited",
      message: "API limit",
    });

    expect(extractGithubProjectsRpcError(Cause.fail(unauth))?.code).toBe("unauthenticated");
    expect(githubProjectsFailureMessage(Cause.fail(unauth))).toContain("Sign in to GitHub");
    expect(githubProjectsFailureMessage(Cause.fail(forbidden))).toContain("read:project");
    expect(githubProjectsFailureMessage(Cause.fail(rateLimited))).toContain("rate limit");
  });
});
