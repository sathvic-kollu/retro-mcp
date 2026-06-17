import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gatherRetro } from "../gather.js";
import { computeRetroMetrics, type RetroMetrics } from "../analytics/metrics.js";
import { heading, num, pct, table } from "../format.js";
import { handle, sprintScope, type ToolDeps } from "./util.js";

const THEME_LABEL: Record<string, string> = {
  completion: "Missing the commitment",
  scope: "Mid-sprint scope creep",
  carryover: "Carryover into the next sprint",
  reopens: "Work reopened after Done",
  "review-latency": "Slow PR reviews",
  reverts: "Reverts or hotfixes",
  blocked: "Blockers in chat",
};

function unit(m: RetroMetrics): string {
  return m.unitLabel === "points" ? "pts" : "issues";
}

function formatSprintCompare(
  cur: RetroMetrics,
  prior: RetroMetrics,
  recurring: Set<string>,
  isDemo: boolean,
): string {
  const rows: string[][] = [
    ["Completion", pct(cur.completionFraction), pct(prior.completionFraction)],
    ["Scope added", `+${num(cur.scopeAddedUnits)} ${unit(cur)}`, `+${num(prior.scopeAddedUnits)} ${unit(prior)}`],
    ["Carryover", `${cur.carryoverIssues}`, `${prior.carryoverIssues}`],
    ["Reopened", `${cur.reopened.length}`, `${prior.reopened.length}`],
    [
      "Avg cycle time",
      cur.avgCycleTimeDays !== undefined ? `${num(cur.avgCycleTimeDays)}d` : "n/a",
      prior.avgCycleTimeDays !== undefined ? `${num(prior.avgCycleTimeDays)}d` : "n/a",
    ],
    ["Completed", `${cur.velocity.completed} ${unit(cur)}`, `${prior.velocity.completed} ${unit(prior)}`],
  ];

  const out = [
    heading(1, `Sprint comparison: ${cur.sprintName} vs ${prior.sprintName}`),
    `_${isDemo ? "Demo data. " : ""}Current vs prior._`,
    "",
    table(["Metric", cur.sprintName, prior.sprintName], rows),
    "",
    heading(2, "Recurring across recent sprints"),
  ];
  if (recurring.size === 0) {
    out.push("_No theme recurred. Problems this sprint look situational, not systemic._");
  } else {
    for (const t of recurring) out.push(`- ${THEME_LABEL[t] ?? t}`);
  }
  return out.join("\n");
}

export function registerSprintCompare(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    "sprint_compare",
    {
      title: "Sprint Compare",
      description:
        "Compare the closed sprint against the one before it (completion, scope, carryover, reopens, cycle time, velocity), and list the problem themes that recur across recent sprints. Use it to tell a one-off from a pattern.",
      inputSchema: { ...sprintScope },
    },
    async ({ boardId, sprintId }) =>
      handle(async () => {
        const ctx = await gatherRetro(deps.provider, { boardId, sprintId });
        if (!ctx.prior) {
          return "No prior closed sprint to compare against yet.";
        }
        const priorIssues = await deps.provider.getSprintIssues(ctx.prior.id, {
          withChangelog: true,
        });
        const priorMetrics = computeRetroMetrics({
          sprint: ctx.prior,
          issues: priorIssues,
          prs: [],
          signals: [],
        });
        return formatSprintCompare(ctx.metrics, priorMetrics, ctx.recurringThemes, deps.provider.isDemo);
      }),
  );
}
