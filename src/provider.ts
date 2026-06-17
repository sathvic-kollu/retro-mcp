/**
 * Builds the retro provider from config. The live provider composes the Jira
 * sprint client (the spine) with optional GitHub and Slack clients (enrichment
 * scoped to the sprint window). Tools take a RetroProvider, so they are
 * identical across live and demo modes.
 *
 * Enrichment failures degrade: if GitHub or Slack errors, the retro is still
 * produced from Jira. Jira itself is required for a live retro.
 */

import type { Config } from "./config.js";
import type {
  Board,
  ConnectionStatus,
  DateWindow,
  GithubSource,
  Issue,
  PullRequest,
  ResolvedSprint,
  RetroProvider,
  SlackSignal,
  SlackSource,
  Sprint,
} from "./types.js";
import { MockProvider } from "./sources/mock.js";
import { JiraClient } from "./sources/jira.js";
import { GithubClient } from "./sources/github.js";
import { SlackClient } from "./sources/slack.js";

export function createProvider(config: Config): RetroProvider {
  if (config.demoMode || !config.jira) {
    return new MockProvider();
  }
  const jira = new JiraClient(config.jira, config.storyPointsField);
  const github = config.github ? new GithubClient(config.github) : undefined;
  const slack = config.slack ? new SlackClient(config.slack) : undefined;
  return new LiveProvider(jira, github, slack, config);
}

class LiveProvider implements RetroProvider {
  readonly isDemo = false;
  readonly enrichment: Array<"slack" | "github">;

  constructor(
    private readonly jira: JiraClient,
    private readonly github: GithubSource | undefined,
    private readonly slack: SlackSource | undefined,
    private readonly config: Config,
  ) {
    this.enrichment = [];
    if (github) this.enrichment.push("github");
    if (slack) this.enrichment.push("slack");
  }

  storyPointsFieldName(): Promise<string | null> {
    return this.jira.storyPointsFieldName();
  }

  private async resolveBoard(): Promise<Board> {
    const boards = await this.jira.listBoards();
    if (boards.length === 0) throw new Error("No boards found for this Jira account.");
    if (this.config.boardId != null) {
      const b = boards.find((x) => x.id === this.config.boardId);
      if (!b) throw new Error(`No board found with id ${this.config.boardId}.`);
      return b;
    }
    if (boards.length === 1) return boards[0];
    throw new Error(
      `This account has ${boards.length} boards. Set JIRA_BOARD_ID to pick one.`,
    );
  }

  async resolveSprint(opts: {
    boardId?: number;
    sprintId?: number;
  }): Promise<ResolvedSprint> {
    const board = await this.resolveBoard();
    const closed = await this.jira.listSprints(board.id, ["closed"]); // newest first

    if (opts.sprintId != null) {
      const found =
        closed.find((s) => s.id === opts.sprintId) ??
        (await this.jira.getSprint(opts.sprintId));
      if (!found) throw new Error(`No sprint found with id ${opts.sprintId}.`);
      const idx = closed.findIndex((s) => s.id === found.id);
      return { sprint: found, prior: idx >= 0 ? closed[idx + 1] : closed[0], board };
    }

    if (closed.length === 0) {
      throw new Error(`Board "${board.name}" has no closed sprints to reflect on yet.`);
    }
    return { sprint: closed[0], prior: closed[1], board };
  }

  async listClosedSprints(boardId: number, limit: number): Promise<Sprint[]> {
    const closed = await this.jira.listSprints(boardId, ["closed"]);
    return closed.slice(0, limit);
  }

  getSprintIssues(
    sprintId: number,
    opts?: { withChangelog?: boolean },
  ): Promise<Issue[]> {
    return this.jira.getSprintIssues(sprintId, opts);
  }

  async getMergedPullRequests(window: DateWindow): Promise<PullRequest[]> {
    if (!this.github) return [];
    try {
      return await this.github.getMergedPullRequests(window);
    } catch {
      return [];
    }
  }

  async getSlackSignals(window: DateWindow): Promise<SlackSignal[]> {
    if (!this.slack) return [];
    try {
      return await this.slack.getSignals(window);
    } catch {
      return [];
    }
  }

  async checkConnections(): Promise<ConnectionStatus[]> {
    const out: ConnectionStatus[] = [];
    try {
      const boards = await this.jira.listBoards();
      const spf = await this.jira.storyPointsFieldName();
      out.push({
        source: "jira",
        ok: true,
        identity: `${boards.length} boards`,
        detail: `connected, ${boards.length} boards, story points field: ${spf ?? "none"}`,
      });
    } catch (e) {
      out.push({ source: "jira", ok: false, detail: e instanceof Error ? e.message : String(e) });
    }
    if (this.github) {
      out.push(
        await this.github.checkConnection().catch((e): ConnectionStatus => ({
          source: "github", ok: false, detail: e instanceof Error ? e.message : String(e),
        })),
      );
    }
    if (this.slack) {
      out.push(
        await this.slack.checkConnection().catch((e): ConnectionStatus => ({
          source: "slack", ok: false, detail: e instanceof Error ? e.message : String(e),
        })),
      );
    }
    return out;
  }
}
