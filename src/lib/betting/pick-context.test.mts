import assert from "node:assert/strict";
import test from "node:test";
import type { PlayerStat, TeamStat } from "../data/types";
import { buildPickContext } from "./pick-context";

function team(name: string, opponent: string, round: number, points: number, against: number, tries = 0): TeamStat {
  return {
    Team: name, Opponent: opponent, Year: "2026", Round: round, Round_Label: String(round), Date: `2026-03-${10 + round}`,
    Points: points, "Opponent Points": against, Margin: Math.abs(points - against), "Point Differential": points - against, Tries: tries,
  } as unknown as TeamStat;
}

// Storm win every game by 10; Panthers lose every game by 4.
const rows: TeamStat[] = [];
for (let round = 1; round <= 6; round += 1) {
  rows.push(team("Storm", "Sharks", round, 30, 20, 5), team("Sharks", "Storm", round, 20, 30, 3));
  rows.push(team("Panthers", "Eels", round, 16, 20, 2), team("Eels", "Panthers", round, 20, 16, 3));
}

test("a Panthers loss by eight stays negative across team picks", () => {
  const loss = team("Panthers", "Knights", 1, 14, 22);
  for (const market of ["Margin", "Line", "H2H"] as const) {
    const selection = market === "Margin" ? "Panthers 1-12" : "Panthers";
    const context = buildPickContext({ market, match: "Broncos v Panthers", selection, lineValue: market === "Line" ? 6.5 : null }, [loss]);
    assert.equal(context.series[0].games[0].value, -8, market);
  }
});

test("a line pick charts the selected team's recent margins against the line", () => {
  const context = buildPickContext({ market: "Line", match: "Storm v Panthers", selection: "Storm", lineValue: -6.5 }, rows);
  const [series] = context.series;
  assert.equal(series.title, "Storm margin");
  assert.deepEqual(series.games.map((game) => game.value), [10, 10, 10, 10, 10, 10]);
  assert.equal(series.games[0].label, "Round 1, 2026");
  assert.equal(series.threshold, 6.5);
  assert.equal(series.higherIsGood, true);
  assert.deepEqual(context.ranks.map((rank) => rank.label), ["Storm points scored", "Storm points conceded", "Panthers points scored", "Panthers points conceded"]);
});

test("an under total charts both teams' match points and favours low-scoring ranks", () => {
  const context = buildPickContext({ market: "Total", match: "Storm v Panthers", selection: "Under", lineValue: 40.5 }, rows);
  assert.deepEqual(context.series.map((series) => series.games[0].value), [50, 36]);
  assert.equal(context.series[0].higherIsGood, false);
  const panthers = context.ranks.find((rank) => rank.label === "Panthers match points");
  // Panthers and Eels tie on 36 a game below Storm and Sharks on 50.
  assert.equal(panthers?.rank, 3);
  assert.ok(panthers && panthers.favour > 0.5);
});

test("a tryscorer pick charts the player's tries against N+ and ranks the opponent's leaks", () => {
  const players = [1, 2, 3, 4, 5, 6].map((round) => ({
    Name: "Ryan Papenhuyzen", Team: "Storm", Opponent: "Sharks", Position: "FB", Year: "2026", Round: round, Tries: round % 2,
  })) as unknown as PlayerStat[];
  const context = buildPickContext({ market: "Tryscorer", match: "Storm v Sharks", selection: "Ryan Papenhuyzen", lineValue: 1 }, rows, players);
  const [series] = context.series;
  assert.deepEqual(series.games.map((game) => game.value), [1, 0, 1, 0, 1, 0]);
  assert.equal(series.threshold, 0.5);
  assert.equal(series.lineLabel, "1+");
  assert.equal(context.ranks[0].label, "Sharks tries conceded");
  assert.equal(context.ranks[0].rank, 1);
});

test("an unparseable match gives no context", () => {
  assert.deepEqual(buildPickContext({ market: "H2H", match: "Storm", selection: "Storm", lineValue: null }, rows), { series: [], ranks: [] });
});
