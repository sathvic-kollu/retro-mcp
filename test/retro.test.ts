/**
 * Unit checks for the retro engine against the synthetic closed sprint: the
 * metrics computed from the changelog, recurring-theme detection across
 * sprints, and the evidence-grounded findings. Deterministic via a fixed clock.
 *
 * Run with: npx tsx test/retro.test.ts
 */

import assert from "node:assert/strict";
import { MockProvider } from "../src/sources/mock.js";
import { gatherRetro } from "../src/gather.js";
import { buildFindings } from "../src/analytics/findings.js";
import { buildRetroBrief } from "../src/analytics/brief.js";
import { buildDiscussionPrompts } from "../src/analytics/prompts.js";

async function main() {
  const provider = new MockProvider(Date.parse("2026-06-17T12:00:00Z"));
  const ctx = await gatherRetro(provider, {});
  const m = ctx.metrics;

  // --- metrics from the changelog ---
  assert.equal(m.committedUnits, 34, "committed units");
  assert.equal(m.completedUnits, 23, "completed units (incl. added)");
  assert.ok(m.completionFraction < 0.75, "the sprint fell short of commitment");
  assert.equal(m.scopeAddedIssues, 2, "two issues pulled in mid-sprint");
  assert.equal(m.carryoverIssues, 3, "three issues carried over");
  assert.ok(
    m.reopened.some((r) => r.key === "MBANK-203" && r.count === 1),
    "MBANK-203 detected as reopened once",
  );
  assert.equal(m.reverts.length, 1, "one revert PR");
  assert.ok(m.slowestPR && m.slowestPR.number === 503 && m.slowestPR.hours === 52, "slowest review is PR #503 at 52h");
  assert.ok(m.slack.blocked >= 2, "two blocked threads");
  assert.equal(m.slack.incident, 1, "one incident thread");
  assert.ok(
    m.avgCycleTimeDays !== undefined &&
      m.priorAvgCycleTimeDays !== undefined &&
      m.avgCycleTimeDays < m.priorAvgCycleTimeDays,
    "cycle time improved vs prior sprint",
  );

  // --- recurring themes across recent sprints ---
  assert.ok(ctx.recurringThemes.has("carryover"), "carryover recurs across sprints");
  assert.ok(ctx.recurringThemes.has("scope"), "scope creep recurs across sprints");

  // --- findings: grounded, blameless, balanced ---
  const findings = buildFindings({
    metrics: m,
    prs: ctx.prs,
    signals: ctx.signals,
    recurringThemes: ctx.recurringThemes,
  });
  const well = findings.filter((f) => f.category === "well");
  const didnt = findings.filter((f) => f.category === "didnt");
  assert.ok(well.length >= 1, "at least one went-well finding");
  assert.ok(didnt.length >= 4, "several did-not-go-well findings");
  assert.ok(didnt.some((f) => f.recurring), "at least one finding flagged recurring");
  assert.ok(findings.every((f) => f.evidence.length >= 1), "every finding has evidence");

  // --- assembled brief ---
  const brief = buildRetroBrief({
    sprint: ctx.sprint,
    metrics: m,
    findings,
    prompts: buildDiscussionPrompts(m),
    recurringThemes: ctx.recurringThemes,
    counts: ctx.counts,
    isDemo: true,
  });
  assert.match(brief, /## What went well/);
  assert.match(brief, /## What did not go well/);
  assert.match(brief, /## Action items/);
  assert.match(brief, /MBANK-203/, "reopened ticket cited as evidence");
  assert.match(brief, /⟳ recurring/, "recurring theme tagged in the brief");

  console.log("retro.test.ts: all assertions passed ✓");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
