import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gatherRetro } from "../gather.js";
import { formatRetroMetrics } from "../analytics/brief.js";
import { handle, sprintScope, type ToolDeps } from "./util.js";

export function registerRetroMetrics(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    "retro_metrics",
    {
      title: "Retro Metrics",
      description:
        "The hard numbers behind the retro for the closed sprint: completion, mid-sprint scope change, carryover, reopens, average cycle time vs the prior sprint, velocity, PR review latency, reverts and hotfixes, and flagged Slack threads. This is the evidence base the brief draws from.",
      inputSchema: { ...sprintScope },
    },
    async ({ boardId, sprintId }) =>
      handle(async () => {
        const ctx = await gatherRetro(deps.provider, { boardId, sprintId });
        return formatRetroMetrics(ctx.metrics, deps.provider.isDemo);
      }),
  );
}
