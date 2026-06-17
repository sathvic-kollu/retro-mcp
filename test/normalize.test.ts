/**
 * Unit checks for the parse layer against a hand-built payload shaped like a
 * real Jira Cloud v3 response. This is the layer the demo provider can NOT
 * exercise (custom field ids, ADF comment bodies, issue-link direction), so it
 * is the most valuable thing to test without a live instance.
 *
 * Run with: npx tsx test/normalize.test.ts
 */

import assert from "node:assert/strict";
import { flattenAdf, mapStatusCategory, normalizeIssue, type FieldMap } from "../src/jira/normalize.js";

const fieldMap: FieldMap = {
  storyPoints: "customfield_10016",
  flagged: "customfield_10021",
};

const rawIssue = {
  id: "10001",
  key: "ABC-1",
  fields: {
    summary: "Wire up OAuth login",
    issuetype: { name: "Story", subtask: false },
    status: { name: "In Progress", statusCategory: { key: "indeterminate" } },
    assignee: { displayName: "Jane Doe", accountId: "acc-1" },
    reporter: { displayName: "John Roe" },
    priority: { name: "High" },
    labels: ["backend", "oauth"],
    created: "2026-06-01T10:00:00.000+0000",
    updated: "2026-06-10T12:00:00.000+0000",
    resolutiondate: null,
    parent: { key: "ABC-0" },
    customfield_10016: 5,
    customfield_10021: [{ value: "Impediment" }],
    issuelinks: [
      {
        type: { name: "Blocks", inward: "is blocked by", outward: "blocks" },
        inwardIssue: {
          key: "ABC-2",
          fields: { summary: "DB migration", status: { name: "To Do", statusCategory: { key: "new" } } },
        },
      },
      {
        type: { name: "Blocks", inward: "is blocked by", outward: "blocks" },
        outwardIssue: {
          key: "ABC-3",
          fields: { summary: "Frontend wiring", status: { name: "Done", statusCategory: { key: "done" } } },
        },
      },
    ],
    comment: {
      comments: [
        {
          author: { displayName: "Jane Doe" },
          created: "2026-06-09T09:00:00.000+0000",
          body: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Waiting on the infra team. " },
                  { type: "text", text: "Blocked for now." },
                ],
              },
            ],
          },
        },
      ],
    },
  },
  changelog: {
    histories: [
      {
        created: "2026-06-03T10:00:00.000+0000",
        items: [{ field: "Story Points", fromString: "3", toString: "5" }],
      },
      {
        created: "2026-06-02T10:00:00.000+0000",
        author: { displayName: "Jane Doe" },
        items: [{ field: "status", fieldId: "status", fromString: "To Do", toString: "In Progress" }],
      },
    ],
  },
};

const issue = normalizeIssue(rawIssue, fieldMap);

assert.equal(issue.key, "ABC-1");
assert.equal(issue.storyPoints, 5, "story points read from custom field");
assert.equal(issue.flagged, true, "flagged read from impediment array");
assert.equal(issue.statusCategory, "inprogress", "status category mapped from key");
assert.equal(issue.assignee, "Jane Doe");
assert.equal(issue.parentKey, "ABC-0");
assert.deepEqual(issue.labels, ["backend", "oauth"]);

assert.equal(issue.blockedBy.length, 1, "one open blocker via inwardIssue");
assert.equal(issue.blockedBy[0].key, "ABC-2");
assert.equal(issue.blockedBy[0].statusCategory, "todo");
assert.equal(issue.blocks.length, 1, "one outward 'blocks' link");
assert.equal(issue.blocks[0].key, "ABC-3");

assert.equal(issue.comments.length, 1);
assert.match(issue.comments[0].body, /Waiting on the infra team/);
assert.match(issue.comments[0].body, /Blocked for now/);

assert.equal(issue.changelog?.length, 2);
assert.equal(issue.changelog?.[0].field, "status", "changelog sorted oldest-first");
assert.equal(issue.changelog?.[1].toString, "5");

// Direct helper checks.
assert.equal(mapStatusCategory("done"), "done");
assert.equal(mapStatusCategory("new"), "todo");
assert.equal(flattenAdf({ type: "doc", content: [{ type: "text", text: "hi" }] }), "hi");

console.log("normalize.test.ts: all assertions passed ✓");
