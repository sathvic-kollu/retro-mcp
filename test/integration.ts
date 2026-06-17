/**
 * End-to-end check: spawn the built server over real MCP stdio, list tools, and
 * call each one in demo mode. Proves the protocol wiring (the seam --demo does
 * NOT exercise), not just the analytics in isolation (that is retro.test.ts).
 *
 * Run with: npm run build && npx tsx test/integration.ts
 */

import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function cleanEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === "string") out[k] = v;
  }
  out.RETRO_DEMO_MODE = "true";
  return out;
}

async function main() {
  const transport = new StdioClientTransport({
    command: "node",
    args: ["dist/index.js"],
    env: cleanEnv(),
  });
  const client = new Client({ name: "retro-mcp-integration", version: "0.0.0" });
  await client.connect(transport);

  const { tools } = await client.listTools();
  console.log(`Connected. ${tools.length} tools registered:\n`);
  for (const t of tools) console.log(`  - ${t.name}`);
  console.log("");

  assert.equal(tools.length, 6, "expected 6 tools");
  const names = tools.map((t) => t.name).sort();
  assert.deepEqual(
    names,
    ["action_item_review", "discussion_prompts", "list_sources", "retro_brief", "retro_metrics", "sprint_compare"],
    "tool surface matches",
  );

  let failures = 0;
  for (const t of tools) {
    try {
      const res: any = await client.callTool({ name: t.name, arguments: {} });
      const body = (res.content?.[0]?.text ?? "").trim();
      const status = res.isError ? "ERROR" : "ok";
      console.log(`[${status}] ${t.name} -> ${body.length} chars`);
      if (res.isError) {
        failures++;
        console.log(`        ${body.split("\n")[0]}`);
      }
      if (t.name === "retro_brief") {
        assert.match(body, /What went well/, "retro_brief returns a real retro");
        assert.match(body, /MBANK-203/, "retro_brief cites evidence");
        assert.match(body, /Action items/, "retro_brief has action items");
      }
    } catch (err) {
      failures++;
      console.log(`[THREW] ${t.name}: ${err instanceof Error ? err.message : err}`);
    }
  }

  await client.close();
  console.log(`\n${tools.length - failures}/${tools.length} tools returned cleanly.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
