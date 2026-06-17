/**
 * Live Jira Cloud client. Implements JiraDataProvider against the REST
 * Platform API v3 and the Agile API v1.0 with basic auth (email + API token).
 *
 * Scope note: built and tested against Jira Cloud. Server / Data Center use
 * different base paths and auth; the client is structured so that support could
 * be added later without touching the analytics layer.
 */

import type {
  Board,
  Issue,
  JiraSource,
  Sprint,
  SprintState,
} from "../types.js";
import type { JiraCreds } from "../config.js";
import {
  normalizeBoard,
  normalizeChangelog,
  normalizeIssue,
  normalizeSprint,
  type FieldMap,
} from "../jira/normalize.js";

const ISSUE_FIELDS_BASE = [
  "summary",
  "issuetype",
  "status",
  "assignee",
  "reporter",
  "priority",
  "labels",
  "created",
  "updated",
  "resolutiondate",
  "parent",
  "issuelinks",
  "comment",
];

const REQUEST_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 100;

export class JiraClient implements JiraSource {
  readonly isDemo = false;
  private readonly authHeader: string;
  private fieldMap?: FieldMap;
  private storyPointsName?: string | null;

  constructor(
    private readonly creds: JiraCreds,
    private readonly storyPointsFieldOverride?: string,
  ) {
    const token = Buffer.from(`${creds.email}:${creds.apiToken}`).toString(
      "base64",
    );
    this.authHeader = `Basic ${token}`;
  }

  // --- HTTP plumbing -------------------------------------------------------

  private async request<T>(path: string): Promise<T> {
    const url = path.startsWith("http")
      ? path
      : `${this.creds.baseUrl}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: this.authHeader,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(
          `Jira API ${res.status} ${res.statusText} for ${path}` +
            (body ? `: ${body.slice(0, 300)}` : ""),
        );
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Jira API request timed out after 30s: ${path}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Paginate an Agile endpoint that returns { values, isLast, startAt }. */
  private async paginateValues<T>(
    pathFor: (startAt: number) => string,
  ): Promise<T[]> {
    const out: T[] = [];
    let startAt = 0;
    for (;;) {
      const page = await this.request<{
        values: T[];
        isLast?: boolean;
        startAt: number;
        maxResults: number;
        total?: number;
      }>(pathFor(startAt));
      out.push(...(page.values ?? []));
      const fetched = startAt + (page.values?.length ?? 0);
      const done =
        page.isLast === true ||
        (page.values?.length ?? 0) === 0 ||
        (page.total !== undefined && fetched >= page.total);
      if (done) break;
      startAt = fetched;
    }
    return out;
  }

  // --- Field detection -----------------------------------------------------

  private async resolveFields(): Promise<FieldMap> {
    if (this.fieldMap) return this.fieldMap;

    const fields = await this.request<
      Array<{ id: string; name: string }>
    >("/rest/api/3/field");

    const byName = (re: RegExp) =>
      fields.find((f) => re.test(f.name))?.id;

    // Prefer the team-managed "Story point estimate", then classic "Story Points".
    const storyPoints =
      this.storyPointsFieldOverride ||
      fields.find((f) => /^story point estimate$/i.test(f.name))?.id ||
      fields.find((f) => /^story points$/i.test(f.name))?.id ||
      byName(/story point/i);

    const flagged = fields.find((f) => /^flagged$/i.test(f.name))?.id;

    this.storyPointsName = storyPoints
      ? fields.find((f) => f.id === storyPoints)?.name ?? "Story Points"
      : null;
    this.fieldMap = { storyPoints, flagged };
    return this.fieldMap;
  }

  async storyPointsFieldName(): Promise<string | null> {
    await this.resolveFields();
    return this.storyPointsName ?? null;
  }

  // --- Data provider surface ----------------------------------------------

  async listBoards(): Promise<Board[]> {
    const raw = await this.paginateValues<any>(
      (startAt) =>
        `/rest/agile/1.0/board?startAt=${startAt}&maxResults=${PAGE_SIZE}`,
    );
    return raw.map(normalizeBoard);
  }

  async listSprints(
    boardId: number,
    states?: SprintState[],
  ): Promise<Sprint[]> {
    const stateParam = states?.length ? `&state=${states.join(",")}` : "";
    const raw = await this.paginateValues<any>(
      (startAt) =>
        `/rest/agile/1.0/board/${boardId}/sprint?startAt=${startAt}&maxResults=${PAGE_SIZE}${stateParam}`,
    );
    return raw.map(normalizeSprint).reverse(); // newest first
  }

  async getSprint(sprintId: number): Promise<Sprint | null> {
    try {
      const raw = await this.request<any>(`/rest/agile/1.0/sprint/${sprintId}`);
      return normalizeSprint(raw);
    } catch {
      return null;
    }
  }

  async getSprintIssues(
    sprintId: number,
    opts?: { withChangelog?: boolean },
  ): Promise<Issue[]> {
    const fieldMap = await this.resolveFields();
    const fieldList = [...ISSUE_FIELDS_BASE];
    if (fieldMap.storyPoints) fieldList.push(fieldMap.storyPoints);
    if (fieldMap.flagged) fieldList.push(fieldMap.flagged);

    const expand = opts?.withChangelog ? "&expand=changelog" : "";
    const fieldsParam = fieldList.join(",");

    const issues: any[] = [];
    let startAt = 0;
    for (;;) {
      const page = await this.request<{
        issues: any[];
        startAt: number;
        maxResults: number;
        total: number;
      }>(
        `/rest/agile/1.0/sprint/${sprintId}/issue?startAt=${startAt}` +
          `&maxResults=${PAGE_SIZE}&fields=${fieldsParam}${expand}`,
      );
      issues.push(...page.issues);
      const fetched = startAt + page.issues.length;
      if (page.issues.length === 0 || fetched >= page.total) break;
      startAt = fetched;
    }

    const normalized = issues.map((raw) => normalizeIssue(raw, fieldMap));

    if (opts?.withChangelog) {
      // The embedded changelog is capped (~100 entries). Backfill any issue
      // whose history was truncated from the dedicated changelog endpoint.
      await Promise.all(
        issues.map(async (raw, i) => {
          const cl = raw.changelog;
          if (cl && cl.total > (cl.histories?.length ?? 0)) {
            normalized[i].changelog = await this.fetchFullChangelog(raw.key);
          }
        }),
      );
    }

    return normalized;
  }

  private async fetchFullChangelog(issueKey: string) {
    const histories: any[] = [];
    let startAt = 0;
    for (;;) {
      const page = await this.request<{
        values: any[];
        startAt: number;
        maxResults: number;
        total: number;
        isLast?: boolean;
      }>(
        `/rest/api/3/issue/${issueKey}/changelog?startAt=${startAt}&maxResults=${PAGE_SIZE}`,
      );
      histories.push(...page.values);
      const fetched = startAt + page.values.length;
      if (page.isLast || page.values.length === 0 || fetched >= page.total) {
        break;
      }
      startAt = fetched;
    }
    return normalizeChangelog({ histories });
  }
}
