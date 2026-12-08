import assert from "node:assert/strict";
import test from "node:test";
import { averageProfile, buildPlaystyleProfiles, buildPositionBenchmarks, DEFAULT_PLAYSTYLE_STATS, percentile, playstyleSimilarity, rawPlaystyleProfile, playstyleAxisMaximum } from "./playstyle";
import type { PlayerStatsTableAggregateRow } from "./stats-table-cache-types";

test("default axes use the seven requested statistics in order", () => {
  assert.deepEqual(DEFAULT_PLAYSTYLE_STATS, ["All Run Metres", "Tackles Made", "Tackle Breaks", "Offloads", "Tries", "Try Assists", "Kicking Metres"]);
});

test("percentiles handle ties and unavailable values without nonfinite results", () => {
  assert.equal(percentile(0, [0, 0, 0, 1]), 37.5);
  assert.equal(percentile(8, [8, 8, 8]), 50);
  assert.equal(percentile(null, [0, 1]), 0);
  assert.equal(percentile(1, []), 0);
});

test("mixed-unit raw stats become comparable percentile profiles", () => {
  const makeRow = (key: string, metres: number, tries: number): PlayerStatsTableAggregateRow => ({
    key, name: key, year: "2026", team: "Broncos", position: "Fullback", games: 10,
    averages: { "All Run Metres": metres, Tries: tries }, totals: {},
  });
  const profiles = buildPlaystyleProfiles([makeRow("a", 50, .1), makeRow("b", 100, .2), makeRow("c", 150, .3)], ["All Run Metres", "Tries"]);
  assert.deepEqual(profiles.get("b"), [50, 50]);
  assert.deepEqual(averageProfile([...profiles.values()], 2), [50, 50]);
});

test("similarity distinguishes equal profiles and opposing extremes symmetrically", () => {
  assert.equal(playstyleSimilarity([10, 50, 90], [10, 50, 90]), 100);
  assert.equal(playstyleSimilarity([0, 100], [100, 0]), 0);
  assert.ok(playstyleSimilarity([50, 50], [55, 45]) > playstyleSimilarity([50, 50], [90, 10]));
  assert.equal(playstyleSimilarity([10, 60], [30, 40]), playstyleSimilarity([30, 40], [10, 60]));
});

test("raw radar values preserve units rather than converting them to ranks", () => {
  const row: PlayerStatsTableAggregateRow = {
    key: "player", name: "Player", year: "2026", team: "Panthers", position: "Halfback", games: 10,
    averages: { "All Run Metres": 105.7, Tries: .25, "Kicking Metres": 450 }, totals: {},
  };
  assert.deepEqual(rawPlaystyleProfile(row, ["All Run Metres", "Tries", "Kicking Metres"]), [105.7, .25, 450]);
  assert.equal(playstyleAxisMaximum([row], "Tries"), .25);
  assert.equal(playstyleAxisMaximum([row], "Kicking Metres"), 450);
  assert.equal(playstyleAxisMaximum([row], "Offloads"), 1);
  const shortSample = { ...row, games: 4, averages: { "All Run Metres": 999 } };
  const fiveGames = { ...row, games: 5, averages: { "All Run Metres": 155.7 } };
  assert.equal(playstyleAxisMaximum([row, shortSample, fiveGames], "All Run Metres"), 155.7);
});

test("cross-position comparisons show both position averages without duplicate benchmarks", () => {
  const makeRow = (name: string, position: string, metres: number): PlayerStatsTableAggregateRow => ({
    key: name, name, position, team: "Team", year: "2026", games: 10,
    averages: { "All Run Metres": metres }, totals: {},
  });
  const rows = [makeRow("Haumole", "2nd Row", 150), makeRow("Forward", "2nd Row", 100), makeRow("Toia", "Centre", 90), makeRow("Centre", "Centre", 110)];
  assert.deepEqual(buildPositionBenchmarks(rows, ["2nd Row", "Centre", "Centre"], ["All Run Metres"]), [
    { position: "2nd Row", count: 2, values: [125] },
    { position: "Centre", count: 2, values: [100] },
  ]);
  assert.deepEqual(buildPositionBenchmarks(rows, ["2nd Row"], ["All Run Metres"]), [
    { position: "2nd Row", count: 2, values: [125] },
  ]);
});
