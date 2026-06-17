#!/usr/bin/env node
/**
 * retro-mcp entry point.
 *
 * A Model Context Protocol server that generates a data-grounded sprint
 * retrospective from a closed sprint's Jira data, the merged PRs, and the
 * team's Slack threads, over stdio. Runs in demo mode automatically when no
 * Jira credentials are configured.
 *
 * Local and read-only: the server makes no LLM calls and needs no AI API key.
 * The host AI client supplies the model; the only credentials are read-only
 * source tokens, and nothing leaves the machine except calls to those APIs.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { describeConfig, loadConfig } from "./config.js";
import { createProvider } from "./provider.js";
import { registerAllTools } from "./tools/registry.js";
import { printHelp, runCheck, runDemo } from "./demo.js";
import type { ToolDeps } from "./tools/util.js";

export const SERVER_NAME = "retro-mcp";
export const SERVER_VERSION = "0.1.0";

export function buildServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerAllTools(server, deps);
  return server;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  if (args.includes("--demo") || args.includes("demo")) {
    await runDemo();
    return;
  }
  if (args.includes("--check") || args.includes("check")) {
    await runCheck();
    return;
  }

  const config = loadConfig();
  const provider = createProvider(config);
  const server = buildServer({ provider, config });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error(`${SERVER_NAME} v${SERVER_VERSION} running in ${describeConfig(config)}`);

  if (process.stdin.isTTY) {
    console.error(
      "\nThis is an MCP server. It is now waiting for a client on stdin.\n" +
        "To see a sample retro instead, run:  npx retro-mcp --demo\n" +
        "To use it, add it to an MCP client (Claude Desktop, Cursor, Cline):\n" +
        "  https://github.com/sathvic-kollu/retro-mcp\n" +
        "Press Ctrl+C to exit.",
    );
  }
}

main().catch((err) => {
  console.error("Fatal error starting retro-mcp:", err);
  process.exit(1);
});
