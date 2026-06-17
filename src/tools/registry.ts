import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolDeps } from "./util.js";
import { registerRetroBrief } from "./brief.js";
import { registerRetroMetrics } from "./metrics.js";
import { registerDiscussionPrompts } from "./prompts.js";
import { registerActionItemReview } from "./actionReview.js";
import { registerSprintCompare } from "./compare.js";
import { registerListSources } from "./sources.js";

/** Wire every tool onto the server. One place to see the full tool surface. */
export function registerAllTools(server: McpServer, deps: ToolDeps): void {
  registerRetroBrief(server, deps);
  registerRetroMetrics(server, deps);
  registerDiscussionPrompts(server, deps);
  registerActionItemReview(server, deps);
  registerSprintCompare(server, deps);
  registerListSources(server, deps);
}
