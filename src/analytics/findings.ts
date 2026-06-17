/**
 * Turn metrics and raw data into evidence-grounded findings.
 *
 * Two hard rules from the research:
 *   1. No finding ships without at least one Evidence (a metric, ticket, PR, or
 *      thread). No platitudes.
 *   2. Findings are framed around the system and process, never naming or
 *      ranking an individual. Blameless by construction.
 */

import type { Evidence, Finding, PullRequest, SlackSignal } from "../types.js";
import type { RetroMetrics } from "./metrics.js";
import { pct, num, plural } from "../format.js";

function ev(
  source: Evidence["source"],
  ref: string,
  detail: string,
): Evidence {
  return { source, ref, detail };
}

export interface FindingsInput {
  metrics: RetroMetrics;
  prs: PullRequest[];
  signals: SlackSignal[];
  /** Lowercased theme keys that recur across recent sprints. */
  recurringThemes: Set<string>;
}

export function buildFindings(input: FindingsInput): Finding[] {
  const { metrics: m, signals, recurringThemes } = input;
  const findings: Finding[] = [];
  const unit = m.unitLabel === "points" ? "pts" : "issues";

  const recurring = (theme: string): boolean => recurringThemes.has(theme);

  // --- What went well --------------------------------------------------
  if (m.completionFraction >= 0.9) {
    findings.push({
      category: "well",
      title: "Delivered nearly all of the committed work",
      evidence: [
        ev(
          "metric",
          "completion",
          `${m.completedUnits} of ${m.committedUnits} ${unit} done (${pct(m.completionFraction)})`,
        ),
      ],
    });
  }

  if (
    m.avgCycleTimeDays !== undefined &&
    m.priorAvgCycleTimeDays !== undefined &&
    m.avgCycleTimeDays < m.priorAvgCycleTimeDays * 0.9
  ) {
    findings.push({
      category: "well",
      title: "Work moved through faster than last sprint",
      evidence: [
        ev(
          "metric",
          "cycle-time",
          `avg cycle time ${num(m.avgCycleTimeDays)}d, down from ${num(m.priorAvgCycleTimeDays)}d`,
        ),
      ],
    });
  }

  if (m.prCount > 0 && m.reverts.length === 0 && m.hotfixes === 0 && m.completionFraction >= 0.75) {
    findings.push({
      category: "well",
      title: "Releases were clean, no reverts or hotfixes",
      evidence: [
        ev("github", "PRs", `${plural(m.prCount, "PR")} merged, 0 reverts, 0 hotfixes`),
      ],
    });
  }

  if (m.slack.total > 0 && m.slack.blocked === 0 && m.slack.incident === 0) {
    findings.push({
      category: "well",
      title: "No blockers or incidents surfaced in the team channels",
      evidence: [ev("slack", "channels", `${m.slack.total} threads scanned, none flagged blocked or incident`)],
    });
  }

  // --- What did not go well -------------------------------------------
  if (m.completionFraction < 0.75) {
    findings.push({
      category: "didnt",
      title: "The sprint fell short of its commitment",
      recurring: recurring("completion"),
      evidence: [
        ev(
          "metric",
          "completion",
          `only ${m.completedUnits} of ${m.committedUnits} ${unit} done (${pct(m.completionFraction)})`,
        ),
      ],
    });
  }

  if (m.scopeAddedUnits > 0 && (m.scopeAddedIssues >= 2 || m.scopeAddedUnits >= m.committedUnits * 0.1)) {
    findings.push({
      category: "didnt",
      title: "Scope grew mid-sprint",
      recurring: recurring("scope"),
      evidence: [
        ev(
          "metric",
          "scope",
          `+${num(m.scopeAddedUnits)} ${unit} across ${plural(m.scopeAddedIssues, "issue")} pulled in after the sprint started`,
        ),
      ],
    });
  }

  if (m.carryoverIssues >= 2) {
    findings.push({
      category: "didnt",
      title: "Work carried over into the next sprint",
      recurring: recurring("carryover"),
      evidence: [
        ev(
          "metric",
          "carryover",
          `${plural(m.carryoverIssues, "issue")} (${num(m.carryoverUnits)} ${unit}) not finished`,
        ),
      ],
    });
  }

  if (m.reopened.length >= 1) {
    findings.push({
      category: "didnt",
      title: "Some work was called done before it was",
      recurring: recurring("reopens"),
      evidence: m.reopened
        .slice(0, 3)
        .map((r) => ev("jira", r.key, `reopened ${plural(r.count, "time")}: ${r.title}`)),
    });
  }

  if (
    m.avgCycleTimeDays !== undefined &&
    m.priorAvgCycleTimeDays !== undefined &&
    m.avgCycleTimeDays > m.priorAvgCycleTimeDays * 1.1
  ) {
    findings.push({
      category: "didnt",
      title: "Work took longer to finish than last sprint",
      recurring: recurring("cycle-time"),
      evidence: [
        ev(
          "metric",
          "cycle-time",
          `avg cycle time ${num(m.avgCycleTimeDays)}d, up from ${num(m.priorAvgCycleTimeDays)}d`,
        ),
      ],
    });
  }

  if (
    (m.avgReviewLatencyHours !== undefined && m.avgReviewLatencyHours >= 24) ||
    (m.slowestPR && m.slowestPR.hours >= 48)
  ) {
    const evs: Evidence[] = [];
    if (m.avgReviewLatencyHours !== undefined) {
      evs.push(ev("github", "review-latency", `PRs waited ${num(m.avgReviewLatencyHours)}h on average for a first review`));
    }
    if (m.slowestPR) {
      evs.push(ev("github", `PR #${m.slowestPR.number}`, `sat ${num(m.slowestPR.hours)}h: ${m.slowestPR.title}`));
    }
    findings.push({
      category: "didnt",
      title: "Code review was a bottleneck",
      recurring: recurring("review-latency"),
      evidence: evs,
    });
  }

  if (m.reverts.length >= 1 || m.hotfixes >= 1) {
    const evs: Evidence[] = m.reverts
      .slice(0, 3)
      .map((r) => ev("github", `PR #${r.number}`, `revert: ${r.title}`));
    if (m.hotfixes > 0) {
      evs.push(ev("github", "hotfixes", `${plural(m.hotfixes, "hotfix", "hotfixes")} merged`));
    }
    findings.push({
      category: "didnt",
      title: "Changes had to be reverted or hotfixed",
      recurring: recurring("reverts"),
      evidence: evs,
    });
  }

  if (m.slack.blocked >= 2 || m.slack.incident >= 1) {
    const evs: Evidence[] = [];
    if (m.slack.blocked >= 1) {
      evs.push(ev("slack", "blocked", `${plural(m.slack.blocked, "thread")} mentioned being blocked or waiting`));
    }
    if (m.slack.incident >= 1) {
      evs.push(ev("slack", "incident", `${plural(m.slack.incident, "thread")} mentioned an incident or outage`));
    }
    const sample = signals.find((s) => s.kinds.includes("blocked") || s.kinds.includes("incident"));
    if (sample) {
      evs.push(ev("slack", sample.channel, `e.g. "${sample.text.slice(0, 90)}"`));
    }
    findings.push({
      category: "didnt",
      title: "The team hit repeated blockers and interruptions",
      recurring: recurring("blocked"),
      evidence: evs,
    });
  }

  return findings;
}
