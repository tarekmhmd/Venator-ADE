import { describe, expect, it } from "@effect/vitest";

import {
  GitHubProjectsClient,
  type GitHubProjectsTransport,
  type GitHubProjectsTransportCall,
} from "./githubProjectsClient.ts";
import {
  isGithubProjectsAuthError,
  isGithubProjectsNotFoundError,
  isGithubProjectsTransportError,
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
});
