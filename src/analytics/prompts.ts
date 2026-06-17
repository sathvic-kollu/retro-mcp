/**
 * Discussion prompts: open questions a facilitator can put on the board,
 * grounded in this sprint's anomalies. The point is to start the conversation,
 * not end it, so these are questions, never verdicts, and they target the
 * system rather than any person.
 */

import type { RetroMetrics } from "./metrics.js";
import { heading, num, pct, plural } from "../format.js";

export function buildDiscussionPrompts(m: RetroMetrics): string[] {
  const unit = m.unitLabel === "points" ? "pts" : "issues";
  const prompts: string[] = [];

  if (m.reopened.length >= 1) {
    const r = m.reopened[0];
    prompts.push(
      `${r.key} was reopened ${plural(r.count, "time")}. What made it hard to call done the first time, and how would we catch that earlier?`,
    );
  }
  if (m.scopeAddedUnits > 0 && m.scopeAddedIssues >= 1) {
    prompts.push(
      `+${num(m.scopeAddedUnits)} ${unit} came in after the sprint started. What drove the mid-sprint adds, and were they genuinely more urgent than what they displaced?`,
    );
  }
  if (m.carryoverIssues >= 2) {
    prompts.push(
      `${plural(m.carryoverIssues, "item")} carried over. Were they underestimated, blocked, or simply too much to take on?`,
    );
  }
  if (m.avgReviewLatencyHours !== undefined && m.avgReviewLatencyHours >= 24) {
    prompts.push(
      `PRs waited about ${num(m.avgReviewLatencyHours)}h for a first review. What gets in the way of reviewing sooner, and what would change that?`,
    );
  }
  if (m.reverts.length >= 1) {
    prompts.push(
      `PR #${m.reverts[0].number} had to be reverted. What would have surfaced the problem before it merged?`,
    );
  }
  if (m.slack.blocked >= 2) {
    prompts.push(
      `The team flagged being blocked ${plural(m.slack.blocked, "time")} in chat. Which dependency hurt the most, and who owns unblocking it next time?`,
    );
  }
  if (m.completionFraction < 0.75) {
    prompts.push(
      `We finished ${pct(m.completionFraction)} of the commitment. Was the plan too big, or did something specific derail it?`,
    );
  }

  if (prompts.length === 0) {
    prompts.push(
      "A quiet sprint by the data. What went well that we should deliberately keep doing, and what nearly went wrong that the metrics did not catch?",
    );
  }
  return prompts;
}

export function formatDiscussionPrompts(prompts: string[]): string {
  const out = [heading(1, "Retro discussion prompts"), ""];
  for (const p of prompts) out.push(`- ${p}`);
  return out.join("\n");
}
