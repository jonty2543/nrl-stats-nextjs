import assert from "node:assert/strict";
import test from "node:test";
import { buildGameByGame, gameByGameQuery, parseGameByGameQuery, type GameByGameOptions } from "./round-by-round";
import type { PlayerStat } from "./types";

const options: GameByGameOptions = { entity: "Players", stat: "Run metres", team: "All teams", search: "", against: false, minGames: 2, minMinutes: 10, window: 3, order: "Game average", descending: true, limit: 1 };

test("game by game queries round-trip", () => {
  const parsed = parseGameByGameQuery(new URLSearchParams(gameByGameQuery("nrl", "2025,2026", options)));
  assert.deepEqual(parsed, { ...options, years: ["2025", "2026"] });
  assert.equal(parseGameByGameQuery(new URLSearchParams("years=2026&entity=Players&stat=Nope&order=Name")), null);
});

test("game by game sorts, filters and trims to the limit but reports the total", () => {
  const rows = [1, 2, 3].flatMap((round) => [
    { Name: "Alpha", Team: "Storm", Year: "2026", Round: round, Round_Label: `Round ${round}`, Opponent: "Broncos", "Mins Played": 80, "All Run Metres": 100 },
    { Name: "Beta", Team: "Storm", Year: "2026", Round: round, Round_Label: `Round ${round}`, Opponent: "Broncos", "Mins Played": 80, "All Run Metres": 200 },
    { Name: "Gamma", Team: "Storm", Year: "2026", Round: round, Round_Label: `Round ${round}`, Opponent: "Broncos", "Mins Played": 5, "All Run Metres": 900 },
  ]) as unknown as PlayerStat[];
  const result = buildGameByGame(rows, options);
  assert.equal(result.total, 2);
  assert.deepEqual(result.series.map((item) => item.name), ["Beta"]);
  assert.equal(result.series[0].average, 200);
  assert.deepEqual(result.teams, ["All teams", "Storm"]);
});
