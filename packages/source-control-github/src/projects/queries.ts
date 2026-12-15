import * as Exit from "effect/Exit";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import {
  computeProjectItemHash,
  type GithubIssueSummary,
  type GithubOrganizationSummary,
  type GithubPageInfo,
  type GithubProjectActor,
  type GithubProjectField,
  type GithubProjectFieldValue,
  type GithubProjectItem,
  type GithubProjectItemContent,
  type GithubProjectItemContentType,
  type GithubProjectLabel,
  type GithubProjectMilestone,
  type GithubProjectOwner,
  type GithubProjectRepositoryRef,
  type GithubProjectSingleSelectField,
  type GithubProjectStructure,
  type GithubProjectSummary,
  type GithubProjectView,
  type GithubProjectViewLayout,
  type GithubRateLimitInfo,
} from "./schemas.ts";

const RATE_LIMIT_SELECTION = `
  rateLimit {
    limit
    remaining
    used
    cost
    resetAt
  }
`;

const PROJECT_SUMMARY_FRAGMENT = `
fragment ProjectSummaryFields on ProjectV2 {
  id
  number
  title
  shortDescription
  readme
  url
  closed
  public
  template
  viewerCanUpdate
  createdAt
  updatedAt
  owner {
    __typename
    id
    ... on User {
      login
    }
    ... on Organization {
      login
    }
  }
}
`;

const PROJECT_FIELD_FRAGMENT = `
fragment ProjectFieldFields on ProjectV2FieldConfiguration {
  __typename
  ... on ProjectV2FieldCommon {
    id
    name
    dataType
    createdAt
    updatedAt
  }
  ... on ProjectV2SingleSelectField {
    options {
      id
      name
      color
      description
    }
  }
  ... on ProjectV2IterationField {
    configuration {
      duration
      startDay
      iterations {
        id
        title
        startDate
        duration
      }
      completedIterations {
        id
        title
        startDate
        duration
      }
    }
  }
}
`;

const PROJECT_VIEW_FRAGMENT = `
fragment ProjectViewFields on ProjectV2View {
  id
  number
  name
  layout
  filter
  createdAt
  updatedAt
  fields(first: 50) {
    nodes {
      ... on ProjectV2FieldCommon {
        id
      }
    }
  }
  groupByFields(first: 10) {
    nodes {
      ... on ProjectV2FieldCommon {
        id
      }
    }
  }
  verticalGroupByFields(first: 10) {
    nodes {
      ... on ProjectV2FieldCommon {
        id
      }
    }
  }
  sortByFields(first: 10) {
    nodes {
      direction
      field {
        ... on ProjectV2FieldCommon {
          id
        }
      }
    }
  }
}
`;

const ISSUE_CORE_SELECTION = `
  id
  number
  title
  body
  url
  state
  stateReason
  createdAt
  updatedAt
  closedAt
  repository {
    id
    nameWithOwner
    url
  }
  author {
    login
    avatarUrl
    ... on User {
      id
      name
    }
  }
  assignees(first: 50) {
    nodes {
      id
      login
      name
      avatarUrl
    }
  }
  labels(first: 50) {
    nodes {
      id
      name
      color
      description
    }
  }
  milestone {
    id
    number
    title
    state
    dueOn
    url
  }
`;

const PROJECT_ITEM_FRAGMENT = `
fragment ProjectItemFields on ProjectV2Item {
  id
  type
  isArchived
  createdAt
  updatedAt
  project {
    id
  }
  content {
    __typename
    ... on Issue {
      ${ISSUE_CORE_SELECTION}
    }
    ... on PullRequest {
      id
      number
      title
      body
      url
      state
      isDraft
      headRefName
      baseRefName
      createdAt
      updatedAt
      closedAt
      mergedAt
      repository {
        id
        nameWithOwner
        url
      }
      author {
        login
        avatarUrl
        ... on User {
          id
          name
        }
      }
      assignees(first: 50) {
        nodes {
          id
          login
          name
          avatarUrl
        }
      }
      labels(first: 50) {
        nodes {
          id
          name
          color
          description
        }
      }
      milestone {
        id
        number
        title
        state
        dueOn
        url
      }
    }
    ... on DraftIssue {
      id
      title
      body
      createdAt
      updatedAt
      creator {
        login
        avatarUrl
        ... on User {
          id
          name
        }
      }
      assignees(first: 50) {
        nodes {
          id
          login
          name
          avatarUrl
        }
      }
    }
  }
  fieldValues(first: 50) {
    nodes {
      __typename
      ... on ProjectV2ItemFieldSingleSelectValue {
        id
        optionId
        name
        color
        updatedAt
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldIterationValue {
        id
        iterationId
        title
        startDate
        duration
        updatedAt
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldDateValue {
        id
        date
        updatedAt
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldNumberValue {
        id
        number
        updatedAt
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldTextValue {
        id
        text
        updatedAt
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldUserValue {
        users(first: 50) {
          nodes {
            id
            login
            name
            avatarUrl
          }
        }
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldLabelValue {
        labels(first: 50) {
          nodes {
            id
            name
            color
            description
          }
        }
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldMilestoneValue {
        milestone {
          id
          number
          title
          state
          dueOn
          url
        }
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldRepositoryValue {
        repository {
          id
          nameWithOwner
          url
        }
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldMultiSelectValue {
        updatedAt
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldPullRequestValue {
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemFieldReviewerValue {
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
      ... on ProjectV2ItemIssueFieldValue {
        field {
          ... on ProjectV2FieldCommon {
            id
            name
            dataType
          }
        }
      }
    }
  }
}
`;

export const VIEWER_PROJECTS_QUERY = `
${PROJECT_SUMMARY_FRAGMENT}
query ViewerProjects($first: Int!, $after: String, $query: String) {
  viewer {
    id
    login
    projectsV2(first: $first, after: $after, query: $query, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ...ProjectSummaryFields
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const VIEWER_ORGANIZATIONS_QUERY = `
query ViewerOrganizations($first: Int!, $after: String) {
  viewer {
    id
    login
    organizations(first: $first, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        id
        login
        name
        avatarUrl
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const ORGANIZATION_PROJECTS_QUERY = `
${PROJECT_SUMMARY_FRAGMENT}
query OrganizationProjects($organization: String!, $first: Int!, $after: String, $query: String) {
  organization(login: $organization) {
    id
    login
    projectsV2(first: $first, after: $after, query: $query, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
        ...ProjectSummaryFields
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const RESOLVE_ORGANIZATION_PROJECT_ID_QUERY = `
query ResolveOrganizationProjectId($login: String!, $number: Int!) {
  organization(login: $login) {
    projectV2(number: $number) {
      id
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const RESOLVE_USER_PROJECT_ID_QUERY = `
query ResolveUserProjectId($login: String!, $number: Int!) {
  user(login: $login) {
    projectV2(number: $number) {
      id
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const PROJECT_STRUCTURE_BY_ID_QUERY = `
${PROJECT_SUMMARY_FRAGMENT}
${PROJECT_FIELD_FRAGMENT}
${PROJECT_VIEW_FRAGMENT}
query ProjectStructureById($projectId: ID!, $fieldsFirst: Int!, $viewsFirst: Int!) {
  node(id: $projectId) {
    __typename
    ... on ProjectV2 {
      ...ProjectSummaryFields
      fields(first: $fieldsFirst) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ProjectFieldFields
        }
      }
      views(first: $viewsFirst) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ProjectViewFields
        }
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const PROJECT_STRUCTURE_BY_ID_NO_VIEWS_QUERY = `
${PROJECT_SUMMARY_FRAGMENT}
${PROJECT_FIELD_FRAGMENT}
query ProjectStructureByIdNoViews($projectId: ID!, $fieldsFirst: Int!) {
  node(id: $projectId) {
    __typename
    ... on ProjectV2 {
      ...ProjectSummaryFields
      fields(first: $fieldsFirst) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ProjectFieldFields
        }
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const PROJECT_FIELDS_PAGE_QUERY = `
${PROJECT_FIELD_FRAGMENT}
query ProjectFieldsPage($projectId: ID!, $first: Int!, $after: String) {
  node(id: $projectId) {
    __typename
    ... on ProjectV2 {
      fields(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ProjectFieldFields
        }
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const PROJECT_VIEWS_PAGE_QUERY = `
${PROJECT_VIEW_FRAGMENT}
query ProjectViewsPage($projectId: ID!, $first: Int!, $after: String) {
  node(id: $projectId) {
    __typename
    ... on ProjectV2 {
      views(first: $first, after: $after) {
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ProjectViewFields
        }
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const PROJECT_ITEMS_PAGE_QUERY = `
${PROJECT_ITEM_FRAGMENT}
query ProjectItemsPage($projectId: ID!, $first: Int!, $after: String, $query: String) {
  node(id: $projectId) {
    __typename
    ... on ProjectV2 {
      id
      items(first: $first, after: $after, query: $query) {
        totalCount
        pageInfo {
          hasNextPage
          endCursor
        }
        nodes {
          ...ProjectItemFields
        }
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const RESOLVE_REPOSITORY_METADATA_QUERY = `
query ResolveRepositoryMetadata($owner: String!, $name: String!, $issueNumber: Int, $withIssue: Boolean!) {
  repository(owner: $owner, name: $name) {
    id
    nameWithOwner
    url
    labels(first: 100) {
      nodes {
        id
        name
      }
    }
    assignableUsers(first: 100) {
      nodes {
        id
        login
      }
    }
    issue(number: $issueNumber) @include(if: $withIssue) {
      id
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const UPDATE_PROJECT_ITEM_FIELD_VALUE_MUTATION = `
${PROJECT_ITEM_FRAGMENT}
mutation UpdateProjectItemFieldValue($input: UpdateProjectV2ItemFieldValueInput!) {
  updateProjectV2ItemFieldValue(input: $input) {
    projectV2Item {
      ...ProjectItemFields
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const CLEAR_PROJECT_ITEM_FIELD_VALUE_MUTATION = `
${PROJECT_ITEM_FRAGMENT}
mutation ClearProjectItemFieldValue($input: ClearProjectV2ItemFieldValueInput!) {
  clearProjectV2ItemFieldValue(input: $input) {
    projectV2Item {
      ...ProjectItemFields
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const ADD_PROJECT_DRAFT_ISSUE_MUTATION = `
${PROJECT_ITEM_FRAGMENT}
mutation AddProjectDraftIssue($input: AddProjectV2DraftIssueInput!) {
  addProjectV2DraftIssue(input: $input) {
    projectItem {
      ...ProjectItemFields
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const UPDATE_PROJECT_DRAFT_ISSUE_MUTATION = `
mutation UpdateProjectDraftIssue($input: UpdateProjectV2DraftIssueInput!) {
  updateProjectV2DraftIssue(input: $input) {
    draftIssue {
      id
      title
      body
      createdAt
      updatedAt
      creator {
        login
        avatarUrl
        ... on User {
          id
          name
        }
      }
      assignees(first: 50) {
        nodes {
          id
          login
          name
          avatarUrl
        }
      }
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const ADD_PROJECT_ITEM_BY_ID_MUTATION = `
${PROJECT_ITEM_FRAGMENT}
mutation AddProjectItemById($input: AddProjectV2ItemByIdInput!) {
  addProjectV2ItemById(input: $input) {
    item {
      ...ProjectItemFields
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const CREATE_ISSUE_MUTATION = `
mutation CreateProjectIssue($input: CreateIssueInput!) {
  createIssue(input: $input) {
    issue {
      ${ISSUE_CORE_SELECTION}
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

export const UPDATE_ISSUE_MUTATION = `
mutation UpdateProjectIssue($input: UpdateIssueInput!) {
  updateIssue(input: $input) {
    issue {
      ${ISSUE_CORE_SELECTION}
    }
  }
  ${RATE_LIMIT_SELECTION}
}
`;

// Wire schemas and hoisted decoders

export const WireRateLimit = Schema.Struct({
  limit: Schema.Int,
  remaining: Schema.Int,
  used: Schema.optionalKey(Schema.Int),
  cost: Schema.optionalKey(Schema.Int),
  resetAt: Schema.String,
});
export type WireRateLimit = typeof WireRateLimit.Type;

const WirePageInfo = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const WireOwner = Schema.Struct({
  __typename: Schema.optionalKey(Schema.String),
  id: Schema.String,
  login: Schema.optionalKey(Schema.String),
});

const WireProjectSummary = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  shortDescription: Schema.optionalKey(Schema.NullOr(Schema.String)),
  readme: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.String,
  closed: Schema.optionalKey(Schema.Boolean),
  public: Schema.optionalKey(Schema.Boolean),
  template: Schema.optionalKey(Schema.Boolean),
  viewerCanUpdate: Schema.optionalKey(Schema.Boolean),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  owner: WireOwner,
});
type WireProjectSummary = typeof WireProjectSummary.Type;

const WireProjectConnection = Schema.Struct({
  totalCount: Schema.optionalKey(Schema.Int),
  pageInfo: WirePageInfo,
  nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireProjectSummary))),
});

const WireOrganization = Schema.Struct({
  id: Schema.String,
  login: Schema.String,
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  avatarUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const WireFieldOption = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

const WireIterationEntry = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  startDate: Schema.String,
  duration: Schema.Int,
});

const WireFieldNode = Schema.Struct({
  __typename: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
  name: Schema.optionalKey(Schema.String),
  dataType: Schema.optionalKey(Schema.String),
  createdAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  updatedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  options: Schema.optionalKey(Schema.NullOr(Schema.Array(WireFieldOption))),
  configuration: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        duration: Schema.Int,
        startDay: Schema.optionalKey(Schema.Int),
        iterations: Schema.optionalKey(Schema.Array(WireIterationEntry)),
        completedIterations: Schema.optionalKey(Schema.Array(WireIterationEntry)),
      }),
    ),
  ),
});
export type WireFieldNode = typeof WireFieldNode.Type;

const WireFieldRefConnection = Schema.Struct({
  nodes: Schema.optionalKey(
    Schema.NullOr(
      Schema.Array(
        Schema.NullOr(
          Schema.Struct({
            id: Schema.optionalKey(Schema.String),
          }),
        ),
      ),
    ),
  ),
});

const WireViewNode = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  name: Schema.String,
  layout: Schema.String,
  filter: Schema.optionalKey(Schema.NullOr(Schema.String)),
  createdAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  updatedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  fields: Schema.optionalKey(Schema.NullOr(WireFieldRefConnection)),
  groupByFields: Schema.optionalKey(Schema.NullOr(WireFieldRefConnection)),
  verticalGroupByFields: Schema.optionalKey(Schema.NullOr(WireFieldRefConnection)),
  sortByFields: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        nodes: Schema.optionalKey(
          Schema.NullOr(
            Schema.Array(
              Schema.NullOr(
                Schema.Struct({
                  direction: Schema.String,
                  field: Schema.optionalKey(
                    Schema.NullOr(
                      Schema.Struct({
                        id: Schema.optionalKey(Schema.String),
                      }),
                    ),
                  ),
                }),
              ),
            ),
          ),
        ),
      }),
    ),
  ),
});
export type WireViewNode = typeof WireViewNode.Type;

const WireActor = Schema.Struct({
  id: Schema.optionalKey(Schema.NullOr(Schema.String)),
  login: Schema.String,
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  avatarUrl: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
type WireActor = typeof WireActor.Type;

const WireLabel = Schema.Struct({
  id: Schema.optionalKey(Schema.NullOr(Schema.String)),
  name: Schema.String,
  color: Schema.optionalKey(Schema.NullOr(Schema.String)),
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
});
type WireLabel = typeof WireLabel.Type;

const WireMilestone = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  state: Schema.String,
  dueOn: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.String,
});
type WireMilestone = typeof WireMilestone.Type;

const WireRepositoryRef = Schema.Struct({
  id: Schema.String,
  nameWithOwner: Schema.String,
  url: Schema.String,
});
type WireRepositoryRef = typeof WireRepositoryRef.Type;

const WireIssueNode = Schema.Struct({
  __typename: Schema.optionalKey(Schema.String),
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  body: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.String,
  state: Schema.String,
  stateReason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  closedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  repository: Schema.optionalKey(Schema.NullOr(WireRepositoryRef)),
  author: Schema.optionalKey(Schema.NullOr(WireActor)),
  assignees: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireActor))) })),
  ),
  labels: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireLabel))) })),
  ),
  milestone: Schema.optionalKey(Schema.NullOr(WireMilestone)),
});
type WireIssueNode = typeof WireIssueNode.Type;

const WireItemContentNode = Schema.Struct({
  __typename: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
  number: Schema.optionalKey(Schema.Int),
  title: Schema.optionalKey(Schema.String),
  body: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.optionalKey(Schema.String),
  state: Schema.optionalKey(Schema.String),
  stateReason: Schema.optionalKey(Schema.NullOr(Schema.String)),
  isDraft: Schema.optionalKey(Schema.Boolean),
  headRefName: Schema.optionalKey(Schema.String),
  baseRefName: Schema.optionalKey(Schema.String),
  createdAt: Schema.optionalKey(Schema.String),
  updatedAt: Schema.optionalKey(Schema.String),
  closedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  mergedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  repository: Schema.optionalKey(Schema.NullOr(WireRepositoryRef)),
  author: Schema.optionalKey(Schema.NullOr(WireActor)),
  creator: Schema.optionalKey(Schema.NullOr(WireActor)),
  assignees: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireActor))) })),
  ),
  labels: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireLabel))) })),
  ),
  milestone: Schema.optionalKey(Schema.NullOr(WireMilestone)),
});

const WireItemFieldValueNode = Schema.Struct({
  __typename: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
  updatedAt: Schema.optionalKey(Schema.NullOr(Schema.String)),
  optionId: Schema.optionalKey(Schema.NullOr(Schema.String)),
  name: Schema.optionalKey(Schema.NullOr(Schema.String)),
  color: Schema.optionalKey(Schema.NullOr(Schema.String)),
  iterationId: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  startDate: Schema.optionalKey(Schema.String),
  duration: Schema.optionalKey(Schema.Int),
  date: Schema.optionalKey(Schema.NullOr(Schema.String)),
  number: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
  text: Schema.optionalKey(Schema.NullOr(Schema.String)),
  users: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireActor))) })),
  ),
  labels: Schema.optionalKey(
    Schema.NullOr(Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireLabel))) })),
  ),
  milestone: Schema.optionalKey(Schema.NullOr(WireMilestone)),
  repository: Schema.optionalKey(Schema.NullOr(WireRepositoryRef)),
  field: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        id: Schema.optionalKey(Schema.String),
        name: Schema.optionalKey(Schema.String),
        dataType: Schema.optionalKey(Schema.String),
      }),
    ),
  ),
});
type WireItemFieldValueNode = typeof WireItemFieldValueNode.Type;

const WireProjectItemNode = Schema.Struct({
  id: Schema.String,
  type: Schema.optionalKey(Schema.String),
  isArchived: Schema.optionalKey(Schema.Boolean),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  project: Schema.optionalKey(Schema.NullOr(Schema.Struct({ id: Schema.String }))),
  content: Schema.optionalKey(Schema.NullOr(WireItemContentNode)),
  fieldValues: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireItemFieldValueNode))),
      }),
    ),
  ),
});
type WireProjectItemNode = typeof WireProjectItemNode.Type;

const ViewerProjectsResponse = Schema.Struct({
  viewer: Schema.Struct({
    id: Schema.String,
    login: Schema.String,
    projectsV2: WireProjectConnection,
  }),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ViewerOrganizationsResponse = Schema.Struct({
  viewer: Schema.Struct({
    id: Schema.String,
    login: Schema.String,
    organizations: Schema.Struct({
      pageInfo: WirePageInfo,
      nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireOrganization))),
    }),
  }),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const OrganizationProjectsResponse = Schema.Struct({
  organization: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      login: Schema.String,
      projectsV2: WireProjectConnection,
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ResolveOrganizationProjectIdResponse = Schema.Struct({
  organization: Schema.NullOr(
    Schema.Struct({
      projectV2: Schema.NullOr(Schema.Struct({ id: Schema.String })),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ResolveUserProjectIdResponse = Schema.Struct({
  user: Schema.NullOr(
    Schema.Struct({
      projectV2: Schema.NullOr(Schema.Struct({ id: Schema.String })),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ProjectStructureNode = Schema.Struct({
  __typename: Schema.optionalKey(Schema.String),
  id: Schema.optionalKey(Schema.String),
  number: Schema.optionalKey(Schema.Int),
  title: Schema.optionalKey(Schema.String),
  shortDescription: Schema.optionalKey(Schema.NullOr(Schema.String)),
  readme: Schema.optionalKey(Schema.NullOr(Schema.String)),
  url: Schema.optionalKey(Schema.String),
  closed: Schema.optionalKey(Schema.Boolean),
  public: Schema.optionalKey(Schema.Boolean),
  template: Schema.optionalKey(Schema.Boolean),
  viewerCanUpdate: Schema.optionalKey(Schema.Boolean),
  createdAt: Schema.optionalKey(Schema.String),
  updatedAt: Schema.optionalKey(Schema.String),
  owner: Schema.optionalKey(WireOwner),
  fields: Schema.optionalKey(
    Schema.Struct({
      pageInfo: WirePageInfo,
      nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireFieldNode))),
    }),
  ),
  views: Schema.optionalKey(
    Schema.NullOr(
      Schema.Struct({
        pageInfo: WirePageInfo,
        nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireViewNode))),
      }),
    ),
  ),
});

const ProjectStructureResponse = Schema.Struct({
  node: Schema.NullOr(ProjectStructureNode),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ProjectFieldsPageResponse = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      __typename: Schema.optionalKey(Schema.String),
      fields: Schema.optionalKey(
        Schema.Struct({
          pageInfo: WirePageInfo,
          nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireFieldNode))),
        }),
      ),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ProjectViewsPageResponse = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      __typename: Schema.optionalKey(Schema.String),
      views: Schema.optionalKey(
        Schema.NullOr(
          Schema.Struct({
            pageInfo: WirePageInfo,
            nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireViewNode))),
          }),
        ),
      ),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ProjectItemsPageResponse = Schema.Struct({
  node: Schema.NullOr(
    Schema.Struct({
      __typename: Schema.optionalKey(Schema.String),
      id: Schema.optionalKey(Schema.String),
      items: Schema.optionalKey(
        Schema.Struct({
          totalCount: Schema.optionalKey(Schema.Int),
          pageInfo: WirePageInfo,
          nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireProjectItemNode))),
        }),
      ),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ResolveRepositoryMetadataResponse = Schema.Struct({
  repository: Schema.NullOr(
    Schema.Struct({
      id: Schema.String,
      nameWithOwner: Schema.String,
      url: Schema.String,
      labels: Schema.optionalKey(
        Schema.NullOr(
          Schema.Struct({
            nodes: Schema.NullOr(
              Schema.Array(
                Schema.NullOr(Schema.Struct({ id: Schema.String, name: Schema.String })),
              ),
            ),
          }),
        ),
      ),
      assignableUsers: Schema.optionalKey(
        Schema.NullOr(
          Schema.Struct({
            nodes: Schema.NullOr(
              Schema.Array(
                Schema.NullOr(Schema.Struct({ id: Schema.String, login: Schema.String })),
              ),
            ),
          }),
        ),
      ),
      issue: Schema.optionalKey(Schema.NullOr(Schema.Struct({ id: Schema.String }))),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const UpdateItemFieldValueResponse = Schema.Struct({
  updateProjectV2ItemFieldValue: Schema.NullOr(
    Schema.Struct({
      projectV2Item: Schema.NullOr(WireProjectItemNode),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const ClearItemFieldValueResponse = Schema.Struct({
  clearProjectV2ItemFieldValue: Schema.NullOr(
    Schema.Struct({
      projectV2Item: Schema.NullOr(WireProjectItemNode),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const AddDraftIssueResponse = Schema.Struct({
  addProjectV2DraftIssue: Schema.NullOr(
    Schema.Struct({
      projectItem: Schema.NullOr(WireProjectItemNode),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const UpdateDraftIssueResponse = Schema.Struct({
  updateProjectV2DraftIssue: Schema.NullOr(
    Schema.Struct({
      draftIssue: Schema.NullOr(
        Schema.Struct({
          id: Schema.String,
          title: Schema.String,
          body: Schema.optionalKey(Schema.NullOr(Schema.String)),
          createdAt: Schema.String,
          updatedAt: Schema.String,
          creator: Schema.optionalKey(Schema.NullOr(WireActor)),
          assignees: Schema.optionalKey(
            Schema.NullOr(
              Schema.Struct({ nodes: Schema.NullOr(Schema.Array(Schema.NullOr(WireActor))) }),
            ),
          ),
        }),
      ),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const AddItemByIdResponse = Schema.Struct({
  addProjectV2ItemById: Schema.NullOr(
    Schema.Struct({
      item: Schema.NullOr(WireProjectItemNode),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const CreateIssueResponse = Schema.Struct({
  createIssue: Schema.NullOr(
    Schema.Struct({
      issue: Schema.NullOr(WireIssueNode),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

const UpdateIssueResponse = Schema.Struct({
  updateIssue: Schema.NullOr(
    Schema.Struct({
      issue: Schema.NullOr(WireIssueNode),
    }),
  ),
  rateLimit: Schema.optionalKey(Schema.NullOr(WireRateLimit)),
});

function makeDecoder<S extends Schema.Codec<unknown, unknown, never, never>>(schema: S) {
  const decodeExit = Schema.decodeUnknownExit(schema);
  return (input: unknown): Result.Result<S["Type"], unknown> => {
    const exit = decodeExit(input);
    return Exit.isSuccess(exit) ? Result.succeed(exit.value) : Result.fail(exit.cause);
  };
}

export const decodeViewerProjectsResponse = makeDecoder(ViewerProjectsResponse);
export const decodeViewerOrganizationsResponse = makeDecoder(ViewerOrganizationsResponse);
export const decodeOrganizationProjectsResponse = makeDecoder(OrganizationProjectsResponse);
export const decodeResolveOrganizationProjectIdResponse = makeDecoder(
  ResolveOrganizationProjectIdResponse,
);
export const decodeResolveUserProjectIdResponse = makeDecoder(ResolveUserProjectIdResponse);
export const decodeProjectStructureResponse = makeDecoder(ProjectStructureResponse);
export const decodeProjectFieldsPageResponse = makeDecoder(ProjectFieldsPageResponse);
export const decodeProjectViewsPageResponse = makeDecoder(ProjectViewsPageResponse);
export const decodeProjectItemsPageResponse = makeDecoder(ProjectItemsPageResponse);
export const decodeResolveRepositoryMetadataResponse = makeDecoder(
  ResolveRepositoryMetadataResponse,
);
export const decodeUpdateItemFieldValueResponse = makeDecoder(UpdateItemFieldValueResponse);
export const decodeClearItemFieldValueResponse = makeDecoder(ClearItemFieldValueResponse);
export const decodeAddDraftIssueResponse = makeDecoder(AddDraftIssueResponse);
export const decodeUpdateDraftIssueResponse = makeDecoder(UpdateDraftIssueResponse);
export const decodeAddItemByIdResponse = makeDecoder(AddItemByIdResponse);
export const decodeCreateIssueResponse = makeDecoder(CreateIssueResponse);
export const decodeUpdateIssueResponse = makeDecoder(UpdateIssueResponse);

// Normalizers

export function normalizeRateLimit(
  wire: WireRateLimit | null | undefined,
): GithubRateLimitInfo | null {
  if (wire === null || wire === undefined) return null;
  const parsedMs = Date.parse(wire.resetAt);
  const resetAtMs = Number.isFinite(parsedMs) ? parsedMs : 0;
  return {
    limit: wire.limit,
    remaining: wire.remaining,
    used: wire.used ?? Math.max(0, wire.limit - wire.remaining),
    cost: wire.cost ?? 1,
    resetAt: wire.resetAt,
    resetAtMs,
  };
}

export function normalizePageInfo(wire: {
  readonly hasNextPage: boolean;
  readonly endCursor?: string | null | undefined;
}): GithubPageInfo {
  return {
    hasNextPage: wire.hasNextPage,
    endCursor: wire.endCursor ?? null,
  };
}

export function normalizeOrganization(wire: {
  readonly id: string;
  readonly login: string;
  readonly name?: string | null | undefined;
  readonly avatarUrl?: string | null | undefined;
}): GithubOrganizationSummary {
  return {
    id: wire.id,
    login: wire.login,
    name: wire.name ?? null,
    avatarUrl: wire.avatarUrl ?? null,
  };
}

function normalizeOwner(wire: {
  readonly __typename?: string | undefined;
  readonly id: string;
  readonly login?: string | undefined;
}): GithubProjectOwner {
  const kind = wire.__typename === "Organization" ? "organization" : "user";
  return {
    kind,
    id: wire.id,
    login: wire.login ?? "",
  };
}

export function normalizeProjectSummary(wire: WireProjectSummary): GithubProjectSummary {
  return {
    id: wire.id,
    number: wire.number,
    title: wire.title,
    shortDescription: wire.shortDescription ?? null,
    readme: wire.readme ?? null,
    url: wire.url,
    closed: wire.closed ?? false,
    public: wire.public ?? false,
    template: wire.template ?? false,
    viewerCanUpdate: wire.viewerCanUpdate ?? false,
    owner: normalizeOwner(wire.owner),
    createdAt: wire.createdAt,
    updatedAt: wire.updatedAt,
  };
}

export function normalizeProjectField(
  wire: WireFieldNode,
  fallbackIndex: number,
): GithubProjectField {
  const id = wire.id ?? `unknown-field-${fallbackIndex}`;
  const name = wire.name ?? "";
  const rawDataType = wire.dataType ?? "UNKNOWN";
  const rawTypename = wire.__typename ?? "UnknownProjectV2Field";
  const createdAt = wire.createdAt ?? null;
  const updatedAt = wire.updatedAt ?? null;

  if (rawDataType === "SINGLE_SELECT" || rawTypename === "ProjectV2SingleSelectField") {
    const options = (wire.options ?? []).map((opt) => ({
      id: opt.id,
      name: opt.name,
      color: opt.color ?? "GRAY",
      description: opt.description ?? null,
    }));
    const normalized: GithubProjectSingleSelectField = {
      kind: "single_select",
      id,
      name,
      isStatus: name.trim().toLowerCase() === "status",
      options,
      createdAt,
      updatedAt,
    };
    return normalized;
  }

  if (
    (rawDataType === "ITERATION" || rawTypename === "ProjectV2IterationField") &&
    wire.configuration != null
  ) {
    return {
      kind: "iteration",
      id,
      name,
      configuration: {
        duration: wire.configuration.duration,
        startDay: wire.configuration.startDay ?? 1,
        iterations: (wire.configuration.iterations ?? []).map((entry) => ({
          id: entry.id,
          title: entry.title,
          startDate: entry.startDate,
          duration: entry.duration,
        })),
        completedIterations: (wire.configuration.completedIterations ?? []).map((entry) => ({
          id: entry.id,
          title: entry.title,
          startDate: entry.startDate,
          duration: entry.duration,
        })),
      },
      createdAt,
      updatedAt,
    };
  }

  switch (rawDataType) {
    case "DATE":
      return { kind: "date", id, name, createdAt, updatedAt };
    case "NUMBER":
      return { kind: "number", id, name, createdAt, updatedAt };
    case "TEXT":
      return { kind: "text", id, name, createdAt, updatedAt };
    case "TITLE":
      return { kind: "title", id, name, createdAt, updatedAt };
    case "ASSIGNEES":
      return { kind: "assignees", id, name, createdAt, updatedAt };
    case "LABELS":
      return { kind: "labels", id, name, createdAt, updatedAt };
    case "MILESTONE":
      return { kind: "milestone", id, name, createdAt, updatedAt };
    case "REPOSITORY":
      return { kind: "repository", id, name, createdAt, updatedAt };
    default:
      return {
        kind: "unsupported",
        id,
        name,
        rawDataType,
        rawTypename,
        createdAt,
        updatedAt,
      };
  }
}

function extractFieldRefIds(
  connection:
    | {
        readonly nodes?:
          | ReadonlyArray<{ readonly id?: string | undefined } | null>
          | null
          | undefined;
      }
    | null
    | undefined,
): ReadonlyArray<string> {
  return (connection?.nodes ?? []).flatMap((node) =>
    node?.id !== undefined && node.id.length > 0 ? [node.id] : [],
  );
}

function normalizeViewLayout(layout: string): GithubProjectViewLayout {
  switch (layout) {
    case "BOARD_LAYOUT":
      return "board";
    case "TABLE_LAYOUT":
      return "table";
    case "ROADMAP_LAYOUT":
      return "roadmap";
    default:
      return "unknown";
  }
}

export function normalizeProjectView(wire: WireViewNode): GithubProjectView {
  const sortBy = (wire.sortByFields?.nodes ?? []).flatMap((entry) => {
    const fieldId = entry?.field?.id;
    if (fieldId === undefined || fieldId.length === 0) return [];
    const direction: "ASC" | "DESC" = entry?.direction === "DESC" ? "DESC" : "ASC";
    return [{ fieldId, direction }];
  });

  return {
    id: wire.id,
    number: wire.number,
    name: wire.name,
    layout: normalizeViewLayout(wire.layout),
    filter: wire.filter ?? null,
    visibleFieldIds: [...extractFieldRefIds(wire.fields)],
    groupByFieldIds: [...extractFieldRefIds(wire.groupByFields)],
    verticalGroupByFieldIds: [...extractFieldRefIds(wire.verticalGroupByFields)],
    sortBy,
    createdAt: wire.createdAt ?? null,
    updatedAt: wire.updatedAt ?? null,
  };
}

export function buildProjectStructure(input: {
  readonly summary: GithubProjectSummary;
  readonly fields: ReadonlyArray<GithubProjectField>;
  readonly views: ReadonlyArray<GithubProjectView>;
  readonly viewsAvailable: boolean;
}): GithubProjectStructure {
  const statusField = input.fields.find(
    (field): field is GithubProjectSingleSelectField =>
      field.kind === "single_select" && field.isStatus,
  );
  return {
    project: input.summary,
    statusFieldId: statusField?.id ?? null,
    fields: [...input.fields],
    views: [...input.views],
    viewsAvailable: input.viewsAvailable,
  };
}

export function normalizeActor(wire: WireActor | null | undefined): GithubProjectActor | null {
  if (wire === null || wire === undefined) return null;
  const login = wire.login.trim();
  if (login.length === 0) return null;
  return {
    id: wire.id ?? null,
    login,
    name: wire.name ?? null,
    avatarUrl: wire.avatarUrl ?? null,
  };
}

export function normalizeActors(
  nodes: ReadonlyArray<WireActor | null> | null | undefined,
): Array<GithubProjectActor> {
  return (nodes ?? []).flatMap((entry) => {
    const normalized = normalizeActor(entry);
    return normalized === null ? [] : [normalized];
  });
}

function normalizeLabels(
  nodes: ReadonlyArray<WireLabel | null> | null | undefined,
): Array<GithubProjectLabel> {
  return (nodes ?? []).flatMap((entry) => {
    if (entry === null) return [];
    const name = entry.name.trim();
    if (name.length === 0) return [];
    return [
      {
        id: entry.id ?? null,
        name,
        color: entry.color ?? null,
        description: entry.description ?? null,
      },
    ];
  });
}

function normalizeMilestone(wire: WireMilestone | null | undefined): GithubProjectMilestone | null {
  if (wire === null || wire === undefined) return null;
  return {
    id: wire.id,
    number: wire.number,
    title: wire.title,
    state: wire.state === "CLOSED" ? "CLOSED" : "OPEN",
    dueOn: wire.dueOn ?? null,
    url: wire.url,
  };
}

function normalizeRepositoryRef(
  wire: WireRepositoryRef | null | undefined,
): GithubProjectRepositoryRef | null {
  if (wire === null || wire === undefined) return null;
  return {
    id: wire.id,
    nameWithOwner: wire.nameWithOwner,
    url: wire.url,
  };
}

export function normalizeIssueSummary(wire: WireIssueNode): GithubIssueSummary {
  return {
    id: wire.id,
    number: wire.number,
    title: wire.title,
    body: wire.body ?? "",
    url: wire.url,
    state: wire.state === "CLOSED" ? "CLOSED" : "OPEN",
    stateReason: wire.stateReason ?? null,
    repository: normalizeRepositoryRef(wire.repository),
    author: normalizeActor(wire.author),
    assignees: normalizeActors(wire.assignees?.nodes),
    labels: normalizeLabels(wire.labels?.nodes),
    milestone: normalizeMilestone(wire.milestone),
    createdAt: wire.createdAt,
    updatedAt: wire.updatedAt,
    closedAt: wire.closedAt ?? null,
  };
}

function normalizeItemFieldValue(
  wire: WireItemFieldValueNode,
  fallbackIndex: number,
): GithubProjectFieldValue {
  const rawTypename = wire.__typename ?? "UnknownProjectV2ItemFieldValue";
  const rawDataType = wire.field?.dataType ?? "UNKNOWN";
  const fieldId = wire.field?.id ?? `__unsupported_field_${fallbackIndex}`;
  const fieldName = wire.field?.name ?? "";
  const updatedAt = wire.updatedAt ?? null;

  switch (rawTypename) {
    case "ProjectV2ItemFieldSingleSelectValue":
      return {
        kind: "single_select",
        fieldId,
        fieldName,
        optionId: wire.optionId ?? null,
        name: wire.name ?? null,
        color: wire.color ?? null,
        updatedAt,
      };
    case "ProjectV2ItemFieldIterationValue":
      if (
        wire.iterationId !== undefined &&
        wire.title !== undefined &&
        wire.startDate !== undefined &&
        wire.duration !== undefined
      ) {
        return {
          kind: "iteration",
          fieldId,
          fieldName,
          iterationId: wire.iterationId,
          title: wire.title,
          startDate: wire.startDate,
          duration: wire.duration,
          updatedAt,
        };
      }
      return { kind: "unsupported", fieldId, fieldName, rawDataType, rawTypename, updatedAt };
    case "ProjectV2ItemFieldDateValue":
      return {
        kind: "date",
        fieldId,
        fieldName,
        date: wire.date ?? null,
        updatedAt,
      };
    case "ProjectV2ItemFieldNumberValue":
      return {
        kind: "number",
        fieldId,
        fieldName,
        number: wire.number ?? null,
        updatedAt,
      };
    case "ProjectV2ItemFieldTextValue":
      return {
        kind: "text",
        fieldId,
        fieldName,
        text: wire.text ?? null,
        updatedAt,
      };
    case "ProjectV2ItemFieldUserValue":
      if (rawDataType === "ASSIGNEES" || rawDataType === "UNKNOWN") {
        return {
          kind: "assignees",
          fieldId,
          fieldName,
          users: normalizeActors(wire.users?.nodes),
        };
      }
      return { kind: "unsupported", fieldId, fieldName, rawDataType, rawTypename, updatedAt };
    case "ProjectV2ItemFieldLabelValue":
      return {
        kind: "labels",
        fieldId,
        fieldName,
        labels: normalizeLabels(wire.labels?.nodes),
      };
    case "ProjectV2ItemFieldMilestoneValue":
      return {
        kind: "milestone",
        fieldId,
        fieldName,
        milestone: normalizeMilestone(wire.milestone),
      };
    case "ProjectV2ItemFieldRepositoryValue":
      return {
        kind: "repository",
        fieldId,
        fieldName,
        repository: normalizeRepositoryRef(wire.repository),
      };
    default:
      return {
        kind: "unsupported",
        fieldId,
        fieldName,
        rawDataType,
        rawTypename,
        updatedAt,
      };
  }
}

function latestIsoTimestamp(candidates: ReadonlyArray<string | null | undefined>): string {
  let bestIso = "";
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined || candidate.length === 0) continue;
    const ms = Date.parse(candidate);
    if (Number.isFinite(ms)) {
      if (ms > bestMs) {
        bestMs = ms;
        bestIso = candidate;
      }
    } else if (bestIso.length === 0) {
      bestIso = candidate;
    }
  }
  return bestIso;
}

export function normalizeProjectItem(
  wire: WireProjectItemNode,
  fallbackProjectId: string,
): GithubProjectItem {
  const projectId = wire.project?.id ?? fallbackProjectId;
  const contentWire = wire.content;
  const typename = contentWire?.__typename;

  let contentType: GithubProjectItemContentType = "redacted";
  let contentNodeId: string | null = null;
  let content: GithubProjectItemContent = { type: "redacted" };
  let contentUpdatedAt: string | null = null;

  if (
    contentWire != null &&
    (typename === "Issue" || (typename === undefined && wire.type === "ISSUE")) &&
    contentWire.id !== undefined &&
    contentWire.number !== undefined &&
    contentWire.title !== undefined &&
    contentWire.url !== undefined
  ) {
    contentType = "issue";
    contentNodeId = contentWire.id;
    contentUpdatedAt = contentWire.updatedAt ?? wire.updatedAt;
    content = {
      type: "issue",
      nodeId: contentWire.id,
      number: contentWire.number,
      title: contentWire.title,
      body: contentWire.body ?? "",
      url: contentWire.url,
      state: contentWire.state === "CLOSED" ? "CLOSED" : "OPEN",
      stateReason: contentWire.stateReason ?? null,
      repository: normalizeRepositoryRef(contentWire.repository),
      author: normalizeActor(contentWire.author),
      assignees: normalizeActors(contentWire.assignees?.nodes),
      labels: normalizeLabels(contentWire.labels?.nodes),
      milestone: normalizeMilestone(contentWire.milestone),
      createdAt: contentWire.createdAt ?? wire.createdAt,
      updatedAt: contentUpdatedAt,
      closedAt: contentWire.closedAt ?? null,
    };
  } else if (
    contentWire != null &&
    (typename === "PullRequest" || (typename === undefined && wire.type === "PULL_REQUEST")) &&
    contentWire.id !== undefined &&
    contentWire.number !== undefined &&
    contentWire.title !== undefined &&
    contentWire.url !== undefined
  ) {
    contentType = "pull_request";
    contentNodeId = contentWire.id;
    contentUpdatedAt = contentWire.updatedAt ?? wire.updatedAt;
    const prState =
      contentWire.state === "MERGED"
        ? "MERGED"
        : contentWire.state === "CLOSED"
          ? "CLOSED"
          : "OPEN";
    content = {
      type: "pull_request",
      nodeId: contentWire.id,
      number: contentWire.number,
      title: contentWire.title,
      body: contentWire.body ?? "",
      url: contentWire.url,
      state: prState,
      isDraft: contentWire.isDraft ?? false,
      headRefName: contentWire.headRefName ?? "",
      baseRefName: contentWire.baseRefName ?? "",
      repository: normalizeRepositoryRef(contentWire.repository),
      author: normalizeActor(contentWire.author),
      assignees: normalizeActors(contentWire.assignees?.nodes),
      labels: normalizeLabels(contentWire.labels?.nodes),
      milestone: normalizeMilestone(contentWire.milestone),
      createdAt: contentWire.createdAt ?? wire.createdAt,
      updatedAt: contentUpdatedAt,
      closedAt: contentWire.closedAt ?? null,
      mergedAt: contentWire.mergedAt ?? null,
    };
  } else if (
    contentWire != null &&
    (typename === "DraftIssue" || (typename === undefined && wire.type === "DRAFT_ISSUE")) &&
    contentWire.id !== undefined &&
    contentWire.title !== undefined
  ) {
    contentType = "draft_issue";
    contentNodeId = contentWire.id;
    contentUpdatedAt = contentWire.updatedAt ?? wire.updatedAt;
    content = {
      type: "draft_issue",
      nodeId: contentWire.id,
      title: contentWire.title,
      body: contentWire.body ?? "",
      creator: normalizeActor(contentWire.creator),
      assignees: normalizeActors(contentWire.assignees?.nodes),
      createdAt: contentWire.createdAt ?? wire.createdAt,
      updatedAt: contentUpdatedAt,
    };
  }

  const fieldValues: Record<string, GithubProjectFieldValue> = {};
  const fieldTimestamps: Array<string | null> = [];
  const rawFieldNodes = wire.fieldValues?.nodes ?? [];
  for (let index = 0; index < rawFieldNodes.length; index++) {
    const rawValue = rawFieldNodes[index];
    if (rawValue === null || rawValue === undefined) continue;
    // GitHub returns empty placeholder objects `{}` on union members without a selection match
    // only when __typename is absent and no field metadata exists; skip truly empty slots only,
    // while keeping any typed or unknown field value as `unsupported`.
    if (
      rawValue.__typename === undefined &&
      rawValue.field === undefined &&
      rawValue.id === undefined
    ) {
      continue;
    }
    const normalizedValue = normalizeItemFieldValue(rawValue, index);
    fieldValues[normalizedValue.fieldId] = normalizedValue;
    if ("updatedAt" in normalizedValue) {
      fieldTimestamps.push(normalizedValue.updatedAt);
    }
  }

  const isArchived = wire.isArchived ?? false;
  const updatedAt =
    latestIsoTimestamp([wire.updatedAt, contentUpdatedAt, ...fieldTimestamps]) || wire.updatedAt;

  const contentHash = computeProjectItemHash({
    id: wire.id,
    projectId,
    contentType,
    contentNodeId,
    isArchived,
    content,
    fieldValues,
  });

  return {
    id: wire.id,
    projectId,
    contentType,
    contentNodeId,
    isArchived,
    createdAt: wire.createdAt,
    updatedAt,
    content,
    fieldValues,
    contentHash,
  };
}
