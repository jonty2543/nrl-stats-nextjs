import assert from "node:assert/strict";
import test from "node:test";
import { parseStatsUrlState, statsHref } from "./stats-url";

const seasons = ["2026", "2025", "2024"];

test("missing params fall back to the players view and default competition", () => {
  assert.deepEqual(parseStatsUrlState({}, seasons), {
    view: "players",
    season: null,
    competition: "nrl",
    sort: null,
    dir: "desc",
  });
});

test("valid params are kept", () => {
  assert.deepEqual(
    parseStatsUrlState({ view: "teams", season: "2025", competition: "cup", sort: "tries", dir: "asc" }, seasons),
    { view: "teams", season: "2025", competition: "cup", sort: "tries", dir: "asc" },
  );
});

test("unknown view, season, competition and direction use defaults", () => {
  assert.deepEqual(
    parseStatsUrlState({ view: "report", season: "1999", competition: "afl", dir: "sideways" }, seasons),
    { view: "players", season: null, competition: "nrl", sort: null, dir: "desc" },
  );
});

test("sort only applies to table views", () => {
  assert.equal(parseStatsUrlState({ view: "plots", sort: "tries" }, seasons).sort, null);
  assert.equal(parseStatsUrlState({ view: "players", sort: "tries" }, seasons).sort, "tries");
});

test("repeated params use the first value", () => {
  assert.equal(parseStatsUrlState({ view: ["rankings", "teams"] }, seasons).view, "rankings");
});

test("hrefs omit default values", () => {
  assert.equal(statsHref({ view: "players" }), "/stats");
  assert.equal(statsHref({ view: "plots", competition: "nrl" }), "/stats?view=plots");
  assert.equal(
    statsHref({ view: "teams", season: "2025", competition: "origin", sort: "points", dir: "asc" }),
    "/stats?view=teams&season=2025&competition=origin&sort=points&dir=asc",
  );
});
