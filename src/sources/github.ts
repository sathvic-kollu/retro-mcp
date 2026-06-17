/**
 * Live GitHub client. Implements GithubSource against the GitHub REST API
 * (https://api.github.com) with a fine-grained or classic token. Read-only:
 * no header or call here grants write access.
 *
 * PRs are discovered via the search API (one query per configured repo, or a
 * single author-scoped query when no repos are pinned), then review latency is
 * backfilled for the first few PRs from the pulls/reviews endpoint. Each repo
 * search and each reviews fetch is wrapped so a partial failure degrades to
 * whatever was gathered. Only checkConnection reports failures upward.
 */

import type {
  ConnectionStatus,
  DateWindow,
  GithubSource,
  PullRequest,
} from "../types.js";
import type { GithubCreds } from "../config.js";

const API_BASE = "https://api.github.com";
const REQUEST_TIMEOUT_MS = 30_000;
const SEARCH_PER_PAGE = 50;
const REVIEWS_PER_PAGE = 20;
const MAX_REVIEW_LOOKUPS = 30;

const WORK_ITEM_RE = /\b([A-Z][A-Z0-9]{1,9})-\d{1,6}\b/;
const REVERT_RE = /\brevert\b/i;
const HOTFIX_RE = /\bhot[- ]?fix\b/i;

/** Minimal shape of a GitHub search-issues result item we consume. */
interface SearchItem {
  number: number;
  title: string;
  html_url?: string;
  created_at: string;
  closed_at?: string | null;
  updated_at: string;
  repository_url?: string;
  user?: { login?: string } | null;
}

interface ReviewItem {
  submitted_at?: string | null;
}

export class GithubClient implements GithubSource {
  readonly isDemo = false;

  constructor(private readonly creds: GithubCreds) {}

  // --- HTTP plumbing -------------------------------------------------------

  private async request<T>(path: string): Promise<T> {
    const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.creds.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "retro-mcp",
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(
          `GitHub API ${res.status} ${res.statusText} for ${path}` +
            (body ? `: ${body.slice(0, 300)}` : ""),
        );
      }
      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`GitHub API request timed out after 30s: ${path}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** GET /search/issues for one query string, returning the items array. */
  private async search(q: string): Promise<SearchItem[]> {
    const params = new URLSearchParams({ q, per_page: String(SEARCH_PER_PAGE) });
    const page = await this.request<{ items?: SearchItem[] }>(
      `/search/issues?${params.toString()}`,
    );
    return page.items ?? [];
  }

  // --- GithubSource surface ------------------------------------------------

  async checkConnection(): Promise<ConnectionStatus> {
    try {
      const me = await this.request<{ login: string }>("/user");
      return {
        source: "github",
        ok: true,
        identity: me.login,
        detail: `authenticated as ${me.login}`,
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      return { source: "github", ok: false, detail };
    }
  }

  async getMergedPullRequests(window: DateWindow): Promise<PullRequest[]> {
    const sinceDate = window.since.slice(0, 10);
    const untilDate = window.until.slice(0, 10);
    const range = `merged:${sinceDate}..${untilDate}`;

    const prs: PullRequest[] = [];

    if (this.creds.repos && this.creds.repos.length) {
      for (const repo of this.creds.repos) {
        try {
          const items = await this.search(
            `repo:${repo} type:pr is:merged ${range}`,
          );
          for (const item of items) prs.push(toPullRequest(item, repo));
        } catch {
          // Skip this repo, keep whatever the others yielded.
        }
      }
    } else {
      try {
        const me = await this.request<{ login: string }>("/user");
        const items = await this.search(
          `type:pr is:merged author:${me.login} ${range}`,
        );
        for (const item of items) prs.push(toPullRequest(item, undefined));
      } catch {
        // No identity or search failed: return an empty set rather than throw.
      }
    }

    await this.backfillReviewLatency(prs);

    prs.sort((a, b) => Date.parse(a.mergedAt) - Date.parse(b.mergedAt));
    return prs;
  }

  /** Backfill firstReviewAt + reviewLatencyHours for at most the first PRs. */
  private async backfillReviewLatency(prs: PullRequest[]): Promise<void> {
    const limit = Math.min(prs.length, MAX_REVIEW_LOOKUPS);
    for (let i = 0; i < limit; i++) {
      const pr = prs[i];
      let firstReviewAt: string | undefined;
      try {
        const params = new URLSearchParams({
          per_page: String(REVIEWS_PER_PAGE),
        });
        const reviews = await this.request<ReviewItem[]>(
          `/repos/${pr.repo}/pulls/${pr.number}/reviews?${params.toString()}`,
        );
        for (const r of reviews) {
          const ts = r.submitted_at;
          if (!ts) continue;
          if (!firstReviewAt || Date.parse(ts) < Date.parse(firstReviewAt)) {
            firstReviewAt = ts;
          }
        }
      } catch {
        // Reviews unavailable (e.g. private repo scope): skip latency for this PR.
        continue;
      }

      pr.firstReviewAt = firstReviewAt;
      const end = Date.parse(firstReviewAt ?? pr.mergedAt);
      const start = Date.parse(pr.openedAt);
      const hours = Math.max(0, (end - start) / 3_600_000);
      pr.reviewLatencyHours = Math.round(hours * 10) / 10;
    }
  }
}

/** Build a normalized PullRequest from a search item and the queried repo. */
function toPullRequest(
  item: SearchItem,
  queriedRepo: string | undefined,
): PullRequest {
  const title = item.title;
  const repo = queriedRepo ?? parseRepo(item.repository_url) ?? "unknown/unknown";
  const workItemMatch = WORK_ITEM_RE.exec(title);

  return {
    number: item.number,
    repo,
    title,
    author: item.user?.login ?? "unknown",
    url: item.html_url,
    openedAt: item.created_at,
    mergedAt: item.closed_at ?? item.updated_at,
    isRevert: REVERT_RE.test(title),
    isHotfix: HOTFIX_RE.test(title),
    workItem: workItemMatch ? workItemMatch[0].toUpperCase() : undefined,
  };
}

/** Parse "owner/name" from a repository_url like ".../repos/OWNER/NAME". */
function parseRepo(repositoryUrl: string | undefined): string | undefined {
  if (!repositoryUrl) return undefined;
  const m = /\/repos\/([^/]+\/[^/]+)\/?$/.exec(repositoryUrl);
  return m ? m[1] : undefined;
}
