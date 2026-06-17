/**
 * Render the retro tools against the demo data and print them, with a few
 * invariants. The fast inner check that the engine produces a coherent,
 * evidence-grounded retro. No server, no network.
 *
 * Run with: npx tsx test/smoke.ts
 */

import assert from "node:assert/strict";
import { MockProvider } from "../src/sources/mock.js";
import { gatherRetro } from "../src/gather.js";
import { buildFindings } from "../src/analytics/findings.js";
import { buildRetroBrief, formatRetroMetrics } from "../src/analytics/brief.js";
import { buildDiscussionPrompts, formatDiscussionPrompts } from "../src/analytics/prompts.js";
import { reviewActionItems, formatActionReview } from "../src/analytics/actionReview.js";

async function main() {
  const provider = new MockProvider(Date.parse("2026-06-17T12:00:00Z"));
  const ctx = await gatherRetro(provider, {});

  const findings = buildFindings({
    metrics: ctx.metrics,
    prs: ctx.prs,
    signals: ctx.signals,
    recurringThemes: ctx.recurringThemes,
  });
  const brief = buildRetroBrief({
    sprint: ctx.sprint,
    metrics: ctx.metrics,
    findings,
    prompts: buildDiscussionPrompts(ctx.metrics),
    recurringThemes: ctx.recurringThemes,
    counts: ctx.counts,
    isDemo: true,
  });
  const metrics = formatRetroMetrics(ctx.metrics, true);
  const review = formatActionReview(
    reviewActionItems(
      ["Speed up PR reviews so nothing sits more than a day", "Stop pulling unplanned work into the sprint", "Cut the carryover"],
      ctx.metrics,
    ),
    true,
  );
  const prompts = formatDiscussionPrompts(buildDiscussionPrompts(ctx.metrics));

  for (const [title, body] of [
    ["retro_brief", brief],
    ["retro_metrics", metrics],
    ["action_item_review", review],
    ["discussion_prompts", prompts],
  ] as const) {
    console.log(`\n${"=".repeat(60)}\n  ${title}\n${"=".repeat(60)}`);
    console.log(body);
  }

  assert.match(brief, /Sprint Retrospective: MBANK Sprint 23/, "names the closed sprint");
  assert.match(brief, /What went well/, "has the well section");
  assert.match(brief, /Scope grew mid-sprint/, "flags mid-sprint scope creep");
  assert.match(brief, /⟳ recurring/, "tags a recurring theme");
  assert.match(metrics, /Completion/, "metrics table renders");
  assert.match(review, /avg PR review latency/, "action review attaches data");

  console.log("\nsmoke.ts: all assertions passed ✓");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
