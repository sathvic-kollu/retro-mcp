import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gatherRetro } from "../gather.js";
import { buildFindings } from "../analytics/findings.js";
import { buildRetroBrief } from "../analytics/brief.js";
import { buildDiscussionPrompts } from "../analytics/prompts.js";
import { handle, sprintScope, type ToolDeps } from "./util.js";

export function registerRetroBrief(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    "retro_brief",
    {
      title: "Retro Brief",
      description:
        "Generate a data-grounded sprint retrospective for the most recently closed sprint: What went well, What did not, Action items, and Discussion prompts. Every line is backed by a metric, ticket, PR, or Slack thread, framed around the process not individuals. Recurring themes across recent sprints are flagged.",
      inputSchema: { ...sprintScope },
    },
    async ({ boardId, sprintId }) =>
      handle(async () => {
        const ctx = await gatherRetro(deps.provider, { boardId, sprintId });
        const findings = buildFindings({
          metrics: ctx.metrics,
          prs: ctx.prs,
          signals: ctx.signals,
          recurringThemes: ctx.recurringThemes,
        });
        const prompts = buildDiscussionPrompts(ctx.metrics);
        return buildRetroBrief({
          sprint: ctx.sprint,
          metrics: ctx.metrics,
          findings,
          prompts,
          recurringThemes: ctx.recurringThemes,
          counts: ctx.counts,
          isDemo: deps.provider.isDemo,
        });
      }),
  );
}
