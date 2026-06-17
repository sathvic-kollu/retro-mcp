/**
 * Configuration resolved from environment variables.
 *
 * Jira is the spine of a retro (it owns the sprint), so live mode needs Jira
 * credentials. Slack and GitHub are optional enrichment, scoped to the closed
 * sprint's date range. With no Jira configured (or RETRO_DEMO_MODE=true), the
 * server runs on a synthetic closed sprint so `npx retro-mcp --demo` produces a
 * full retro in seconds with zero setup.
 *
 * Everything is read-only. No credential here grants write access, and the
 * server makes no LLM calls of its own.
 */

export interface JiraCreds {
  baseUrl: string;
  email: string;
  apiToken: string;
}
export interface SlackCreds {
  token: string;
  /** Channel ids to scan for the sprint's threads (the team's sprint channels). */
  channels?: string[];
}
export interface GithubCreds {
  token: string;
  /** owner/repo entries to scope PR analysis to the team's repositories. */
  repos?: string[];
}

export interface Config {
  demoMode: boolean;
  jira?: JiraCreds;
  slack?: SlackCreds;
  github?: GithubCreds;
  /** Explicit story-points custom field id, e.g. "customfield_10016". */
  storyPointsField?: string;
  /** Pin a board so the server does not have to guess when several exist. */
  boardId?: number;
}

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function list(value: string | undefined): string[] | undefined {
  const parts = clean(value)
    ?.split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  return parts && parts.length ? parts : undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const forceDemo = clean(env.RETRO_DEMO_MODE)?.toLowerCase() === "true";
  const storyPointsField = clean(env.JIRA_STORY_POINTS_FIELD);
  const boardIdRaw = clean(env.JIRA_BOARD_ID);
  const boardId = boardIdRaw && /^\d+$/.test(boardIdRaw) ? Number(boardIdRaw) : undefined;

  const jiraBase = clean(env.JIRA_BASE_URL)?.replace(/\/+$/, "");
  const jiraEmail = clean(env.JIRA_EMAIL);
  const jiraToken = clean(env.JIRA_API_TOKEN);
  const jira: JiraCreds | undefined =
    jiraBase && jiraEmail && jiraToken
      ? { baseUrl: jiraBase, email: jiraEmail, apiToken: jiraToken }
      : undefined;

  const slackToken = clean(env.SLACK_TOKEN) ?? clean(env.SLACK_BOT_TOKEN);
  const slack: SlackCreds | undefined = slackToken
    ? { token: slackToken, channels: list(env.SLACK_CHANNELS) }
    : undefined;

  const githubToken = clean(env.GITHUB_TOKEN) ?? clean(env.GH_TOKEN);
  const github: GithubCreds | undefined = githubToken
    ? { token: githubToken, repos: list(env.GITHUB_REPOS) }
    : undefined;

  // Jira is the sprint spine. Without it there is no sprint to reflect on.
  if (forceDemo || !jira) {
    return { demoMode: true, storyPointsField, boardId };
  }

  return { demoMode: false, jira, slack, github, storyPointsField, boardId };
}

/** Which enrichment sources are wired alongside Jira. */
export function enrichmentSources(config: Config): string[] {
  const out: string[] = [];
  if (config.slack) out.push("slack");
  if (config.github) out.push("github");
  return out;
}

/** One-line human summary of how the server is configured, for logs. */
export function describeConfig(config: Config): string {
  if (config.demoMode) {
    return "demo mode (synthetic closed sprint, no Jira credentials configured)";
  }
  const host = config.jira!.baseUrl.replace(/^https?:\/\//, "");
  const extra = enrichmentSources(config);
  return `live mode against ${host}` + (extra.length ? ` plus ${extra.join(", ")}` : "");
}
