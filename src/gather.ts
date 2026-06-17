/**
 * Gather everything a retro needs in one place: resolve the sprint, pull its
 * issues (with changelog) plus the merged PRs and Slack signals in its window,
 * compute the metrics, and detect themes that recur across recent sprints.
 * Every tool builds on this so the data is fetched once and stays consistent.
 */

import type {
  Board,
  DateWindow,
  Issue,
  PullRequest,
  RetroProvider,
  SlackSignal,
  Sprint,
} from "./types.js";
import { computeRetroMetrics, type RetroMetrics } from "./analytics/metrics.js";
import { detectRecurringThemes, themesFromMetrics } from "./analytics/themes.js";

export interface RetroContext {
  sprint: Sprint;
  prior?: Sprint;
  board?: Board;
  issues: Issue[];
  prs: PullRequest[];
  signals: SlackSignal[];
  metrics: RetroMetrics;
  recurringThemes: Set<string>;
  counts: { issues: number; prs: number; signals: number };
}

function sprintWindow(sprint: Sprint): DateWindow {
  return {
    since: sprint.startDate ?? sprint.completeDate ?? new Date(0).toISOString(),
    until: sprint.completeDate ?? sprint.endDate ?? new Date().toISOString(),
  };
}

const THEME_DEPTH = 4;

export async function gatherRetro(
  provider: RetroProvider,
  opts: { boardId?: number; sprintId?: number },
): Promise<RetroContext> {
  const { sprint, prior, board } = await provider.resolveSprint(opts);
  const issues = await provider.getSprintIssues(sprint.id, { withChangelog: true });
  const window = sprintWindow(sprint);

  const [prs, signals, priorIssues] = await Promise.all([
    provider.getMergedPullRequests(window),
    provider.getSlackSignals(window),
    prior ? provider.getSprintIssues(prior.id, { withChangelog: true }) : Promise.resolve(undefined),
  ]);

  const metrics = computeRetroMetrics({
    sprint,
    issues,
    priorSprint: prior,
    priorIssues,
    prs,
    signals,
  });

  // Recurring themes across recent closed sprints (Jira-only, since PR/Slack
  // history is not sprint-scoped). The current sprint reuses its own issues.
  let recurringThemes: Set<string>;
  if (board) {
    const closed = await provider.listClosedSprints(board.id, THEME_DEPTH);
    const perSprint: string[][] = [];
    for (const s of closed) {
      const si =
        s.id === sprint.id
          ? issues
          : await provider.getSprintIssues(s.id, { withChangelog: true });
      const m = computeRetroMetrics({ sprint: s, issues: si, prs: [], signals: [] });
      perSprint.push(themesFromMetrics(m));
    }
    recurringThemes = detectRecurringThemes(perSprint);
  } else {
    recurringThemes = new Set();
  }

  return {
    sprint,
    prior,
    board,
    issues,
    prs,
    signals,
    metrics,
    recurringThemes,
    counts: { issues: issues.length, prs: prs.length, signals: signals.length },
  };
}
