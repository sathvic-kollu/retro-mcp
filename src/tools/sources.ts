import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { handle, type ToolDeps } from "./util.js";

export function registerListSources(server: McpServer, deps: ToolDeps): void {
  server.registerTool(
    "list_sources",
    {
      title: "List Sources",
      description:
        "Show which data sources are configured (Jira, plus optional GitHub and Slack enrichment), or that the server is running on a synthetic demo sprint. Does not hit the network; run the server with --check to verify live connections.",
      inputSchema: {},
    },
    async () =>
      handle(async () => {
        const p = deps.provider;
        if (p.isDemo) {
          return [
            "Running in **demo mode** (synthetic closed sprint, no credentials configured).",
            "",
            "To run a real retro, set Jira (the sprint spine) and optionally GitHub and Slack:",
            "- Jira: JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN  (required for live)",
            "- GitHub: GITHUB_TOKEN, GITHUB_REPOS (owner/name, comma-separated)",
            "- Slack: SLACK_TOKEN, SLACK_CHANNELS (channel ids, comma-separated)",
            "",
            "Then run `retro-mcp --check` to verify each connection.",
          ].join("\n");
        }
        const lines = ["**Configured sources:**", "", "- Jira (sprint data)"];
        if (p.enrichment.includes("github")) lines.push("- GitHub (merged PRs)");
        if (p.enrichment.includes("slack")) lines.push("- Slack (sprint threads)");
        lines.push("", "Run `retro-mcp --check` to verify each connection live.");
        return lines.join("\n");
      }),
  );
}
