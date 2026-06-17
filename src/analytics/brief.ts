/**
 * Assemble the retro outputs: the headline brief (went well / didn't / action
 * items / discussion prompts), the action-item generator, and the metrics
 * table. Every line traces back to a metric, ticket, PR, or thread.
 */

import type { Evidence, Finding, Sprint } from "../types.js";
import type { RetroMetrics } from "./metrics.js";
import { themesFromMetrics } from "./themes.js";
import { fmtDate, heading, num, pct, plural, table } from "../format.js";

const ACTION_FOR: Record<string, string> = {
  completion:
    "Right-size the next sprint to recent completed velocity, and protect that commitment from mid-sprint adds.",
  scope:
    "Adopt a scope-change rule: anything pulled in mid-sprint bumps something out, decided at standup, not silently.",
  carryover:
    "Pull less or split large items so they finish inside the sprint. Aim for zero rollover on the top two priorities.",
  reopens:
    "Tighten the definition of done: an explicit QA or acceptance check before anything moves to Done.",
  "review-latency":
    "Set a review SLA (a first review within four working hours) and a daily reviewer rotation so PRs do not sit.",
  reverts:
    "Add a pre-merge guard on risky changes: a second approval or a smoke test before merge.",
  blocked:
    "Name the top recurring dependency as a tracked sprint risk with a single owner accountable for unblocking it.",
};

export function buildActionItems(
  m: RetroMetrics,
  recurring: Set<string>,
): string[] {
  const themes = themesFromMetrics(m);
  const items = themes
    .filter((t) => ACTION_FOR[t])
    .map((t) => (recurring.has(t) ? `(recurring) ${ACTION_FOR[t]}` : ACTION_FOR[t]));
  if (items.length === 0) {
    items.push(
      "Keep doing what worked this sprint. Pick one small experiment to push it further, for example trimming cycle time by another day.",
    );
  }
  return items;
}

function fmtEvidence(e: Evidence): string {
  return e.source === "metric" ? e.detail : `${e.ref} · ${e.detail}`;
}

function fmtFinding(f: Finding): string {
  const evid = f.evidence.map(fmtEvidence).join("; ");
  const tag = f.recurring ? "  ⟳ recurring across recent sprints" : "";
  return `- **${f.title}.** ${evid}.${tag}`;
}

export function buildRetroBrief(args: {
  sprint: Sprint;
  metrics: RetroMetrics;
  findings: Finding[];
  prompts: string[];
  recurringThemes: Set<string>;
  counts: { issues: number; prs: number; signals: number };
  isDemo: boolean;
}): string {
  const { sprint, metrics, findings, prompts, recurringThemes, counts, isDemo } = args;
  const range =
    sprint.startDate && (sprint.completeDate || sprint.endDate)
      ? `${fmtDate(sprint.startDate)} to ${fmtDate(sprint.completeDate ?? sprint.endDate)}`
      : "closed sprint";

  const well = findings.filter((f) => f.category === "well");
  const didnt = findings.filter((f) => f.category === "didnt");
  const actions = buildActionItems(metrics, recurringThemes);

  const out: string[] = [];
  out.push(heading(1, `Sprint Retrospective: ${sprint.name}`));
  out.push(`_${range}${isDemo ? ". Demo data, no credentials configured." : ""}_`);
  out.push(
    `_Grounded in ${plural(counts.issues, "issue")}, ${plural(counts.prs, "merged PR")}, and ${plural(counts.signals, "flagged thread")}. System-level and blameless: this is about the process, not people._`,
  );
  out.push("");

  out.push(heading(2, "What went well"));
  out.push(well.length ? well.map(fmtFinding).join("\n") : "_Nothing the data flagged as a clear win. Worth asking the team what the metrics missed._");
  out.push("");

  out.push(heading(2, "What did not go well"));
  out.push(didnt.length ? didnt.map(fmtFinding).join("\n") : "_The data did not surface a clear problem. A good sprint, or a quiet one._");
  out.push("");

  out.push(heading(2, "Action items"));
  out.push(actions.map((a) => `- [ ] ${a}`).join("\n"));
  out.push("");

  out.push(heading(2, "Discussion prompts"));
  out.push(prompts.map((p) => `- ${p}`).join("\n"));

  return out.join("\n");
}

export function formatRetroMetrics(m: RetroMetrics, isDemo: boolean): string {
  const unit = m.unitLabel === "points" ? "pts" : "issues";
  const cycle =
    m.avgCycleTimeDays !== undefined
      ? `${num(m.avgCycleTimeDays)}d` +
        (m.priorAvgCycleTimeDays !== undefined ? ` (was ${num(m.priorAvgCycleTimeDays)}d)` : "")
      : "n/a";
  const velocity =
    `${m.velocity.completed}/${m.velocity.committed} ${unit}` +
    (m.priorVelocity ? ` (prior ${m.priorVelocity.completed}/${m.priorVelocity.committed})` : "");
  const review = m.avgReviewLatencyHours !== undefined ? `${num(m.avgReviewLatencyHours)}h avg` : "n/a";

  const rows: string[][] = [
    ["Completion", `${m.completedUnits}/${m.committedUnits} ${unit} (${pct(m.completionFraction)})`],
    ["Scope added mid-sprint", `+${num(m.scopeAddedUnits)} ${unit} (${plural(m.scopeAddedIssues, "issue")})`],
    ["Carryover", `${plural(m.carryoverIssues, "issue")} (${num(m.carryoverUnits)} ${unit})`],
    ["Reopened", `${plural(m.reopened.length, "issue")}`],
    ["Avg cycle time", cycle],
    ["Velocity (done/committed)", velocity],
    ["PRs merged", `${m.prCount}`],
    ["PR review latency", review],
    ["Reverts / hotfixes", `${m.reverts.length} / ${m.hotfixes}`],
    ["Flagged Slack threads", `blocked ${m.slack.blocked}, incident ${m.slack.incident}, frustration ${m.slack.frustration}`],
  ];

  return [
    heading(1, `Sprint metrics: ${m.sprintName}`),
    `_${isDemo ? "Demo data. " : ""}The evidence base behind the retro._`,
    "",
    table(["Metric", "Value"], rows),
  ].join("\n");
}
