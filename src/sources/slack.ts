/**
 * Live Slack source. Scans the team's sprint channels for friction during a
 * sprint window (blocked work, incidents, calls for help, frustration) rather
 * than all chatter, since this feeds a retro. Read-only: the bot token only
 * needs history scopes, and no method here mutates anything.
 *
 * Slack quirk: the Web API returns HTTP 200 even on logical failure, carrying
 * { ok: false, error } in the body, so a parsed response is checked for `ok`.
 */

import type {
  ConnectionStatus,
  DateWindow,
  SlackSignal,
  SlackSignalKind,
  SlackSource,
} from "../types.js";
import type { SlackCreds } from "../config.js";

const SLACK_API_BASE = "https://slack.com/api";
const REQUEST_TIMEOUT_MS = 30_000;
const HISTORY_LIMIT = 200;

interface SlackResponse {
  ok: boolean;
  error?: string;
}

interface AuthTestResponse extends SlackResponse {
  user?: string;
  user_id?: string;
  team?: string;
}

interface SlackMessage {
  type?: string;
  subtype?: string;
  ts?: string;
  text?: string;
}

interface HistoryResponse extends SlackResponse {
  messages?: SlackMessage[];
}

// Friction detectors. Each kind is emitted when its pattern matches a message.
const KIND_PATTERNS: Array<{ kind: SlackSignalKind; re: RegExp }> = [
  {
    kind: "blocked",
    re: /\bblocked\b|waiting on|\bstuck\b|can'?t (repro|reproduce)|depends on|on hold/i,
  },
  {
    kind: "incident",
    re: /\bincident\b|\boutage\b|\brollback\b|\bsev[- ]?\d\b|\bp0\b|\bp1\b|prod(uction)? (is )?(down|broke|broken|issue)/i,
  },
  {
    kind: "help",
    re: /can someone|anyone (know|have)|need help|any ideas|help needed/i,
  },
  {
    kind: "frustration",
    re: /again\?|still (broken|not working|failing)|every (sprint|time)|frustrat|why does this keep|keeps happening/i,
  },
];

// First ticket-style key in the text, e.g. "MBANK-107", uppercased.
const WORK_ITEM_RE = /\b([A-Z][A-Z0-9]{1,9})-\d{1,6}\b/i;

export class SlackClient implements SlackSource {
  readonly isDemo = false;

  constructor(private readonly creds: SlackCreds) {}

  // --- HTTP plumbing -------------------------------------------------------

  /** GET a Slack Web API method and parse JSON. Throws on transport or `ok:false`. */
  private async request<T extends SlackResponse>(
    method: string,
    params: Record<string, string>,
  ): Promise<T> {
    const query = new URLSearchParams(params).toString();
    const url = `${SLACK_API_BASE}/${method}${query ? `?${query}` : ""}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.creds.token}`,
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Slack API ${res.status} ${res.statusText} for ${method}`);
      }
      const data = (await res.json()) as T;
      // Slack signals logical failure in-band, not via HTTP status.
      if (!data.ok) {
        throw new Error(`Slack error: ${data.error ?? "unknown"} (${method})`);
      }
      return data;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Slack API request timed out after 30s: ${method}`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  // --- Source surface ------------------------------------------------------

  async checkConnection(): Promise<ConnectionStatus> {
    try {
      const data = await this.request<AuthTestResponse>("auth.test", {});
      return {
        source: "slack",
        ok: data.ok === true,
        identity: data.user_id,
        detail: `authenticated as ${data.user} in ${data.team}`,
      };
    } catch (err) {
      // request() throws on ok:false, so surface its error message verbatim.
      const detail = err instanceof Error ? err.message : String(err);
      return { source: "slack", ok: false, detail };
    }
  }

  async getSignals(window: DateWindow): Promise<SlackSignal[]> {
    const channels = this.creds.channels;
    if (!channels || channels.length === 0) return [];

    // Slack timestamps are unix-second strings.
    const oldest = String(Math.floor(Date.parse(window.since) / 1000));
    const latest = String(Math.floor(Date.parse(window.until) / 1000));

    const signals: SlackSignal[] = [];
    for (const channel of channels) {
      // Scopes vary per workspace, so a single channel failure must not abort
      // the rest: collect what we can and move on.
      try {
        const data = await this.request<HistoryResponse>(
          "conversations.history",
          {
            channel,
            oldest,
            latest,
            limit: String(HISTORY_LIMIT),
          },
        );
        for (const msg of data.messages ?? []) {
          // Skip joins/leaves/bot notices and empty messages.
          if (msg.subtype || !msg.text) continue;

          const text = msg.text;
          const kinds: SlackSignalKind[] = [];
          for (const { kind, re } of KIND_PATTERNS) {
            if (re.test(text)) kinds.push(kind);
          }
          if (kinds.length === 0) continue;

          const workItem = WORK_ITEM_RE.exec(text)?.[0]?.toUpperCase();
          signals.push({
            channel,
            ts: new Date(Math.floor(Number(msg.ts)) * 1000).toISOString(),
            text,
            workItem: workItem || undefined,
            kinds,
          });
        }
      } catch {
        // Swallow per-channel errors; getSignals must never throw.
        continue;
      }
    }

    signals.sort((a, b) => a.ts.localeCompare(b.ts));
    return signals;
  }
}
