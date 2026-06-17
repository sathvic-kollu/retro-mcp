import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gatherRetro } from "../gather.js";
import { reviewActionItems, formatActionReview } from "../analytics/actionReview.js";
import { handle, sprintScope, type ToolDeps } from "./util.js";

// Used in demo mode (or when none are supplied) so the tool is demoable: these
// mirror the prior retro in the synthetic dataset.
const SAMPLE_ACTIONS = [
  "Speed up PR reviews so nothing sits more than a day",
  "Stop pulling unplanned work into the sprint mid-flight",
  "Finish what we commit to and cut the carryover",
];

export function registerActionItemReview(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    "action_item_review",
    {
      title: "Action Item Review",
      description:
        "Close the loop on last retro's action items. Give the previous retro's action items and it attaches THIS sprint's relevant data to each, so the team can see what actually moved. Reviewing prior actions is the single proven lever on retro follow-through. It shows evidence only and lets you judge what counts as done.",
      inputSchema: {
        ...sprintScope,
        previousActions: z
          .array(z.string())
          .optional()
          .describe("Last retro's action items, one per entry. Omit in demo mode to use sample items."),
      },
    },
    async ({ boardId, sprintId, previousActions }) =>
      handle(async () => {
        const ctx = await gatherRetro(deps.provider, { boardId, sprintId });
        let actions = previousActions?.filter((a) => a.trim().length > 0) ?? [];
        if (actions.length === 0) {
          if (deps.provider.isDemo) {
            actions = SAMPLE_ACTIONS;
          } else {
            return "Pass last retro's action items as `previousActions` (one per entry) and I will attach this sprint's data to each.";
          }
        }
        return formatActionReview(reviewActionItems(actions, ctx.metrics), deps.provider.isDemo);
      }),
  );
}
