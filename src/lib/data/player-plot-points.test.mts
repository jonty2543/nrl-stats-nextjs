import assert from "node:assert/strict";
import test from "node:test";
import { PLAYER_ATTACK_POSITIONS, buildPlayerAttackComparisonPoints } from "./player-attack";
import { buildPlayerPlotResult, parsePlayerPlotQuery, playerPlotQuery, type PlayerPlotRequest } from "./player-plot-points";
import type { PlayerStat } from "./types";

const common = { competition: "nrl", cupLeague: "All Cup", international: "All Internationals", year: "2026", round: "all", minMinutes: 10, positions: [...PLAYER_ATTACK_POSITIONS], gameWindow: null, plotMode: "players", minGames: 4 } as const;

test("every plot request survives the query string round trip", () => {
  const requests: PlayerPlotRequest[] = [
    { ...common, positions: [...common.positions], kind: "comparison", x: "Run metres", y: "Tackle breaks", mode: "per-game" },
    { ...common, positions: ["Halves"], gameWindow: 5, kind: "efficiency", base: "Runs", output: "Run metres", stat2: null },
    { ...common, positions: ["Edges", "Middles"], round: "7", plotMode: "games", kind: "defence" },
    { ...common, positions: [...common.positions], kind: "form", stat: "Run metres", perStat: "None", formWindow: 5, minPriorGames: 5 },
    { ...common, positions: [...common.positions], kind: "variance", stat: "Run metres" },
    { ...common, positions: [...common.positions], competition: "cup", cupLeague: "NSW Cup", kind: "vs-team", stat: "Run metres", teamStat: "Run metres", player: "All players" },
    { ...common, positions: [...common.positions], competition: "international", international: "RLWC", kind: "halves", stat: "Kicking metres", sort: "ascending" },
    { ...common, positions: [...common.positions], kind: "team-share", metric: "Runs" },
  ];
  for (const request of requests) {
    assert.deepEqual(parsePlayerPlotQuery(new URLSearchParams(playerPlotQuery(request))), request);
  }
});

test("unknown or malformed queries are rejected", () => {
  const valid = new URLSearchParams(playerPlotQuery({ ...common, positions: [...common.positions], kind: "defence" }));
  for (const [key, value] of [["kind", "other"], ["year", "26"], ["positions", "Props"], ["gameWindow", "7"], ["round", "x"]]) {
    const params = new URLSearchParams(valid);
    params.set(key, value);
    assert.equal(parsePlayerPlotQuery(params), null, `${key}=${value}`);
  }
});

test("server points match the browser's calculation on the same rows", () => {
  const rows = Array.from({ length: 6 }, (_, game) => ["Alpha", "Beta"].map((name, index) => ({
    Name: name, Team: "Storm", Number: 1, Position: "Fullback", Year: "2026", Round: game + 1, Round_Label: `Round ${game + 1}`,
    "Mins Played": index === 0 ? 80 : 5 + game * 10, "All Run Metres": 100 + game * 10 + index, "Tackle Breaks": game,
  }))).flat() as unknown as PlayerStat[];
  const result = buildPlayerPlotResult(rows, { ...common, positions: ["Fullbacks"], kind: "comparison", x: "Run metres", y: "Tackle breaks", mode: "per-game" });
  const browser = buildPlayerAttackComparisonPoints(rows.filter((row) => Number(row["Mins Played"]) >= 10), "Fullbacks", "Run metres", "Tackle breaks", "per-game", null, "players", 4);
  assert.deepEqual(result.comparison, browser);
  assert.ok(result.comparison.length > 0);
  assert.equal(result.rounds.length, 6);
});
