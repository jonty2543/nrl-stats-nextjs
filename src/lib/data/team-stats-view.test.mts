import assert from "node:assert/strict";
import test from "node:test";
import { buildTeamCompare, buildTeamTable, parseTeamQuery, teamCompareQuery, teamTableQuery, type TeamCompareRequest } from "./team-stats-view";
import type { TeamStat } from "./types";

const row = (Team: string, Opponent: string, Year: string, Round: number, Points: number) =>
  ({ Team, Opponent, Year, Round, Round_Label: `Round ${Round}`, Points }) as unknown as TeamStat;

const rows = [
  row("Broncos", "Storm", "2026", 1, 20), row("Storm", "Broncos", "2026", 1, 10),
  row("Broncos", "Storm", "2025", 1, 30), row("Storm", "Broncos", "2025", 1, 12),
];

const compare: TeamCompareRequest = {
  competition: "nrl", years: ["2026"], historyYears: ["2025", "2026"], international: "All Internationals",
  finals: "Yes", team1: "Broncos", perspective1: "Against", team2: "Storm", perspective2: "For",
};

test("team queries round-trip", () => {
  const { competition, ...rest } = compare;
  assert.equal(competition, "nrl");
  assert.deepEqual(parseTeamQuery(new URLSearchParams(teamCompareQuery(compare))), { mode: "compare", request: rest });
  const table = { competition: "nrl" as const, years: ["2026"], international: "All Internationals", groupBy: "Team" as const, team: "All Teams" };
  assert.deepEqual(parseTeamQuery(new URLSearchParams(teamTableQuery(table))), { mode: "table", request: { years: ["2026"], international: "All Internationals", groupBy: "Team", team: "All Teams" } });
  assert.equal(parseTeamQuery(new URLSearchParams("mode=compare&years=2026&finals=Yes&t1p=Up&t2p=For")), null);
});

test("team table averages each team over the chosen seasons", () => {
  const result = buildTeamTable(rows, { competition: "nrl", years: ["2025", "2026"], international: "All Internationals", groupBy: "Team", team: "All Teams" });
  assert.deepEqual(result.teamOptions, ["All Teams", "Broncos", "Storm"]);
  const broncos = result.rows.find((item) => item.team === "Broncos");
  assert.equal(broncos?.games, 2);
  assert.equal(broncos?.averages.Points, 25);
});

test("team compare returns only the two teams' rows, with the Against perspective applied", () => {
  const result = buildTeamCompare(rows, compare);
  assert.deepEqual(result.teamList, ["Broncos", "Storm"]);
  assert.deepEqual(result.t1Rows.map((item) => item.Points), [10]);
  assert.deepEqual(result.t1PlotRows.map((item) => item.Points), [10, 12]);
  assert.deepEqual(result.t2Rows.map((item) => item.Points), [10]);
});
