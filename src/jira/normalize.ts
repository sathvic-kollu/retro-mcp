/**
 * The parse layer: raw Jira REST responses -> normalized domain types.
 *
 * Kept deliberately thin and tolerant. The riskiest part of any Jira
 * integration is the shape of real responses (custom field ids, ADF bodies,
 * date formats), so this is the only file that touches raw shapes. Everything
 * else works on the normalized types in ./types.
 */

import type {
  Board,
  ChangelogEvent,
  Comment,
  Issue,
  IssueLink,
  Sprint,
  SprintState,
  StatusCategory,
} from "../types.js";

/** Custom-field ids resolved per-site (they differ on every Jira instance). */
export interface FieldMap {
  storyPoints?: string;
  flagged?: string;
}

export function mapStatusCategory(key: unknown): StatusCategory {
  switch (String(key ?? "").toLowerCase()) {
    case "new":
    case "to do":
    case "todo":
      return "todo";
    case "indeterminate":
    case "in progress":
      return "inprogress";
    case "done":
    case "complete":
      return "done";
    default:
      return "unknown";
  }
}

export function mapSprintState(state: unknown): SprintState {
  const s = String(state ?? "").toLowerCase();
  if (s === "active") return "active";
  if (s === "closed") return "closed";
  return "future";
}

/**
 * Flatten Atlassian Document Format (the nested JSON used for descriptions and
 * comments in API v3) into plain text. Without this, keyword scanning of
 * comments finds nothing because the text lives in deeply nested nodes.
 */
export function flattenAdf(node: unknown): string {
  if (node == null) return "";
  if (typeof node === "string") return node;
  if (typeof node !== "object") return "";

  const n = node as Record<string, any>;
  if (n.type === "text" && typeof n.text === "string") return n.text;
  if (n.type === "hardBreak") return "\n";
  if (n.type === "mention" && n.attrs?.text) return String(n.attrs.text);
  if (n.type === "emoji" && n.attrs?.shortName) return String(n.attrs.shortName);

  let out = "";
  if (Array.isArray(n.content)) {
    for (const child of n.content) out += flattenAdf(child);
  }
  const blockTypes = [
    "paragraph",
    "heading",
    "blockquote",
    "listItem",
    "codeBlock",
    "tableRow",
  ];
  if (typeof n.type === "string" && blockTypes.includes(n.type)) out += "\n";
  return out;
}

function toNumber(value: unknown): number | undefined {
  if (value == null) return undefined;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export function normalizeBoard(raw: any): Board {
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type ?? "scrum",
    projectKey: raw.location?.projectKey,
    projectName: raw.location?.projectName ?? raw.location?.name,
  };
}

export function normalizeSprint(raw: any): Sprint {
  return {
    id: raw.id,
    name: raw.name,
    state: mapSprintState(raw.state),
    boardId: raw.originBoardId,
    startDate: raw.startDate,
    endDate: raw.endDate,
    completeDate: raw.completeDate,
    goal: raw.goal || undefined,
  };
}

function normalizeLinks(issuelinks: any[] | undefined): {
  blockedBy: IssueLink[];
  blocks: IssueLink[];
} {
  const blockedBy: IssueLink[] = [];
  const blocks: IssueLink[] = [];
  for (const link of issuelinks ?? []) {
    const type = link.type ?? {};
    const inwardName = String(type.inward ?? "").toLowerCase();
    const outwardName = String(type.outward ?? "").toLowerCase();

    if (link.inwardIssue && inwardName.includes("block")) {
      blockedBy.push(toLink(link.inwardIssue));
    }
    if (link.outwardIssue && outwardName.includes("block")) {
      blocks.push(toLink(link.outwardIssue));
    }
  }
  return { blockedBy, blocks };
}

function toLink(issue: any): IssueLink {
  return {
    key: issue.key,
    summary: issue.fields?.summary,
    status: issue.fields?.status?.name ?? "Unknown",
    statusCategory: mapStatusCategory(issue.fields?.status?.statusCategory?.key),
  };
}

function normalizeComments(comment: any): Comment[] {
  const list = comment?.comments ?? [];
  return list.map((c: any) => ({
    author: c.author?.displayName,
    created: c.created,
    body: flattenAdf(c.body).replace(/\n{2,}/g, "\n").trim(),
  }));
}

/** The Jira "Flagged" field stores an array like [{ value: "Impediment" }]. */
function isFlagged(value: unknown): boolean {
  if (!value) return false;
  if (Array.isArray(value)) {
    return value.some(
      (v) => v && typeof v === "object" && "value" in v && Boolean(v.value),
    );
  }
  return Boolean(value);
}

export function normalizeChangelog(changelog: any): ChangelogEvent[] {
  const events: ChangelogEvent[] = [];
  for (const history of changelog?.histories ?? []) {
    for (const item of history.items ?? []) {
      events.push({
        timestamp: history.created,
        author: history.author?.displayName,
        field: item.field,
        fieldId: item.fieldId,
        from: item.from,
        fromString: item.fromString,
        to: item.to,
        toString: item.toString,
      });
    }
  }
  // Oldest first makes replay logic straightforward.
  events.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  return events;
}

export function normalizeIssue(raw: any, fields: FieldMap): Issue {
  const f = raw.fields ?? {};
  const { blockedBy, blocks } = normalizeLinks(f.issuelinks);

  const storyPoints = fields.storyPoints
    ? toNumber(f[fields.storyPoints])
    : undefined;
  const flagged = fields.flagged ? isFlagged(f[fields.flagged]) : false;

  return {
    id: raw.id,
    key: raw.key,
    summary: f.summary ?? "(no summary)",
    type: f.issuetype?.name ?? "Task",
    status: f.status?.name ?? "Unknown",
    statusCategory: mapStatusCategory(f.status?.statusCategory?.key),
    assignee: f.assignee?.displayName,
    assigneeId: f.assignee?.accountId,
    reporter: f.reporter?.displayName,
    storyPoints,
    flagged,
    labels: f.labels ?? [],
    priority: f.priority?.name,
    created: f.created,
    updated: f.updated,
    resolutionDate: f.resolutiondate ?? undefined,
    parentKey: f.parent?.key,
    subtask: Boolean(f.issuetype?.subtask),
    blockedBy,
    blocks,
    comments: normalizeComments(f.comment),
    changelog: raw.changelog ? normalizeChangelog(raw.changelog) : undefined,
  };
}
