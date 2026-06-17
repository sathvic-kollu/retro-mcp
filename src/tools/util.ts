/**
 * Shared helpers for tool handlers: dependency injection, result shaping,
 * friendly error handling, and the sprint-selection input schema.
 */

import { z } from "zod";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { Config } from "../config.js";
import type { RetroProvider } from "../types.js";

export interface ToolDeps {
  provider: RetroProvider;
  config: Config;
}

export function text(s: string): CallToolResult {
  return { content: [{ type: "text", text: s }] };
}

export async function handle(
  fn: () => Promise<string>,
): Promise<CallToolResult> {
  try {
    return text(await fn());
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `⚠️ ${message}` }],
      isError: true,
    };
  }
}

/** Input shared by the sprint-scoped tools. Defaults to the most recent closed sprint. */
export const sprintScope = {
  boardId: z
    .number()
    .int()
    .optional()
    .describe("Board id. Optional when the account has a single board, or set JIRA_BOARD_ID."),
  sprintId: z
    .number()
    .int()
    .optional()
    .describe("Sprint id to reflect on. Optional: defaults to the most recently closed sprint."),
};
