/**
 * Demo provider: a synthetic but realistic closed sprint (MBANK Sprint 23) with
 * two prior sprints, merged PRs, and Slack threads. This is what makes
 * `npx retro-mcp --demo` produce a full, evidence-grounded retro with zero setup.
 *
 * The story: a sprint that shipped its headline feature but fell short overall.
 * Scope crept in mid-sprint, work carried over, one ticket was called done then
 * reopened, a PR sat two days in review, an OTP change was reverted, and the
 * team flagged blockers and a prod incident in chat. Carryover and scope creep
 * also recur in the prior sprints, so the engine flags them as patterns. Ties
 * into jira-pm-mcp's MBANK universe.
 */

import type {
  Board,
  ChangelogEvent,
  ConnectionStatus,
  DateWindow,
  Issue,
  PullRequest,
  ResolvedSprint,
  RetroProvider,
  SlackSignal,
  Sprint,
  StatusCategory,
} from "../types.js";

const BOARD: Board = {
  id: 1,
  name: "MBANK",
  type: "scrum",
  projectKey: "MBANK",
  projectName: "Mobile Banking",
};

export class MockProvider implements RetroProvider {
  readonly isDemo = true;
  readonly enrichment: Array<"slack" | "github"> = ["github", "slack"];
  private readonly now: number;

  constructor(now: number = Date.now()) {
    this.now = now;
  }

  private iso(daysAgo: number): string {
    return new Date(this.now - daysAgo * 86_400_000).toISOString();
  }

  // Sprint windows (closed). 23 is the retro subject; 22 and 21 give trends.
  private sprint23(): Sprint {
    return {
      id: 23, name: "MBANK Sprint 23", state: "closed", boardId: 1,
      startDate: this.iso(21), endDate: this.iso(7), completeDate: this.iso(7),
      goal: "Ship biometric login and clear the dispute backlog.",
    };
  }
  private sprint22(): Sprint {
    return {
      id: 22, name: "MBANK Sprint 22", state: "closed", boardId: 1,
      startDate: this.iso(35), endDate: this.iso(21), completeDate: this.iso(21),
    };
  }
  private sprint21(): Sprint {
    return {
      id: 21, name: "MBANK Sprint 21", state: "closed", boardId: 1,
      startDate: this.iso(49), endDate: this.iso(35), completeDate: this.iso(35),
    };
  }

  async storyPointsFieldName(): Promise<string | null> {
    return "Story Points";
  }

  async resolveSprint(): Promise<ResolvedSprint> {
    return { sprint: this.sprint23(), prior: this.sprint22(), board: BOARD };
  }

  async listClosedSprints(_boardId: number, limit: number): Promise<Sprint[]> {
    return [this.sprint23(), this.sprint22(), this.sprint21()].slice(0, limit);
  }

  async getSprintIssues(sprintId: number): Promise<Issue[]> {
    if (sprintId === 23) return this.issues23();
    if (sprintId === 22) return this.issues22();
    if (sprintId === 21) return this.issues21();
    return [];
  }

  async getMergedPullRequests(_window: DateWindow): Promise<PullRequest[]> {
    const repo = "mbank/app";
    const pr = (
      number: number, title: string, openedDay: number, mergedDay: number,
      reviewHours: number | undefined, isRevert = false, isHotfix = false, workItem?: string,
    ): PullRequest => ({
      number, repo, title, author: "dev",
      url: `https://github.com/${repo}/pull/${number}`,
      openedAt: this.iso(openedDay), mergedAt: this.iso(mergedDay),
      firstReviewAt: reviewHours !== undefined ? this.iso(openedDay - reviewHours / 24) : undefined,
      reviewLatencyHours: reviewHours, isRevert, isHotfix, workItem,
    });
    return [
      pr(501, "MBANK-201 biometric login backend", 14, 11, 6, false, false, "MBANK-201"),
      pr(502, "MBANK-202 dispute retry and backoff", 18, 16, 3, false, false, "MBANK-202"),
      pr(503, "MBANK-203 statement PDF export", 17, 10, 52, false, false, "MBANK-203"),
      pr(504, "Revert: OTP delivery change (MBANK-210)", 13, 13, undefined, true, false, "MBANK-210"),
      pr(505, "MBANK-210 hotfix OTP delivery", 14, 14, undefined, false, true, "MBANK-210"),
    ];
  }

  async getSlackSignals(_window: DateWindow): Promise<SlackSignal[]> {
    const ch = "#mbank-eng";
    const sig = (day: number, text: string, kinds: SlackSignal["kinds"], workItem?: string): SlackSignal => ({
      channel: ch, ts: this.iso(day), text, workItem, kinds,
    });
    return [
      sig(19, "Blocked on the vendor sandbox creds for MBANK-201, waiting on infra to provision them.", ["blocked"], "MBANK-201"),
      sig(14, "Still seeing OTP delivery delays in prod after the change, rolling back now.", ["incident"], "MBANK-210"),
      sig(13, "Can someone help with the statement PDF rendering? Been stuck on it for two days.", ["help", "blocked"], "MBANK-203"),
      sig(9, "This flaky auth test is failing again, happens basically every sprint.", ["frustration"]),
    ];
  }

  async checkConnections(): Promise<ConnectionStatus[]> {
    return [
      { source: "jira", ok: true, identity: "demo", detail: "demo data (no real connection)" },
      { source: "github", ok: true, identity: "demo", detail: "demo data (no real connection)" },
      { source: "slack", ok: true, identity: "demo", detail: "demo data (no real connection)" },
    ];
  }

  // --- issue builders ----------------------------------------------------

  private ev(daysAgo: number, field: string, fromString: string, toString: string): ChangelogEvent {
    return { timestamp: this.iso(daysAgo), field, fromString, toString };
  }
  private sprintAdd(daysAgo: number, sprintName: string): ChangelogEvent {
    return { timestamp: this.iso(daysAgo), field: "Sprint", fromString: null, toString: sprintName };
  }

  private mk(
    key: string, summary: string, points: number, status: string, cat: StatusCategory,
    changelog: ChangelogEvent[], resolutionDay?: number,
  ): Issue {
    return {
      id: key, key, summary, type: "Story", status, statusCategory: cat,
      assignee: "dev", storyPoints: points, flagged: false, labels: [],
      created: this.iso(22), updated: this.iso(7),
      resolutionDate: resolutionDay !== undefined ? this.iso(resolutionDay) : undefined,
      subtask: false, blockedBy: [], blocks: [], comments: [], changelog,
    };
  }

  // Sprint 23: 8 issues. Committed 1-6 (34 pts), 7-8 added mid-sprint.
  private issues23(): Issue[] {
    return [
      this.mk("MBANK-201", "Biometric login backend", 8, "Done", "done",
        [this.ev(19, "status", "To Do", "In Progress"), this.ev(13, "status", "In Progress", "In Review"), this.ev(11, "status", "In Review", "Done")], 11),
      this.mk("MBANK-202", "Dispute API retry and backoff", 5, "Done", "done",
        [this.ev(20, "status", "To Do", "In Progress"), this.ev(16, "status", "In Progress", "Done")], 16),
      // Reopened: Done then back to In Progress then Done again.
      this.mk("MBANK-203", "Statement PDF export", 5, "Done", "done",
        [this.ev(19, "status", "To Do", "In Progress"), this.ev(15, "status", "In Progress", "Done"),
         this.ev(14, "status", "Done", "In Progress"), this.ev(10, "status", "In Progress", "Done")], 10),
      // Committed but carried over (not done).
      this.mk("MBANK-204", "Card freeze toggle", 3, "In Review", "inprogress",
        [this.ev(12, "status", "To Do", "In Progress"), this.ev(8, "status", "In Progress", "In Review")]),
      this.mk("MBANK-205", "Notification service upgrade", 8, "In Progress", "inprogress",
        [this.ev(18, "status", "To Do", "In Progress")]),
      this.mk("MBANK-206", "Fraud rules config UI", 5, "To Do", "todo", []),
      // Added mid-sprint (Sprint field event after start), both done.
      this.mk("MBANK-210", "Hotfix: OTP delivery delay", 3, "Done", "done",
        [this.sprintAdd(15, "MBANK Sprint 23"), this.ev(15, "status", "To Do", "In Progress"), this.ev(14, "status", "In Progress", "Done")], 14),
      this.mk("MBANK-211", "Exec demo polish", 2, "Done", "done",
        [this.sprintAdd(13, "MBANK Sprint 23"), this.ev(13, "status", "To Do", "In Progress"), this.ev(12, "status", "In Progress", "Done")], 12),
    ];
  }

  // Sprint 22: solid sprint, but scope crept and 2 items carried over (themes recur).
  private issues22(): Issue[] {
    const s = "MBANK Sprint 22";
    return [
      this.mk("MBANK-180", "Account switcher", 8, "Done", "done",
        [this.ev(34, "status", "To Do", "In Progress"), this.ev(26, "status", "In Progress", "Done")], 26),
      this.mk("MBANK-181", "Transaction search", 5, "Done", "done",
        [this.ev(33, "status", "To Do", "In Progress"), this.ev(24, "status", "In Progress", "Done")], 24),
      this.mk("MBANK-182", "Push token refresh", 5, "Done", "done",
        [this.ev(32, "status", "To Do", "In Progress"), this.ev(23, "status", "In Progress", "Done")], 23),
      this.mk("MBANK-185", "Statement filters", 5, "In Progress", "inprogress",
        [this.ev(30, "status", "To Do", "In Progress")]),
      this.mk("MBANK-186", "Locale formatting", 3, "To Do", "todo", []),
      this.mk("MBANK-190", "Added: urgent compliance copy", 3, "Done", "done",
        [this.sprintAdd(29, s), this.ev(29, "status", "To Do", "In Progress"), this.ev(28, "status", "In Progress", "Done")], 28),
      this.mk("MBANK-191", "Added: app store screenshots", 2, "Done", "done",
        [this.sprintAdd(27, s), this.ev(27, "status", "To Do", "In Progress"), this.ev(26, "status", "In Progress", "Done")], 26),
    ];
  }

  // Sprint 21: carryover again (so carryover recurs across 3 sprints).
  private issues21(): Issue[] {
    return [
      this.mk("MBANK-150", "Login rate limiting", 8, "Done", "done",
        [this.ev(48, "status", "To Do", "In Progress"), this.ev(41, "status", "In Progress", "Done")], 41),
      this.mk("MBANK-151", "Session timeout UX", 5, "Done", "done",
        [this.ev(47, "status", "To Do", "In Progress"), this.ev(40, "status", "In Progress", "Done")], 40),
      this.mk("MBANK-155", "Dispute list pagination", 5, "In Progress", "inprogress",
        [this.ev(44, "status", "To Do", "In Progress")]),
      this.mk("MBANK-156", "Card art refresh", 3, "To Do", "todo", []),
    ];
  }
}
