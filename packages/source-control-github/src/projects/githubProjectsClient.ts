import * as Effect from "effect/Effect";
import * as Result from "effect/Result";

import {
  VIEWER_PROJECTS_QUERY,
  VIEWER_ORGANIZATIONS_QUERY,
  ORGANIZATION_PROJECTS_QUERY,
  RESOLVE_ORGANIZATION_PROJECT_ID_QUERY,
  RESOLVE_USER_PROJECT_ID_QUERY,
  PROJECT_STRUCTURE_BY_ID_QUERY,
  PROJECT_STRUCTURE_BY_ID_NO_VIEWS_QUERY,
  PROJECT_FIELDS_PAGE_QUERY,
  PROJECT_VIEWS_PAGE_QUERY,
  PROJECT_ITEMS_PAGE_QUERY,
  RESOLVE_REPOSITORY_METADATA_QUERY,
  decodeViewerProjectsResponse,
  decodeViewerOrganizationsResponse,
  decodeOrganizationProjectsResponse,
  decodeResolveOrganizationProjectIdResponse,
  decodeResolveUserProjectIdResponse,
  decodeProjectStructureResponse,
  decodeProjectFieldsPageResponse,
  decodeProjectViewsPageResponse,
  decodeProjectItemsPageResponse,
  decodeResolveRepositoryMetadataResponse,
  normalizeOrganization,
  normalizeProjectField,
  normalizeProjectItem,
  normalizeProjectSummary,
  normalizeProjectView,
  buildProjectStructure,
  normalizeRateLimit,
  type WireRateLimit,
} from "./queries.ts";
import type {
  GithubOrganizationSummary,
  GithubProjectField,
  GithubProjectItem,
  GithubProjectStructure,
  GithubProjectSummary,
  GithubProjectView,
} from "./schemas.ts";
import {
  GithubProjectsAuthError,
  GithubProjectsGraphQlError,
  GithubProjectsNotFoundError,
  GithubProjectsRateLimitError,
  GithubProjectsTransportError,
  GithubProjectsValidationError,
  sanitizeErrorCause,
} from "./errors.ts";

export interface GitHubProjectsTransportCall {
  readonly query: string;
  readonly variables?: Record<string, unknown>;
}

export interface GitHubProjectsTransportResult {
  readonly status: number;
  readonly body: unknown;
}

export interface GitHubProjectsTransport {
  execute: (call: GitHubProjectsTransportCall) => Promise<GitHubProjectsTransportResult>;
}

/** Adapts an Effect GraphQL call to the Promise transport the client takes. */
export const toProjectsTransport = <E>(
  execute: (call: GitHubProjectsTransportCall) => Effect.Effect<GitHubProjectsTransportResult, E>,
) =>
  Effect.map(Effect.context<never>(), (context): GitHubProjectsTransport => {
    const run = Effect.runPromiseWith(context);
    return { execute: (call) => run(execute(call)) };
  });

export interface GitHubProjectsClientOptions {
  readonly host?: string;
  readonly pageSize?: number;
}

interface GithubProjectsPage<T> {
  readonly nodes: ReadonlyArray<T>;
  readonly hasNextPage: boolean;
  readonly endCursor: string | null;
}

export interface GithubRepositoryMetadata {
  readonly id: string;
  readonly nameWithOwner: string;
  readonly url: string;
  readonly labels: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly assignableUsers: ReadonlyArray<{ readonly id: string; readonly login: string }>;
  readonly issue: { readonly id: string } | null;
}

type WireProjectSummary = Parameters<typeof normalizeProjectSummary>[0];

function extractGraphQlErrors(record: Record<string, unknown>): unknown[] | null {
  const errors = record["errors"];
  return Array.isArray(errors) ? (errors as unknown[]) : null;
}

function isRateLimitGraphQlErrorEntry(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  const record = entry as Record<string, unknown>;
  return (
    record["type"] === "RATE_LIMITED" ||
    record["code"] === "RATE_LIMITED" ||
    (record["extensions"] != null &&
      typeof record["extensions"] === "object" &&
      (record["extensions"] as Record<string, unknown>)["code"] === "RATE_LIMITED")
  );
}

function isNotFoundGraphQlErrorEntry(entry: unknown): boolean {
  if (typeof entry !== "object" || entry === null) return false;
  return (entry as Record<string, unknown>)["type"] === "NOT_FOUND";
}

type GithubProjectsNotFoundResource =
  | "project"
  | "organization"
  | "user"
  | "repository"
  | "item"
  | "issue";

function notFoundResource(operation: string): GithubProjectsNotFoundResource {
  if (/repository/i.test(operation)) return "repository";
  if (/organization/i.test(operation)) return "organization";
  if (/user/i.test(operation)) return "user";
  return "project";
}

export class GitHubProjectsClient {
  readonly #transport: GitHubProjectsTransport;
  readonly #host: string;
  readonly #pageSize: number;

  constructor(transport: GitHubProjectsTransport, options: GitHubProjectsClientOptions = {}) {
    this.#transport = transport;
    this.#host = options.host ?? "github.com";
    this.#pageSize = options.pageSize ?? 50;
  }

  async listProjects(login?: string): Promise<Array<GithubProjectSummary>> {
    if (login === undefined) {
      return this.fetchAllPages("listViewerProjects", (after) =>
        this.fetchViewerProjectsPage(after),
      );
    }
    return this.fetchAllPages("listOrganizationProjects", (after) =>
      this.fetchOrganizationProjectsPage(login, after),
    );
  }

  async listOrganizationProjects(login: string): Promise<Array<GithubProjectSummary>> {
    return this.fetchAllPages("listOrganizationProjects", (after) =>
      this.fetchOrganizationProjectsPage(login, after),
    );
  }

  async listOrganizations(): Promise<Array<GithubOrganizationSummary>> {
    return this.fetchAllPages("listViewerOrganizations", (after) =>
      this.fetchViewerOrganizationsPage(after),
    );
  }

  async resolveProject(login: string, number: number): Promise<string> {
    const operation = "resolveProject";
    const identifier = `${login}#${number}`;
    const orgWire = await this.executeQuery(
      operation,
      RESOLVE_ORGANIZATION_PROJECT_ID_QUERY,
      { login, number },
      decodeResolveOrganizationProjectIdResponse,
    );
    if (orgWire.organization != null) {
      return this.requireProjectId(operation, identifier, orgWire.organization.projectV2);
    }
    const userWire = await this.executeQuery(
      operation,
      RESOLVE_USER_PROJECT_ID_QUERY,
      { login, number },
      decodeResolveUserProjectIdResponse,
    );
    if (userWire.user != null) {
      return this.requireProjectId(operation, identifier, userWire.user.projectV2);
    }
    throw new GithubProjectsNotFoundError({
      host: this.#host,
      operation,
      resource: "project",
      identifier,
    });
  }

  async getProjectStructure(
    projectId: string,
    options?: { includeViews?: boolean },
  ): Promise<GithubProjectStructure> {
    const includeViews = options?.includeViews ?? true;
    const operation = "getProjectStructure";
    const query = includeViews
      ? PROJECT_STRUCTURE_BY_ID_QUERY
      : PROJECT_STRUCTURE_BY_ID_NO_VIEWS_QUERY;
    const variables: Record<string, unknown> = { projectId, fieldsFirst: this.#pageSize };
    if (includeViews) variables["viewsFirst"] = this.#pageSize;
    const wire = await this.executeQuery(
      operation,
      query,
      variables,
      decodeProjectStructureResponse,
    );
    if (wire.node == null) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation,
        resource: "project",
        identifier: projectId,
      });
    }
    const node = wire.node;
    const summary = normalizeProjectSummary(node as WireProjectSummary);
    const fields: Array<GithubProjectField> = [];
    const fieldNodes = node.fields?.nodes ?? [];
    for (let index = 0; index < fieldNodes.length; index++) {
      const fieldNode = fieldNodes[index];
      if (fieldNode != null) fields.push(normalizeProjectField(fieldNode, index));
    }
    const views: Array<GithubProjectView> = [];
    if (includeViews) {
      const viewNodes = node.views?.nodes ?? [];
      for (let index = 0; index < viewNodes.length; index++) {
        const viewNode = viewNodes[index];
        if (viewNode != null) views.push(normalizeProjectView(viewNode));
      }
    }
    if (node.fields?.pageInfo.hasNextPage) {
      const cursor = node.fields.pageInfo.endCursor ?? undefined;
      if (cursor === undefined)
        throw new GithubProjectsValidationError({ operation, reason: "invalid-pagination" });
      fields.push(...(await this.listProjectFields(projectId, { after: cursor })));
    }
    if (includeViews && node.views?.pageInfo.hasNextPage) {
      const cursor = node.views.pageInfo.endCursor ?? undefined;
      if (cursor === undefined)
        throw new GithubProjectsValidationError({ operation, reason: "invalid-pagination" });
      views.push(...(await this.listProjectViews(projectId, { after: cursor })));
    }
    return buildProjectStructure({ summary, fields, views, viewsAvailable: includeViews });
  }

  async listProjectFields(
    projectId: string,
    options?: { after?: string },
  ): Promise<Array<GithubProjectField>> {
    return this.fetchAllPages("listProjectFields", async (after) =>
      this.fetchProjectFieldsPage(projectId, after !== undefined ? after : options?.after),
    );
  }

  async listProjectViews(
    projectId: string,
    options?: { after?: string },
  ): Promise<Array<GithubProjectView>> {
    return this.fetchAllPages("listProjectViews", async (after) =>
      this.fetchProjectViewsPage(projectId, after !== undefined ? after : options?.after),
    );
  }

  async listProjectItems(
    projectId: string,
    options?: { after?: string },
  ): Promise<Array<GithubProjectItem>> {
    return this.fetchAllPages("listProjectItems", async (after) =>
      this.fetchProjectItemsPage(projectId, after !== undefined ? after : options?.after),
    );
  }

  async resolveRepositoryMetadata(
    owner: string,
    name: string,
    issueNumber?: number,
    withIssue: boolean = false,
  ): Promise<GithubRepositoryMetadata> {
    const operation = "resolveRepositoryMetadata";
    const variables: Record<string, unknown> = { owner, name, withIssue };
    if (issueNumber !== undefined) variables["issueNumber"] = issueNumber;
    const wire = await this.executeQuery(
      operation,
      RESOLVE_REPOSITORY_METADATA_QUERY,
      variables,
      decodeResolveRepositoryMetadataResponse,
    );
    if (wire.repository == null) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation,
        resource: "repository",
        identifier: `${owner}/${name}`,
      });
    }
    const repository = wire.repository;
    const labels: Array<{ id: string; name: string }> = [];
    for (const label of repository.labels?.nodes ?? []) {
      if (label != null) labels.push({ id: label.id, name: label.name });
    }
    const assignableUsers: Array<{ id: string; login: string }> = [];
    for (const user of repository.assignableUsers?.nodes ?? []) {
      if (user != null) assignableUsers.push({ id: user.id, login: user.login });
    }
    let issue: { id: string } | null = null;
    if (withIssue && repository.issue != null) {
      issue = { id: repository.issue.id };
    }
    return {
      id: repository.id,
      nameWithOwner: repository.nameWithOwner,
      url: repository.url,
      labels,
      assignableUsers,
      issue,
    };
  }

  private requireProjectId(
    operation: string,
    identifier: string,
    projectV2: { readonly id: string } | null,
  ): string {
    if (projectV2 == null) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation,
        resource: "project",
        identifier,
      });
    }
    return projectV2.id;
  }

  private async fetchAllPages<T>(
    operation: string,
    fetchPage: (after: string | undefined) => Promise<GithubProjectsPage<T>>,
  ): Promise<Array<T>> {
    const nodes: Array<T> = [];
    const seenCursors = new Set<string>();
    let after: string | undefined;
    for (;;) {
      const page = await fetchPage(after);
      for (const node of page.nodes) nodes.push(node);
      if (!page.hasNextPage) break;
      if (page.endCursor == null) {
        throw new GithubProjectsValidationError({ operation, reason: "invalid-pagination" });
      }
      if (seenCursors.has(page.endCursor)) {
        throw new GithubProjectsValidationError({ operation, reason: "invalid-pagination" });
      }
      seenCursors.add(page.endCursor);
      after = page.endCursor;
    }
    return nodes;
  }

  private async fetchViewerProjectsPage(
    after?: string,
  ): Promise<GithubProjectsPage<GithubProjectSummary>> {
    const variables: Record<string, unknown> = {
      first: this.#pageSize,
      ...(after === undefined ? {} : { after }),
    };
    const wire = await this.executeQuery(
      "listViewerProjects",
      VIEWER_PROJECTS_QUERY,
      variables,
      decodeViewerProjectsResponse,
    );
    const connection = wire.viewer.projectsV2;
    const nodes: Array<GithubProjectSummary> = [];
    for (const node of connection.nodes ?? []) {
      if (node != null) nodes.push(normalizeProjectSummary(node));
    }
    return {
      nodes,
      hasNextPage: connection.pageInfo.hasNextPage,
      endCursor: connection.pageInfo.endCursor ?? null,
    };
  }

  private async fetchOrganizationProjectsPage(
    login: string,
    after?: string,
  ): Promise<GithubProjectsPage<GithubProjectSummary>> {
    const variables: Record<string, unknown> = {
      organization: login,
      first: this.#pageSize,
      ...(after === undefined ? {} : { after }),
    };
    const wire = await this.executeQuery(
      "listOrganizationProjects",
      ORGANIZATION_PROJECTS_QUERY,
      variables,
      decodeOrganizationProjectsResponse,
    );
    if (wire.organization == null) return { nodes: [], hasNextPage: false, endCursor: null };
    const connection = wire.organization.projectsV2;
    const nodes: Array<GithubProjectSummary> = [];
    for (const node of connection.nodes ?? []) {
      if (node != null) nodes.push(normalizeProjectSummary(node));
    }
    return {
      nodes,
      hasNextPage: connection.pageInfo.hasNextPage,
      endCursor: connection.pageInfo.endCursor ?? null,
    };
  }

  private async fetchViewerOrganizationsPage(
    after?: string,
  ): Promise<GithubProjectsPage<GithubOrganizationSummary>> {
    const variables: Record<string, unknown> = {
      first: this.#pageSize,
      ...(after === undefined ? {} : { after }),
    };
    const wire = await this.executeQuery(
      "listViewerOrganizations",
      VIEWER_ORGANIZATIONS_QUERY,
      variables,
      decodeViewerOrganizationsResponse,
    );
    const connection = wire.viewer.organizations;
    const nodes: Array<GithubOrganizationSummary> = [];
    for (const node of connection.nodes ?? []) {
      if (node != null) nodes.push(normalizeOrganization(node));
    }
    return {
      nodes,
      hasNextPage: connection.pageInfo.hasNextPage,
      endCursor: connection.pageInfo.endCursor ?? null,
    };
  }

  private async fetchProjectFieldsPage(
    projectId: string,
    after?: string,
  ): Promise<GithubProjectsPage<GithubProjectField>> {
    const variables: Record<string, unknown> = {
      projectId,
      first: this.#pageSize,
      ...(after === undefined ? {} : { after }),
    };
    const wire = await this.executeQuery(
      "listProjectFields",
      PROJECT_FIELDS_PAGE_QUERY,
      variables,
      decodeProjectFieldsPageResponse,
    );
    if (wire.node == null) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation: "listProjectFields",
        resource: "project",
        identifier: projectId,
      });
    }
    const node = wire.node;
    const connection = node.fields;
    if (connection == null) return { nodes: [], hasNextPage: false, endCursor: null };
    const nodes: Array<GithubProjectField> = [];
    const nodeList = connection.nodes ?? [];
    for (let index = 0; index < nodeList.length; index++) {
      const fieldNode = nodeList[index];
      if (fieldNode != null) nodes.push(normalizeProjectField(fieldNode, index));
    }
    return {
      nodes,
      hasNextPage: connection.pageInfo.hasNextPage,
      endCursor: connection.pageInfo.endCursor ?? null,
    };
  }

  private async fetchProjectViewsPage(
    projectId: string,
    after?: string,
  ): Promise<GithubProjectsPage<GithubProjectView>> {
    const variables: Record<string, unknown> = {
      projectId,
      first: this.#pageSize,
      ...(after === undefined ? {} : { after }),
    };
    const wire = await this.executeQuery(
      "listProjectViews",
      PROJECT_VIEWS_PAGE_QUERY,
      variables,
      decodeProjectViewsPageResponse,
    );
    if (wire.node == null) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation: "listProjectViews",
        resource: "project",
        identifier: projectId,
      });
    }
    const node = wire.node;
    const connection = node.views;
    if (connection == null) return { nodes: [], hasNextPage: false, endCursor: null };
    const nodes: Array<GithubProjectView> = [];
    for (const viewNode of connection.nodes ?? []) {
      if (viewNode != null) nodes.push(normalizeProjectView(viewNode));
    }
    return {
      nodes,
      hasNextPage: connection.pageInfo.hasNextPage,
      endCursor: connection.pageInfo.endCursor ?? null,
    };
  }

  private async fetchProjectItemsPage(
    projectId: string,
    after?: string,
  ): Promise<GithubProjectsPage<GithubProjectItem>> {
    const variables: Record<string, unknown> = {
      projectId,
      first: this.#pageSize,
      ...(after === undefined ? {} : { after }),
    };
    const wire = await this.executeQuery(
      "listProjectItems",
      PROJECT_ITEMS_PAGE_QUERY,
      variables,
      decodeProjectItemsPageResponse,
    );
    if (wire.node == null) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation: "listProjectItems",
        resource: "project",
        identifier: projectId,
      });
    }
    const node = wire.node;
    const items = node.items;
    if (items == null) return { nodes: [], hasNextPage: false, endCursor: null };
    const nodes: Array<GithubProjectItem> = [];
    for (const itemNode of items.nodes ?? []) {
      if (itemNode != null) nodes.push(normalizeProjectItem(itemNode, projectId));
    }
    return {
      nodes,
      hasNextPage: items.pageInfo.hasNextPage,
      endCursor: items.pageInfo.endCursor ?? null,
    };
  }

  private async executeQuery<TWire>(
    operation: string,
    query: string,
    variables: Record<string, unknown>,
    decode: (input: unknown) => Result.Result<TWire, unknown>,
  ): Promise<TWire> {
    let result: GitHubProjectsTransportResult;
    try {
      result = await this.#transport.execute({ query, variables });
    } catch (cause) {
      throw new GithubProjectsTransportError({
        host: this.#host,
        operation,
        stage: "network",
        cause: sanitizeErrorCause(cause),
      });
    }
    if (result.status < 200 || result.status >= 300) {
      throw this.httpStatusError(operation, result);
    }
    const body = result.body;
    if (typeof body !== "object" || body === null || Array.isArray(body)) {
      throw new GithubProjectsTransportError({ host: this.#host, operation, stage: "decode" });
    }
    const record = body as Record<string, unknown>;
    const graphQlErrors = extractGraphQlErrors(record);
    if (graphQlErrors !== null && graphQlErrors.length > 0) {
      throw this.graphQlError(operation, result.status, graphQlErrors, record);
    }
    const data = record["data"];
    if (typeof data !== "object" || data === null || Array.isArray(data)) {
      throw new GithubProjectsTransportError({ host: this.#host, operation, stage: "decode" });
    }
    const decoded = decode(data);
    if (Result.isFailure(decoded)) {
      throw new GithubProjectsTransportError({ host: this.#host, operation, stage: "decode" });
    }
    return Result.getOrThrow(decoded);
  }

  private httpStatusError(operation: string, result: GitHubProjectsTransportResult): never {
    const status = result.status;
    if (status === 429 || (status === 403 && this.bodyHasRateLimit(result.body))) {
      throw this.rateLimitError(operation, status, result.body);
    }
    if (status === 401) {
      throw new GithubProjectsAuthError({
        host: this.#host,
        operation,
        reason: "unauthenticated",
      });
    }
    if (status === 403) {
      throw new GithubProjectsAuthError({
        host: this.#host,
        operation,
        reason: "forbidden",
      });
    }
    throw new GithubProjectsTransportError({
      host: this.#host,
      operation,
      stage: "http-status",
      status,
    });
  }

  private bodyHasRateLimit(body: unknown): boolean {
    if (typeof body !== "object" || body === null) return false;
    const record = body as Record<string, unknown>;
    if (record["rateLimit"] != null) return true;
    const graphQlErrors = extractGraphQlErrors(record);
    return graphQlErrors !== null && graphQlErrors.some(isRateLimitGraphQlErrorEntry);
  }

  private rateLimitError(operation: string, status: number, body: unknown): never {
    const record =
      typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    const rateWire = normalizeRateLimit((record["rateLimit"] ?? null) as WireRateLimit | null);
    throw new GithubProjectsRateLimitError({
      host: this.#host,
      operation,
      isSecondary: status === 403,
      ...(rateWire === null
        ? {}
        : {
            remaining: rateWire.remaining,
            limit: rateWire.limit,
            resetAt: rateWire.resetAt,
            retryAtMs: rateWire.resetAtMs,
          }),
    });
  }

  private graphQlError(
    operation: string,
    status: number,
    errors: unknown[],
    record: Record<string, unknown>,
  ): never {
    if (errors.some(isRateLimitGraphQlErrorEntry)) {
      throw this.rateLimitError(operation, status, record);
    }
    if (errors.every(isNotFoundGraphQlErrorEntry)) {
      throw new GithubProjectsNotFoundError({
        host: this.#host,
        operation,
        resource: notFoundResource(operation),
      });
    }
    throw new GithubProjectsGraphQlError({
      host: this.#host,
      operation,
      status,
      errorTypes: errors.map((entry) => {
        if (typeof entry !== "object" || entry === null) return "UNKNOWN";
        const record = entry as Record<string, unknown>;
        if (typeof record["type"] === "string") return record["type"];
        if (typeof record["code"] === "string") return record["code"];
        return "UNKNOWN";
      }),
      errorCount: errors.length,
    });
  }
}
