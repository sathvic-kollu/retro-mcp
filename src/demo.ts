/**
 * `--demo` mode: render the retro tools against the synthetic closed sprint and
 * print to stdout, then exit. This is what makes `npx retro-mcp --demo` show a
 * full, evidence-grounded retro in a plain terminal with zero setup.
 *
 * `--check` mode: verify each configured live connection end to end.
 */

import { MockProvider } from "./sources/mock.js";
import { createProvider } from "./provider.js";
import { describeConfig, loadConfig } from "./config.js";
import { gatherRetro } from "./gather.js";
import { buildFindings } from "./analytics/findings.js";
import { buildRetroBrief, formatRetroMetrics } from "./analytics/brief.js";
import { buildDiscussionPrompts, formatDiscussionPrompts } from "./analytics/prompts.js";
import { reviewActionItems, formatActionReview } from "./analytics/actionReview.js";

const SAMPLE_ACTIONS = [
  "Speed up PR reviews so nothing sits more than a day",
  "Stop pulling unplanned work into the sprint mid-flight",
  "Finish what we commit to and cut the carryover",
];

function divider(title: string): string {
  const bar = "=".repeat(66);
  return `\n${bar}\n  ${title}\n${bar}`;
}

export async function runDemo(): Promise<void> {
  const provider = new MockProvider(Date.now());
  const ctx = await gatherRetro(provider, {});

  const out: string[] = [];
  out.push("retro-mcp demo. Synthetic closed sprint across Jira + GitHub + Slack, no credentials needed.");
  out.push("This is the output your AI assistant gets back from each tool.");

  const findings = buildFindings({
    metrics: ctx.metrics,
    prs: ctx.prs,
    signals: ctx.signals,
    recurringThemes: ctx.recurringThemes,
  });
  out.push(divider("retro_brief"));
  out.push(
    buildRetroBrief({
      sprint: ctx.sprint,
      metrics: ctx.metrics,
      findings,
      prompts: buildDiscussionPrompts(ctx.metrics),
      recurringThemes: ctx.recurringThemes,
      counts: ctx.counts,
      isDemo: true,
    }),
  );

  out.push(divider("retro_metrics"));
  out.push(formatRetroMetrics(ctx.metrics, true));

  out.push(divider("action_item_review"));
  out.push(formatActionReview(reviewActionItems(SAMPLE_ACTIONS, ctx.metrics), true));

  out.push(divider("discussion_prompts"));
  out.push(formatDiscussionPrompts(buildDiscussionPrompts(ctx.metrics)));

  out.push("\n" + "-".repeat(66));
  out.push("Next steps:");
  out.push("  Run a real retro: set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN (plus GITHUB_TOKEN, SLACK_TOKEN).");
  out.push("  Use it in Claude Desktop, Cursor, Cline, and other MCP clients.");
  out.push("  Docs: https://github.com/sathvic-kollu/retro-mcp");

  console.log(out.join("\n"));
}

export async function runCheck(): Promise<void> {
  const config = loadConfig();
  if (config.demoMode) {
    console.log("No Jira credentials configured, so there is nothing to check.");
    console.log("Set JIRA_BASE_URL, JIRA_EMAIL, and JIRA_API_TOKEN (the sprint spine), then run --check again.");
    console.log("To see sample output on demo data instead, run: retro-mcp --demo");
    return;
  }

  console.log(`Checking ${describeConfig(config)} ...`);
  const provider = createProvider(config);
  const statuses = await provider.checkConnections();
  let anyFail = false;
  for (const s of statuses) {
    const mark = s.ok ? "ok " : "FAIL";
    console.log(`  [${mark}] ${s.source}: ${s.detail}`);
    if (!s.ok) anyFail = true;
  }
  if (anyFail) {
    console.error("\nOne or more sources failed. Fix the token or URL and run --check again.");
    process.exitCode = 1;
  } else {
    console.log("\nAll configured sources connected. retro-mcp is ready to use.");
  }
}

export function printHelp(): void {
  console.log(
    [
      "retro-mcp. Generate a data-grounded sprint retrospective from your",
      "Jira, GitHub, and Slack activity.",
      "",
      "Usage:",
      "  retro-mcp            Start the MCP server on stdio (for an MCP client).",
      "  retro-mcp --demo     Print a sample retro from synthetic data, then exit.",
      "  retro-mcp --check    Verify your configured live connections.",
      "  retro-mcp --help     Show this help.",
      "",
      "Configure Jira (required for live) plus optional enrichment:",
      "  JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN",
      "  GITHUB_TOKEN, GITHUB_REPOS   (owner/name, comma-separated)",
      "  SLACK_TOKEN, SLACK_CHANNELS  (channel ids, comma-separated)",
      "With no Jira credentials set, the server runs on a built-in demo sprint.",
      "Docs: https://github.com/sathvic-kollu/retro-mcp",
    ].join("\n"),
  );
}
