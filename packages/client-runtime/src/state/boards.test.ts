import {
  BoardError,
  BoardId,
  BoardVersionConflict,
  GithubProjectsRpcError,
  GithubProjectsSyncRpcError,
  PositiveInt,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { describe, expect, it } from "@effect/vitest";

import {
  boardErrorMessage,
  boardFailureMessage,
  boardSyncErrorMessage,
  extractBoardError,
  extractBoardVersionConflict,
  extractGithubProjectsRpcError,
  extractGithubProjectsSyncRpcError,
  githubProjectsFailureMessage,
  githubProjectsSyncFailureMessage,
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

  it("extracts GitHub sync RPC errors including retryAt and sync error codes", () => {
    const authExpired = new GithubProjectsSyncRpcError({
      code: "unauthenticated",
      message: "Token expired",
    });
    const missingScope = new GithubProjectsSyncRpcError({
      code: "missing-scope",
      message: "Missing project scope",
    });
    const rateLimited = new GithubProjectsSyncRpcError({
      code: "rate-limited",
      message: "Rate limit exceeded",
      retryAt: "2026-12-15T12:00:00.000Z",
    });
    const readOnly = new GithubProjectsSyncRpcError({
      code: "read-only",
      message: "Read-only board",
    });

    const extractedRateLimit = extractGithubProjectsSyncRpcError(Cause.fail(rateLimited));
    expect(extractedRateLimit?.code).toBe("rate-limited");
    expect(extractedRateLimit?.retryAt).toBe("2026-12-15T12:00:00.000Z");
    expect(githubProjectsSyncFailureMessage(Cause.fail(authExpired))).toContain("expired");
    expect(githubProjectsSyncFailureMessage(Cause.fail(missingScope))).toContain("project scope");
    expect(githubProjectsSyncFailureMessage(Cause.fail(rateLimited))).toContain("rate limit");
    expect(githubProjectsSyncFailureMessage(Cause.fail(readOnly))).toContain("Read-only");
    expect(boardSyncErrorMessage("auth-expired")).toContain("expired");
    expect(boardSyncErrorMessage("missing-scope")).toContain("project scope");
    expect(boardSyncErrorMessage("rate-limited")).toContain("retry time");
    expect(boardSyncErrorMessage("conflict")).toContain("conflicts");
  });

  it("formats run-not-allowed and already-linked errors", () => {
    const runDenied = new BoardError({ reason: "run-not-allowed" });
    const alreadyLinked = new GithubProjectsRpcError({
      code: "already-linked",
      message: "Already linked",
      existingBoardId: SAMPLE_BOARD_ID,
      existingBoardName: "Sprint Board",
    });

    expect(boardErrorMessage(runDenied)).toContain("not allowed");
    expect(githubProjectsFailureMessage(Cause.fail(alreadyLinked))).toContain("Sprint Board");
  });
});
