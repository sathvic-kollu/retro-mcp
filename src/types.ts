/**
 * Normalized domain types.
 *
 * The Jira data types mirror jira-pm-mcp (a closed sprint, its issues, and their
 * changelog are the spine of a retro). On top of that sit the enrichment types
 * (GitHub pull requests, Slack signals) and the retro output types (Evidence,
 * Finding). Everything downstream of a source speaks these types, so the
 * analytics never know whether the data is live or synthetic.
 */

// --- Jira data (the sprint spine) ----------------------------------------

export type SprintState = "active" | "closed" | "future";
export type StatusCategory = "todo" | "inprogress" | "done" | "unknown";

export interface Board {
  id: number;
  name: string;
  type: string;
  projectKey?: string;
  projectName?: string;
}

export interface Sprint {
  id: number;
  name: string;
  state: SprintState;
  boardId?: number;
  startDate?: string; // ISO 8601
  endDate?: string; // ISO 8601
  completeDate?: string; // ISO 8601, set when closed
  goal?: string;
}

export interface IssueLink {
  key: string;
  summary?: string;
  status: string;
  statusCategory: StatusCategory;
}

export interface Comment {
  author?: string;
  created: string; // ISO 8601
  body: string; // plain text, flattened from ADF
}

export interface ChangelogEvent {
  timestamp: string; // ISO 8601
  author?: string;
  field: string; // "status" | "Story Points" | "Sprint" | ...
  fieldId?: string;
  from?: string | null;
  fromString?: string | null;
  to?: string | null;
  toString?: string | null;
}

export interface Issue {
  id: string;
  key: string;
  summary: string;
  type: string;
  status: string;
  statusCategory: StatusCategory;
  assignee?: string;
  assigneeId?: string;
  reporter?: string;
  storyPoints?: number;
  flagged: boolean;
  labels: string[];
  priority?: string;
  created: string; // ISO 8601
  updated: string; // ISO 8601
  resolutionDate?: string; // ISO 8601
  parentKey?: string;
  subtask: boolean;
  blockedBy: IssueLink[];
  blocks: IssueLink[];
  comments: Comment[];
  changelog?: ChangelogEvent[]; // populated only when requested
}

/** The Jira-fetch surface a sprint client implements (live or mock). */
export interface JiraSource {
  readonly isDemo: boolean;
  storyPointsFieldName(): Promise<string | null>;
  listBoards(): Promise<Board[]>;
  /** Sprints for a board, newest first, optionally filtered by state. */
  listSprints(boardId: number, states?: SprintState[]): Promise<Sprint[]>;
  getSprint(sprintId: number): Promise<Sprint | null>;
  getSprintIssues(
    sprintId: number,
    opts?: { withChangelog?: boolean },
  ): Promise<Issue[]>;
}

// --- Enrichment: GitHub + Slack, scoped to the sprint window -------------

export interface DateWindow {
  since: string; // ISO 8601 (sprint start)
  until: string; // ISO 8601 (sprint complete/end)
}

export interface PullRequest {
  number: number;
  repo: string; // owner/name
  title: string;
  author: string;
  url?: string;
  openedAt: string; // ISO 8601
  mergedAt: string; // ISO 8601
  firstReviewAt?: string; // ISO 8601, when known
  /** Hours from open to first review (or to merge if never reviewed). */
  reviewLatencyHours?: number;
  isRevert: boolean;
  isHotfix: boolean;
  workItem?: string; // ticket key parsed from title/branch
  changedFiles?: number;
  additions?: number;
  deletions?: number;
}

export type SlackSignalKind = "blocked" | "incident" | "help" | "frustration";

export interface SlackSignal {
  channel: string;
  ts: string; // ISO 8601
  text: string;
  url?: string;
  workItem?: string;
  kinds: SlackSignalKind[];
}

export interface GithubSource {
  readonly isDemo: boolean;
  checkConnection(): Promise<ConnectionStatus>;
  /** Pull requests merged within the window, across the configured repos. */
  getMergedPullRequests(window: DateWindow): Promise<PullRequest[]>;
}

export interface SlackSource {
  readonly isDemo: boolean;
  checkConnection(): Promise<ConnectionStatus>;
  /** Messages in the configured channels within the window, with signals. */
  getSignals(window: DateWindow): Promise<SlackSignal[]>;
}

export interface ConnectionStatus {
  source: "jira" | "github" | "slack";
  ok: boolean;
  identity?: string;
  detail: string;
}

// --- Retro output: evidence-grounded findings ----------------------------

export type EvidenceSource = "metric" | "jira" | "github" | "slack";

/** A single piece of grounding behind a finding. No finding ships without one. */
export interface Evidence {
  source: EvidenceSource;
  /** What it points at, e.g. "MBANK-107", "PR #128", "#mbank-eng", "carryover". */
  ref: string;
  detail: string;
}

export type FindingCategory = "well" | "didnt";

export interface Finding {
  category: FindingCategory;
  /** System-framed observation, never naming or ranking an individual. */
  title: string;
  evidence: Evidence[];
  /** True when this theme recurs across recent sprints. */
  recurring?: boolean;
}

// --- The aggregate provider ----------------------------------------------

export interface ResolvedSprint {
  sprint: Sprint;
  prior?: Sprint;
  board?: Board;
}

export interface RetroProvider {
  readonly isDemo: boolean;
  readonly enrichment: Array<"slack" | "github">;

  storyPointsFieldName(): Promise<string | null>;
  /** Resolve the sprint to reflect on (default: most recent closed) and its prior. */
  resolveSprint(opts: {
    boardId?: number;
    sprintId?: number;
  }): Promise<ResolvedSprint>;
  /** Recent closed sprints for a board, newest first, for trend/theme detection. */
  listClosedSprints(boardId: number, limit: number): Promise<Sprint[]>;
  getSprintIssues(
    sprintId: number,
    opts?: { withChangelog?: boolean },
  ): Promise<Issue[]>;
  getMergedPullRequests(window: DateWindow): Promise<PullRequest[]>;
  getSlackSignals(window: DateWindow): Promise<SlackSignal[]>;
  checkConnections(): Promise<ConnectionStatus[]>;
}
