import assert from "node:assert/strict";
import test from "node:test";
import { selectHomeFixtures } from "./home-fixtures";

const fixture = (round: number, kickoff: string, home = "Broncos", away = "Storm") => ({
  round,
  roundLabel: `Round ${round}`,
  kickoff,
  home,
  away,
});

const draw = [
  fixture(1, "2026-03-05T08:00:00Z", "Panthers", "Roosters"),
  fixture(1, "2026-03-07T08:00:00Z"),
  fixture(2, "2026-03-12T08:00:00Z", "Eels", "Tigers"),
  fixture(2, "2026-03-14T08:00:00Z", "Sharks", "Dragons"),
];

test("during a round, shows every fixture in that round, including ones already played", () => {
  const result = selectHomeFixtures(draw, new Date("2026-03-06T00:00:00Z"));
  assert.equal(result?.roundLabel, "Round 1");
  assert.deepEqual(result?.fixtures.map((row) => row.home), ["Panthers", "Broncos"]);
});

test("between rounds, shows the next round", () => {
  const result = selectHomeFixtures(draw, new Date("2026-03-09T00:00:00Z"));
  assert.equal(result?.roundLabel, "Round 2");
  assert.equal(result?.fixtures.length, 2);
});

test("a game in progress still counts as this round", () => {
  const result = selectHomeFixtures(draw, new Date("2026-03-07T09:00:00Z"));
  assert.equal(result?.roundLabel, "Round 1");
});

test("fixtures are returned in kick-off order", () => {
  const shuffled = [draw[3], draw[2]];
  const result = selectHomeFixtures(shuffled, new Date("2026-03-09T00:00:00Z"));
  assert.deepEqual(result?.fixtures.map((row) => row.home), ["Eels", "Sharks"]);
});

test("after the last fixture there is nothing to show", () => {
  assert.equal(selectHomeFixtures(draw, new Date("2026-12-04T00:00:00Z")), null);
  assert.equal(selectHomeFixtures([], new Date("2026-03-06T00:00:00Z")), null);
});

test("fixtures with unreadable kick-off times are ignored", () => {
  const result = selectHomeFixtures([fixture(3, "TBC"), ...draw], new Date("2026-03-09T00:00:00Z"));
  assert.equal(result?.roundLabel, "Round 2");
});
