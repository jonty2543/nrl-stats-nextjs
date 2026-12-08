import assert from "node:assert/strict";
import { test } from "node:test";
import { buildRoundByRound, gameTrend } from "./round-by-round";
import type { PlayerStat } from "./types";

const game = (year: string, value: number | null) => ({ year, value });

test("rolling averages restart each season and require a full game window", () => {
  const result = gameTrend([game("2025", 10), game("2025", 20), game("2025", 30), game("2026", 100), game("2026", 200)], 2);
  assert.deepEqual(result.rolling, [null, 15, 25, null, 150]);
  assert.equal(result.games, 5);
  assert.equal(result.average, 72);
});

test("missing values do not count as games or zeroes in rolling averages", () => {
  const result = gameTrend([game("2026", 10), game("2026", null), game("2026", 30)], 2);
  assert.deepEqual(result.rolling, [null, null, 20]);
  assert.equal(result.average, 20);
  assert.equal(result.games, 2);
  assert.equal(result.volatility, 50);
});

test("zero and empty samples have no undefined percentage or nonfinite rolling values", () => {
  assert.deepEqual(gameTrend([], 3), { average: 0, volatility: null, rolling: [], games: 0 });
  assert.deepEqual(gameTrend([game("2026", 0), game("2026", 0)], 2), { average: 0, volatility: null, rolling: [null, 0], games: 2 });
});

test("games preserve separate seasons and sort by year before round", () => {
  const row = (year: string, round: number, value: number) => ({ Name: "Player", Team: "Broncos", Year: year, Round: round, Round_Label: `Round ${round}`, Opponent: "Storm", "All Run Metres": value } as PlayerStat);
  const points = buildRoundByRound([row("2026", 1, 150), row("2025", 20, 100), row("2025", 1, 80)], "Players", "Player", "Run metres", false);
  assert.deepEqual(points.map(({ year, round, value }) => [year, round, value]), [["2025", 1, 80], ["2025", 20, 100], ["2026", 1, 150]]);
});
