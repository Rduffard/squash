import assert from "node:assert/strict";
import test from "node:test";
import { matchesWorkQuery, readWorkQuery, writeWorkQuery } from "../src/work/workQuery.js";

test("work query URLs retain only supported filter values and preserve unrelated parameters", () => {
  const filters = readWorkQuery("?q=%2342&priority=high&assignee=unassigned&readiness=ready&itemType=task&discipline=qa&archived=1");
  assert.equal(writeWorkQuery(filters, "?section=notes&priority=invalid"),
    "section=notes&q=%2342&priority=high&assignee=unassigned&readiness=ready&itemType=task&discipline=qa&archived=1");
  assert.deepEqual(readWorkQuery(writeWorkQuery(filters)), filters);
  assert.deepEqual(readWorkQuery("?priority=unknown&assignee=someone&readiness=any&itemType=unknown&discipline=unknown&archived=true"), readWorkQuery());
});

test("a numbered query matches the project ticket exactly", () => {
  const item = { number: 42, title: "Release #41", description: "Ready", labels: ["important"] };
  assert.equal(matchesWorkQuery(item, "#42"), true);
  assert.equal(matchesWorkQuery(item, "#4"), false);
  assert.equal(matchesWorkQuery(item, "#41"), false);
  assert.equal(matchesWorkQuery(item, "release"), true);
  assert.equal(matchesWorkQuery(item, "important"), true);
});
