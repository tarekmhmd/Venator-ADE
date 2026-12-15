import { describe, expect, it } from "@effect/vitest";

import {
  GitHubProjectsClient,
  type GitHubProjectsTransport,
  type GitHubProjectsTransportCall,
} from "./githubProjectsClient.ts";
import {
  isGithubProjectsAuthError,
  isGithubProjectsNotFoundError,
  isGithubProjectsRateLimitError,
  isGithubProjectsTransportError,
  isGithubProjectsValidationError,
} from "./errors.ts";

interface TransportHandler {
  (call: GitHubProjectsTransportCall): Promise<{ status: number; body: unknown }>;
}

function makeTransport(handler: TransportHandler): GitHubProjectsTransport {
  return { execute: (call) => handler(call) };
}

const projectSummary = {
  id: "P_1",
  number: 1,
  title: "Website",
  url: "https://github.com/orgs/acme/projects/1",
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-02T00:00:00Z",
  owner: { id: "U_1" },
};

const projectSummaryPayload = (nodes: unknown[], hasNextPage: boolean, endCursor?: string) => ({
  viewer: {
    id: "V_1",
    login: "octocat",
    projectsV2: {
      pageInfo: { hasNextPage, ...(endCursor === undefined ? {} : { endCursor }) },
      nodes,
    },
  },
  rateLimit: null,
});

const organizationPayload = (nodes: unknown[], hasNextPage: boolean, endCursor?: string) => ({
  organization: {
    id: "O_1",
    login: "acme",
    projectsV2: {
      pageInfo: { hasNextPage, ...(endCursor === undefined ? {} : { endCursor }) },
      nodes,
    },
  },
  rateLimit: null,
});

const organizationsPayload = (nodes: unknown[], hasNextPage: boolean, endCursor?: string) => ({
  viewer: {
    id: "V_1",
    login: "octocat",
    organizations: {
      pageInfo: { hasNextPage, ...(endCursor === undefined ? {} : { endCursor }) },
      nodes,
    },
  },
  rateLimit: null,
});

const resolveProjectPayload = {
  organization: { projectV2: { id: "P_1" } },
  rateLimit: null,
};

const structurePayload = {
  node: {
    title: "Website",
    url: "https://github.com/orgs/acme/projects/1",
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-02T00:00:00Z",
    owner: { id: "U_1" },
    fields: { pageInfo: { hasNextPage: false }, nodes: [{}] },
    views: {
      pageInfo: { hasNextPage: false },
      nodes: [{ id: "V_1", number: 1, name: "Board", layout: "BOARD_LAYOUT" }],
    },
  },
  rateLimit: null,
};

const itemsPayload = {
  node: {
    id: "P_1",
    items: {
      totalCount: 1,
      pageInfo: { hasNextPage: false },
      nodes: [
        {
          id: "I_1",
          createdAt: "2024-01-01T00:00:00Z",
          updatedAt: "2024-01-02T00:00:00Z",
        },
      ],
    },
  },
  rateLimit: null,
};

function recordCalls(
  handler: (call: GitHubProjectsTransportCall) => Promise<{ status: number; body: unknown }>,
) {
  const calls: Array<GitHubProjectsTransportCall> = [];
  const transport = makeTransport(async (call) => {
    calls.push(call);
    return handler(call);
  });
  return { transport, calls };
}

describe("GitHubProjectsClient", () => {
  it("lists viewer projects and normalizes summaries", async () => {
    const { transport, calls } = recordCalls(async () => ({
      status: 200,
      body: { data: projectSummaryPayload([projectSummary], false) },
    }));
    const client = new GitHubProjectsClient(transport);
    const projects = await client.listProjects();
    expect(projects).toHaveLength(1);
    expect(projects[0]?.id).toBe("P_1");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.query).toContain("ViewerProjects");
    expect(calls[0]?.variables?.first).toBe(50);
  });

  it("follows endCursor pagination for viewer projects", async () => {
    const { transport, calls } = recordCalls(async (call) => {
      if (call.variables?.after === undefined) {
        return {
          status: 200,
          body: { data: projectSummaryPayload([projectSummary], true, "cursor-1") },
        };
      }
      return {
        status: 200,
        body: { data: projectSummaryPayload([projectSummary], false) },
      };
    });
    const client = new GitHubProjectsClient(transport);
    const projects = await client.listProjects();
    expect(projects).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.variables?.after).toBe("cursor-1");
  });

  it("lists projects for an organization login", async () => {
    const { transport, calls } = recordCalls(async () => ({
      status: 200,
      body: { data: organizationPayload([projectSummary], false) },
    }));
    const client = new GitHubProjectsClient(transport);
    const projects = await client.listProjects("acme");
    expect(projects).toHaveLength(1);
    expect(calls[0]?.query).toContain("organization(login:");
    expect(calls[0]?.variables?.organization).toBe("acme");
  });

  it("lists organizations", async () => {
    const { transport } = recordCalls(async () => ({
      status: 200,
      body: { data: organizationsPayload([{ id: "O_1", login: "acme" }], false) },
    }));
    const client = new GitHubProjectsClient(transport);
    const organizations = await client.listOrganizations();
    expect(organizations).toHaveLength(1);
    expect(organizations[0]?.login).toBe("acme");
  });

  it("resolves a project id by login and number", async () => {
    const { transport } = recordCalls(async () => ({
      status: 200,
      body: { data: resolveProjectPayload },
    }));
    const client = new GitHubProjectsClient(transport);
    const projectId = await client.resolveProject("acme", 1);
    expect(projectId).toBe("P_1");
  });

  it("builds a project structure with fields and views", async () => {
    const { transport } = recordCalls(async () => ({
      status: 200,
      body: { data: structurePayload },
    }));
    const client = new GitHubProjectsClient(transport);
    const structure = await client.getProjectStructure("P_1");
    expect(structure.project.title).toBe("Website");
    expect(structure.fields).toHaveLength(1);
    expect(structure.views).toHaveLength(1);
    expect(structure.viewsAvailable).toBe(true);
  });

  it("lists project items", async () => {
    const { transport } = recordCalls(async () => ({
      status: 200,
      body: { data: itemsPayload },
    }));
    const client = new GitHubProjectsClient(transport);
    const items = await client.listProjectItems("P_1");
    expect(items).toHaveLength(1);
    expect(items[0]?.id).toBe("I_1");
    expect(items[0]?.contentType).toBe("redacted");
  });

  it("maps a transport failure to a network stage error", async () => {
    const transport = makeTransport(async () => {
      throw new Error("boom");
    });
    const client = new GitHubProjectsClient(transport);
    let caught: unknown;
    try {
      await client.listProjects();
    } catch (error) {
      caught = error;
    }
    expect(isGithubProjectsTransportError(caught)).toBe(true);
  });

  it("maps HTTP 401 to an auth error", async () => {
    const { transport } = recordCalls(async () => ({ status: 401, body: { message: "no" } }));
    const client = new GitHubProjectsClient(transport);
    let caught: unknown;
    try {
      await client.listProjects();
    } catch (error) {
      caught = error;
    }
    expect(isGithubProjectsAuthError(caught)).toBe(true);
  });

  it("maps GraphQL NOT_FOUND to a not-found error", async () => {
    const { transport } = recordCalls(async () => ({
      status: 200,
      body: { data: null, errors: [{ message: "Not Found", type: "NOT_FOUND" }] },
    }));
    const client = new GitHubProjectsClient(transport);
    let caught: unknown;
    try {
      await client.listProjects();
    } catch (error) {
      caught = error;
    }
    expect(isGithubProjectsNotFoundError(caught)).toBe(true);
  });

  it("maps a decode failure to a transport decode error", async () => {
    const { transport } = recordCalls(async () => ({ status: 200, body: { data: {} } }));
    const client = new GitHubProjectsClient(transport);
    let caught: unknown;
    try {
      await client.listProjects();
    } catch (error) {
      caught = error;
    }
    expect(isGithubProjectsTransportError(caught)).toBe(true);
  });

  it("updates single-select, text, number, date, and iteration field values via variables", async () => {
    const { transport, calls } = recordCalls(async () => ({
      status: 200,
      body: {
        data: {
          updateProjectV2ItemFieldValue: {
            projectV2Item: {
              id: "PVTI_1",
              isArchived: false,
              createdAt: "2026-01-01T00:00:00Z",
              updatedAt: "2026-01-02T00:00:00Z",
              project: { id: "P_1" },
              content: {
                __typename: "DraftIssue",
                id: "DI_1",
                title: "Draft",
                body: "Body",
                createdAt: "2026-01-01T00:00:00Z",
                updatedAt: "2026-01-02T00:00:00Z",
              },
              fieldValues: { nodes: [] },
            },
          },
          rateLimit: null,
        },
      },
    }));
    const client = new GitHubProjectsClient(transport);

    const updated = await client.updateItemFieldValue({
      projectId: "P_1",
      itemId: "PVTI_1",
      fieldId: "F_status",
      value: { kind: "single_select", optionId: "opt_done" },
    });
    expect(updated.id).toBe("PVTI_1");
    await client.updateItemFieldValue({
      projectId: "P_1",
      itemId: "PVTI_1",
      fieldId: "F_text",
      value: { kind: "text", text: 'hello "quoted"' },
    });
    await client.updateItemFieldValue({
      projectId: "P_1",
      itemId: "PVTI_1",
      fieldId: "F_num",
      value: { kind: "number", number: 42 },
    });
    await client.updateItemFieldValue({
      projectId: "P_1",
      itemId: "PVTI_1",
      fieldId: "F_date",
      value: { kind: "date", date: "2026-04-15" },
    });
    await client.updateItemFieldValue({
      projectId: "P_1",
      itemId: "PVTI_1",
      fieldId: "F_iter",
      value: { kind: "iteration", iterationId: "iter_1" },
    });

    expect(calls).toHaveLength(5);
    expect(calls[0]?.variables).toEqual({
      input: {
        projectId: "P_1",
        itemId: "PVTI_1",
        fieldId: "F_status",
        value: { singleSelectOptionId: "opt_done" },
      },
    });
    expect(calls[1]?.query).not.toContain("quoted");
    expect(calls[1]?.variables).toEqual({
      input: {
        projectId: "P_1",
        itemId: "PVTI_1",
        fieldId: "F_text",
        value: { text: 'hello "quoted"' },
      },
    });
    expect(calls[2]?.variables).toEqual({
      input: {
        projectId: "P_1",
        itemId: "PVTI_1",
        fieldId: "F_num",
        value: { number: 42 },
      },
    });
    expect(calls[3]?.variables).toEqual({
      input: {
        projectId: "P_1",
        itemId: "PVTI_1",
        fieldId: "F_date",
        value: { date: "2026-04-15" },
      },
    });
    expect(calls[4]?.variables).toEqual({
      input: {
        projectId: "P_1",
        itemId: "PVTI_1",
        fieldId: "F_iter",
        value: { iterationId: "iter_1" },
      },
    });
  });

  it("clears field values, adds/updates draft issues, adds items, and creates/updates issues", async () => {
    const { transport, calls } = recordCalls(async (call) => {
      if (call.query.includes("ClearProjectItemFieldValue")) {
        return {
          status: 200,
          body: {
            data: {
              clearProjectV2ItemFieldValue: {
                projectV2Item: {
                  id: "PVTI_1",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-03T00:00:00Z",
                  project: { id: "P_1" },
                  fieldValues: { nodes: [] },
                },
              },
            },
          },
        };
      }
      if (call.query.includes("AddProjectDraftIssue")) {
        return {
          status: 200,
          body: {
            data: {
              addProjectV2DraftIssue: {
                projectItem: {
                  id: "PVTI_new",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-03T00:00:00Z",
                  project: { id: "P_1" },
                  content: {
                    __typename: "DraftIssue",
                    id: "DI_new",
                    title: "New draft",
                    body: "Details",
                    createdAt: "2026-01-01T00:00:00Z",
                    updatedAt: "2026-01-03T00:00:00Z",
                  },
                  fieldValues: { nodes: [] },
                },
              },
            },
          },
        };
      }
      if (call.query.includes("UpdateProjectDraftIssue")) {
        return {
          status: 200,
          body: {
            data: {
              updateProjectV2DraftIssue: {
                draftIssue: {
                  id: "DI_new",
                  title: "Renamed draft",
                  body: "Updated details",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-04T00:00:00Z",
                },
              },
            },
          },
        };
      }
      if (call.query.includes("AddProjectItemById")) {
        return {
          status: 200,
          body: {
            data: {
              addProjectV2ItemById: {
                item: {
                  id: "PVTI_issue",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-04T00:00:00Z",
                  project: { id: "P_1" },
                  fieldValues: { nodes: [] },
                },
              },
            },
          },
        };
      }
      if (call.query.includes("CreateProjectIssue")) {
        return {
          status: 200,
          body: {
            data: {
              createIssue: {
                issue: {
                  id: "I_10",
                  number: 10,
                  title: "Created issue",
                  body: "Issue body",
                  url: "https://github.com/acme/repo/issues/10",
                  state: "OPEN",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-04T00:00:00Z",
                },
              },
            },
          },
        };
      }
      if (call.query.includes("UpdateProjectIssue")) {
        return {
          status: 200,
          body: {
            data: {
              updateIssue: {
                issue: {
                  id: "I_10",
                  number: 10,
                  title: "Closed issue",
                  body: "Done",
                  url: "https://github.com/acme/repo/issues/10",
                  state: "CLOSED",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-05T00:00:00Z",
                },
              },
            },
          },
        };
      }
      return { status: 400, body: { errors: [{ message: "unexpected" }] } };
    });

    const client = new GitHubProjectsClient(transport);
    const cleared = await client.clearItemFieldValue({
      projectId: "P_1",
      itemId: "PVTI_1",
      fieldId: "F_text",
    });
    expect(cleared.id).toBe("PVTI_1");

    const draft = await client.addDraftIssue({
      projectId: "P_1",
      title: "New draft",
      body: "Details",
    });
    expect(draft.id).toBe("PVTI_new");
    expect(draft.contentType).toBe("draft_issue");

    const updatedDraft = await client.updateDraftIssue({
      draftIssueId: "DI_new",
      title: "Renamed draft",
      body: "Updated details",
    });
    expect(updatedDraft.title).toBe("Renamed draft");
    expect(updatedDraft.body).toBe("Updated details");

    const linkedItem = await client.addItemById({ projectId: "P_1", contentId: "I_10" });
    expect(linkedItem.id).toBe("PVTI_issue");

    const issue = await client.createIssue({
      repositoryId: "R_1",
      title: "Created issue",
      body: "Issue body",
    });
    expect(issue.number).toBe(10);

    const updatedIssue = await client.updateIssue({
      issueId: "I_10",
      title: "Closed issue",
      body: "Done",
      state: "CLOSED",
    });
    expect(updatedIssue.state).toBe("CLOSED");
    expect(calls).toHaveLength(6);
  });

  it("validates mutation inputs and classifies missing project scope and rate limits", async () => {
    const { transport } = recordCalls(async () => ({
      status: 200,
      body: {
        data: null,
        errors: [
          {
            type: "INSUFFICIENT_SCOPES",
            message: "Your token has not been granted the required project scope.",
          },
        ],
      },
    }));
    const client = new GitHubProjectsClient(transport);

    let validationErr: unknown;
    try {
      await client.updateItemFieldValue({
        projectId: "P_1",
        itemId: "PVTI_1",
        fieldId: "F_date",
        value: { kind: "date", date: "not-a-date" },
      });
    } catch (error) {
      validationErr = error;
    }
    expect(isGithubProjectsValidationError(validationErr)).toBe(true);

    let emptyTitleErr: unknown;
    try {
      await client.addDraftIssue({ projectId: "P_1", title: "   " });
    } catch (error) {
      emptyTitleErr = error;
    }
    expect(isGithubProjectsValidationError(emptyTitleErr)).toBe(true);

    let scopeErr: unknown;
    try {
      await client.listProjects();
    } catch (error) {
      scopeErr = error;
    }
    expect(isGithubProjectsAuthError(scopeErr)).toBe(true);
    if (isGithubProjectsAuthError(scopeErr)) {
      expect(scopeErr.reason).toBe("insufficient-scope");
    }

    const rateLimitClient = new GitHubProjectsClient(
      makeTransport(async () => ({
        status: 200,
        body: {
          data: {
            rateLimit: {
              limit: 5000,
              remaining: 0,
              resetAt: "2026-12-15T04:00:00Z",
            },
          },
          errors: [{ type: "RATE_LIMITED", message: "API rate limit exceeded" }],
        },
      })),
    );
    let rateErr: unknown;
    try {
      await rateLimitClient.listProjects();
    } catch (error) {
      rateErr = error;
    }
    expect(isGithubProjectsRateLimitError(rateErr)).toBe(true);
    if (isGithubProjectsRateLimitError(rateErr)) {
      expect(rateErr.resetAt).toBe("2026-12-15T04:00:00Z");
      expect(rateErr.retryAtMs).toBe(Date.parse("2026-12-15T04:00:00Z"));
    }
  });
});
