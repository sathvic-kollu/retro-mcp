/**
 * Close the loop on last retro's action items.
 *
 * Teams implement a small fraction of their retro actions, and the one proven
 * lever is reviewing the previous items at the start of every retro. So this
 * takes last retro's action items and attaches the CURRENT sprint's relevant
 * data to each, so the team can see what actually moved. It deliberately does
 * not declare "done" or "not done": it surfaces the evidence and lets the team
 * (or the AI client) judge, which keeps it honest and blameless.
 */

import type { RetroMetrics } from "./metrics.js";
import { heading, num, pct, plural } from "../format.js";

export interface ActionReviewItem {
  action: string;
  /** Current-sprint data points relevant to this action. */
  relatedData: string[];
}

interface Probe {
  test: RegExp;
  data: (m: RetroMetrics) => string[];
}

const unitOf = (m: RetroMetrics) => (m.unitLabel === "points" ? "pts" : "issues");

const PROBES: Probe[] = [
  {
    test: /review|\bpr\b|pull request|merge/i,
    data: (m) => {
      const out: string[] = [];
      if (m.avgReviewLatencyHours !== undefined) {
        out.push(`avg PR review latency this sprint: ${num(m.avgReviewLatencyHours)}h`);
      }
      if (m.slowestPR) out.push(`slowest review: PR #${m.slowestPR.number} at ${num(m.slowestPR.hours)}h`);
      return out;
    },
  },
  {
    test: /scope|mid-?sprint|pull(ed)? in|commit(ment)?|over-?commit/i,
    data: (m) => [
      `scope added mid-sprint: +${num(m.scopeAddedUnits)} ${unitOf(m)} (${plural(m.scopeAddedIssues, "issue")})`,
      `completion: ${pct(m.completionFraction)}`,
    ],
  },
  {
    test: /carry|unfinished|wip|finish|spillover|spill-over/i,
    data: (m) => [`carryover this sprint: ${plural(m.carryoverIssues, "issue")} (${num(m.carryoverUnits)} ${unitOf(m)})`],
  },
  {
    test: /reopen|qa|test|definition of done|\bdod\b|quality bar/i,
    data: (m) => [
      m.reopened.length
        ? `reopened this sprint: ${m.reopened.map((r) => r.key).join(", ")}`
        : "no reopened issues this sprint",
    ],
  },
  {
    test: /block|depend|wait|unblock/i,
    data: (m) => [`blocker mentions in chat: ${m.slack.blocked}`],
  },
  {
    test: /revert|hotfix|incident|outage|stability|reliab/i,
    data: (m) => [
      `reverts this sprint: ${m.reverts.length}, hotfixes: ${m.hotfixes}, incident threads: ${m.slack.incident}`,
    ],
  },
  {
    test: /cycle|velocity|estimat|throughput|\bslow\b|capacity/i,
    data: (m) => {
      const out: string[] = [];
      if (m.avgCycleTimeDays !== undefined) {
        const trend =
          m.priorAvgCycleTimeDays !== undefined
            ? ` (was ${num(m.priorAvgCycleTimeDays)}d)`
            : "";
        out.push(`avg cycle time: ${num(m.avgCycleTimeDays)}d${trend}`);
      }
      out.push(`velocity: ${m.velocity.completed}/${m.velocity.committed} ${unitOf(m)}`);
      return out;
    },
  },
];

export function reviewActionItems(
  actions: string[],
  m: RetroMetrics,
): ActionReviewItem[] {
  return actions.map((action) => {
    const relatedData: string[] = [];
    for (const probe of PROBES) {
      if (probe.test.test(action)) relatedData.push(...probe.data(m));
    }
    if (relatedData.length === 0) {
      relatedData.push("No matching metric tracked. Review this one manually.");
    }
    return { action, relatedData };
  });
}

export function formatActionReview(items: ActionReviewItem[], isDemo: boolean): string {
  const out = [heading(1, "Last retro's action items, against this sprint's data")];
  out.push(`_${isDemo ? "Demo data. " : ""}Evidence only. You decide what counts as done._`);
  out.push("");
  for (const item of items) {
    out.push(`- **${item.action}**`);
    for (const d of item.relatedData) out.push(`    - ${d}`);
  }
  return out.join("\n");
}
