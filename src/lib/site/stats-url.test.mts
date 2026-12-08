import assert from "node:assert/strict";
import test from "node:test";
import { parseStatsUrlState, statsHref } from "./stats-url";

const seasons = ["2026", "2025", "2024"];

test("missing params fall back to the plots view and default competition", () => {
  assert.deepEqual(parseStatsUrlState({}, seasons), {
    view: "plots",
    season: null,
    competition: "nrl",
    sort: null,
    dir: "desc",
  });
});

test("valid params are kept", () => {
  assert.deepEqual(
    parseStatsUrlState({ view: "teams", season: "2025", competition: "cup", sort: "stat:Tries", dir: "asc" }, seasons),
    { view: "teams", season: "2025", competition: "cup", sort: "stat:Tries", dir: "asc" },
  );
});

test("unknown view, season, competition and direction use defaults", () => {
  assert.deepEqual(
    parseStatsUrlState({ view: "report", season: "1999", competition: "afl", dir: "sideways" }, seasons),
    { view: "plots", season: null, competition: "nrl", sort: null, dir: "desc" },
  );
});

test("sort only applies to table views", () => {
  assert.equal(parseStatsUrlState({ view: "plots", sort: "stat:Tries" }, seasons).sort, null);
  assert.equal(parseStatsUrlState({ view: "players", sort: "stat:Tries" }, seasons).sort, "stat:Tries");
});

test("repeated params use the first value", () => {
  assert.equal(parseStatsUrlState({ view: ["rankings", "teams"] }, seasons).view, "rankings");
});

test("hrefs omit default values", () => {
  assert.equal(statsHref({ view: "players" }), "/stats?view=players");
  assert.equal(statsHref({ view: "plots", competition: "nrl" }), "/stats");
  assert.equal(
    statsHref({ view: "teams", season: "2025", competition: "origin", sort: "stat:Points", dir: "asc" }),
    "/stats?view=teams&season=2025&competition=origin&sort=stat%3APoints&dir=asc",
  );
});


test("table sorts accept real stat names with spaces, and reject unknown columns", () => {
  assert.equal(parseStatsUrlState({ view: "players", sort: "stat:All Run Metres" }, seasons).sort, "stat:All Run Metres");
  assert.equal(parseStatsUrlState({ view: "teams", sort: "name", dir: "asc" }, seasons).sort, null);
  assert.equal(parseStatsUrlState({ sort: "not_a_stat", dir: "asc" }, seasons).dir, "desc");
});

test("multiple season selections survive shared URLs and invalid years fall back", () => {
  assert.equal(parseStatsUrlState({ season: "2026,2025" }, seasons).season, "2026,2025");
  assert.equal(parseStatsUrlState({ season: "2026,1999" }, seasons).season, null);
});

test("Compare and Hub have their own routes without table sorting", () => {
  assert.equal(parseStatsUrlState({ view: "compare", sort: "stat:Tries" }, seasons).sort, null);
  assert.equal(parseStatsUrlState({ view: "hub" }, seasons).view, "hub");
  assert.equal(statsHref({ view: "compare", sort: "stat:Tries" }), "/stats?view=compare");
});


test("rankings URLs preserve the sorted statistic and direction", () => {
  assert.deepEqual(parseStatsUrlState({ view: "rankings", sort: "stat:Tries", dir: "asc", season: "2025" }, seasons), {
    view: "rankings", season: "2025", competition: "nrl", sort: "stat:Tries", dir: "asc",
  });
});
