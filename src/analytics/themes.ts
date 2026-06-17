/**
 * Recurring-theme detection across recent sprints.
 *
 * The loudest pain in retros is that the same problems recur every sprint and
 * nobody connects the dots. So we derive each recent sprint's set of "problem
 * themes" from its Jira metrics, then flag any theme that shows up in two or
 * more of them. A recurring theme is not a fresh complaint, it is a pattern.
 */

import type { RetroMetrics } from "./metrics.js";

/** The Jira-derivable problem themes present in one sprint's metrics. */
export function themesFromMetrics(m: RetroMetrics): string[] {
  const themes: string[] = [];
  if (m.completionFraction < 0.75) themes.push("completion");
  if (
    m.scopeAddedUnits > 0 &&
    (m.scopeAddedIssues >= 2 || m.scopeAddedUnits >= m.committedUnits * 0.1)
  ) {
    themes.push("scope");
  }
  if (m.carryoverIssues >= 2) themes.push("carryover");
  if (m.reopened.length >= 1) themes.push("reopens");
  if (m.avgReviewLatencyHours !== undefined && m.avgReviewLatencyHours >= 24) {
    themes.push("review-latency");
  }
  if (m.reverts.length >= 1 || m.hotfixes >= 1) themes.push("reverts");
  if (m.slack.blocked >= 2 || m.slack.incident >= 1) themes.push("blocked");
  return themes;
}

/** Themes that appear in >= 2 of the supplied per-sprint theme lists. */
export function detectRecurringThemes(perSprintThemes: string[][]): Set<string> {
  const counts = new Map<string, number>();
  for (const list of perSprintThemes) {
    for (const theme of new Set(list)) {
      counts.set(theme, (counts.get(theme) ?? 0) + 1);
    }
  }
  const recurring = new Set<string>();
  for (const [theme, count] of counts) {
    if (count >= 2) recurring.add(theme);
  }
  return recurring;
}
