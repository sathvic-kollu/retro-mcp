/**
 * Retro metrics: the evidence base. Every number here is computed from the
 * closed sprint's issues and changelog (plus merged PRs and Slack signals), so
 * every finding downstream can point at a real figure rather than a vibe.
 *
 * Historical status categories are inferred from status NAMES (the changelog
 * gives names, not category keys), using the conventional done/in-progress
 * vocabulary. This is a documented approximation, robust for standard Jira
 * workflows.
 */

import type {
  Issue,
  PullRequest,
  SlackSignal,
  Sprint,
} from "../types.js";

const DONE_NAME = /\b(done|closed|resolved|complete|completed|shipped|deployed|merged)\b/i;
const INPROGRESS_NAME = /\b(in progress|in dev|in development|doing|started|in review|review|qa|testing)\b/i;

export interface ReopenedIssue {
  key: string;
  title: string;
  count: number;
}
export interface SlowPR {
  number: number;
  repo: string;
  title: string;
  hours: number;
}
export interface RetroMetrics {
  sprintName: string;
  unitLabel: "points" | "issues";
  committedUnits: number;
  completedUnits: number;
  completionFraction: number;
  committedIssues: number;
  completedIssues: number;
  scopeAddedUnits: number;
  scopeAddedIssues: number;
  carryoverUnits: number;
  carryoverIssues: number;
  reopened: ReopenedIssue[];
  avgCycleTimeDays?: number;
  priorAvgCycleTimeDays?: number;
  velocity: { committed: number; completed: number };
  priorVelocity?: { committed: number; completed: number };
  prCount: number;
  avgReviewLatencyHours?: number;
  slowestPR?: SlowPR;
  reverts: Array<{ number: number; repo: string; title: string }>;
  hotfixes: number;
  slack: {
    blocked: number;
    incident: number;
    frustration: number;
    help: number;
    total: number;
  };
}

function isDone(issue: Issue): boolean {
  return issue.statusCategory === "done";
}

/** Whether the issue was pulled into the sprint after it started. */
function addedAfterStart(issue: Issue, sprint: Sprint): boolean {
  if (!sprint.startDate || !issue.changelog) return false;
  const start = Date.parse(sprint.startDate);
  const adds = issue.changelog
    .filter(
      (e) =>
        e.field === "Sprint" &&
        (e.toString ?? "").toLowerCase().includes(sprint.name.toLowerCase()),
    )
    .map((e) => Date.parse(e.timestamp))
    .filter((t) => !Number.isNaN(t));
  if (adds.length === 0) return false;
  return Math.min(...adds) > start + 60_000;
}

/** Count Done -> not-Done transitions (reopens) from the changelog. */
function reopenCount(issue: Issue): number {
  const cl = issue.changelog;
  if (!cl) return 0;
  let count = 0;
  for (const e of cl) {
    if (e.field !== "status") continue;
    const from = e.fromString ?? "";
    const to = e.toString ?? "";
    if (DONE_NAME.test(from) && !DONE_NAME.test(to)) count += 1;
  }
  return count;
}

/** Cycle time in days: first in-progress transition to resolution. */
function cycleTimeDays(issue: Issue): number | undefined {
  if (!isDone(issue)) return undefined;
  const cl = issue.changelog ?? [];
  const startEvent = cl.find(
    (e) => e.field === "status" && INPROGRESS_NAME.test(e.toString ?? ""),
  );
  const start = startEvent
    ? Date.parse(startEvent.timestamp)
    : Date.parse(issue.created);
  const end = issue.resolutionDate
    ? Date.parse(issue.resolutionDate)
    : Date.parse(issue.updated);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return undefined;
  return Math.round(((end - start) / 86_400_000) * 10) / 10;
}

function avg(nums: number[]): number | undefined {
  if (nums.length === 0) return undefined;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 10) / 10;
}

export interface MetricsInput {
  sprint: Sprint;
  issues: Issue[];
  priorSprint?: Sprint;
  priorIssues?: Issue[];
  prs: PullRequest[];
  signals: SlackSignal[];
}

export function computeRetroMetrics(input: MetricsInput): RetroMetrics {
  const { sprint, issues, priorIssues, prs, signals } = input;

  const usePoints = issues.some((i) => typeof i.storyPoints === "number");
  const unitOf = (i: Issue): number =>
    usePoints ? (i.storyPoints ?? 0) : 1;

  const added = issues.filter((i) => addedAfterStart(i, sprint));
  const committedIssuesList = issues.filter((i) => !added.includes(i));
  const completedList = issues.filter(isDone);
  const carryoverList = issues.filter((i) => !isDone(i));

  const sum = (list: Issue[]): number => list.reduce((a, i) => a + unitOf(i), 0);

  const committedUnits = sum(committedIssuesList);
  const completedUnits = sum(completedList);

  const reopened: ReopenedIssue[] = issues
    .map((i) => ({ key: i.key, title: i.summary, count: reopenCount(i) }))
    .filter((r) => r.count > 0)
    .sort((a, b) => b.count - a.count);

  const cycleTimes = completedList
    .map(cycleTimeDays)
    .filter((n): n is number => n !== undefined);
  const priorCompleted = (priorIssues ?? []).filter(isDone);
  const priorCycle = priorCompleted
    .map(cycleTimeDays)
    .filter((n): n is number => n !== undefined);

  // GitHub
  const reviewLatencies = prs
    .map((p) => p.reviewLatencyHours)
    .filter((n): n is number => typeof n === "number");
  const slowest = prs
    .filter((p) => typeof p.reviewLatencyHours === "number")
    .sort((a, b) => (b.reviewLatencyHours ?? 0) - (a.reviewLatencyHours ?? 0))[0];

  // Slack
  const tally = (k: SlackSignal["kinds"][number]): number =>
    signals.filter((s) => s.kinds.includes(k)).length;

  return {
    sprintName: sprint.name,
    unitLabel: usePoints ? "points" : "issues",
    committedUnits,
    completedUnits,
    completionFraction: committedUnits > 0 ? completedUnits / committedUnits : 0,
    committedIssues: committedIssuesList.length,
    completedIssues: completedList.length,
    scopeAddedUnits: sum(added),
    scopeAddedIssues: added.length,
    carryoverUnits: sum(carryoverList),
    carryoverIssues: carryoverList.length,
    reopened,
    avgCycleTimeDays: avg(cycleTimes),
    priorAvgCycleTimeDays: avg(priorCycle),
    velocity: { committed: committedUnits, completed: completedUnits },
    priorVelocity: priorIssues
      ? {
          committed: sum(priorIssues.filter((i) => !addedAfterStart(i, input.priorSprint ?? sprint))),
          completed: sum(priorCompleted),
        }
      : undefined,
    prCount: prs.length,
    avgReviewLatencyHours: avg(reviewLatencies),
    slowestPR: slowest
      ? {
          number: slowest.number,
          repo: slowest.repo,
          title: slowest.title,
          hours: slowest.reviewLatencyHours ?? 0,
        }
      : undefined,
    reverts: prs
      .filter((p) => p.isRevert)
      .map((p) => ({ number: p.number, repo: p.repo, title: p.title })),
    hotfixes: prs.filter((p) => p.isHotfix).length,
    slack: {
      blocked: tally("blocked"),
      incident: tally("incident"),
      frustration: tally("frustration"),
      help: tally("help"),
      total: signals.length,
    },
  };
}
