import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { gatherRetro } from "../gather.js";
import { buildDiscussionPrompts, formatDiscussionPrompts } from "../analytics/prompts.js";
import { handle, sprintScope, type ToolDeps } from "./util.js";

export function registerDiscussionPrompts(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    "discussion_prompts",
    {
      title: "Discussion Prompts",
      description:
        "Open questions for the retro board, each grounded in a real anomaly from the closed sprint (a reopened ticket, mid-sprint scope, a slow review, a revert, a blocker). Questions to start the conversation, not verdicts that end it.",
      inputSchema: { ...sprintScope },
    },
    async ({ boardId, sprintId }) =>
      handle(async () => {
        const ctx = await gatherRetro(deps.provider, { boardId, sprintId });
        return formatDiscussionPrompts(buildDiscussionPrompts(ctx.metrics));
      }),
  );
}
