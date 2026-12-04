import assert from "node:assert/strict";
import test from "node:test";
import { formatKickoff, sydneyDateKey, sydneyZoneLabel } from "./kickoff-time";

test("summer kick-offs show AEDT (UTC+11)", () => {
  assert.equal(formatKickoff("2026-03-05T08:50:00Z"), "Thu 5 Mar, 7:50pm AEDT");
  assert.equal(sydneyZoneLabel("2026-03-05T08:50:00Z"), "AEDT");
});

test("winter kick-offs show AEST (UTC+10)", () => {
  assert.equal(formatKickoff("2026-07-10T09:50:00Z"), "Fri 10 Jul, 7:50pm AEST");
  assert.equal(sydneyZoneLabel("2026-07-10T09:50:00Z"), "AEST");
});

test("the label switches on the daylight-saving change date", () => {
  // Daylight saving ends 3am AEDT Sunday 5 April 2026 (16:00 UTC Saturday).
  assert.equal(sydneyZoneLabel("2026-04-04T15:59:00Z"), "AEDT");
  assert.equal(sydneyZoneLabel("2026-04-04T16:01:00Z"), "AEST");
  // Daylight saving starts 2am AEST Sunday 4 October 2026 (16:00 UTC Saturday).
  assert.equal(formatKickoff("2026-10-04T08:30:00Z"), "Sun 4 Oct, 7:30pm AEDT");
});

test("date keys use the Sydney calendar date, not UTC", () => {
  assert.equal(sydneyDateKey("2026-03-05T14:30:00Z"), "2026-03-06");
  assert.equal(sydneyDateKey("2026-07-10T09:50:00Z"), "2026-07-10");
});

test("invalid times return an em dash", () => {
  assert.equal(formatKickoff("not a date"), "—");
  assert.equal(sydneyDateKey(""), null);
});
