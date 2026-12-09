import assert from "node:assert/strict";
import test from "node:test";
import { buildCompareResult, compareQuery, parseCompareQuery, type CompareRequest } from "./compare";
import type { PlayerStat } from "./types";

const request: CompareRequest = {
  competition: "nrl",
  years: ["2026"],
  international: "All Internationals",
  finals: "Yes",
  minutesOver: "Any",
  minutesUnder: "Any",
  scope: "Position",
  p1: { player: "", position: "All", teammate: "None", teammatePosition: "All", teammateMode: "both" },
  p2: { player: "", position: "All", teammate: "None", teammatePosition: "All", teammateMode: "both" },
};

const row = (Name: string, Team: string, Position: string, Round: number, metres: number, Fantasy: number) =>
  ({ Name, Team, Position, Year: "2026", Round, "Mins Played": 80, "All Run Metres": metres, Fantasy }) as unknown as PlayerStat;

const rows = [1, 2].flatMap((round) => [
  row("Nathan Cleary", "Panthers", "Halfback", round, 100, 60),
  row("Nicholas Hynes", "Sharks", "Halfback", round, 120, 55),
  row("Isaah Yeo", "Panthers", "Lock", round, 150, 70),
  row("Other Half", "Sharks", "Halfback", round, 80, 40),
]);

test("compare queries round-trip", () => {
  const parsed = parseCompareQuery(new URLSearchParams(compareQuery(request)));
  const { competition, ...rest } = request;
  assert.equal(competition, "nrl");
  assert.deepEqual(parsed, rest);
  assert.equal(parseCompareQuery(new URLSearchParams("years=2026&finals=Maybe&scope=Position")), null);
});

test("compare resolves default players and sends rows for only the players shown", () => {
  const result = buildCompareResult(rows, request);
  assert.deepEqual(result.resolved, { player1: "Nathan Cleary", player2: "Nicholas Hynes" });
  assert.deepEqual(result.p1Options, ["Isaah Yeo", "Nathan Cleary", "Nicholas Hynes", "Other Half"]);
  assert.deepEqual(result.tm1Options, ["Isaah Yeo"]);
  assert.deepEqual(new Set(result.rows.map((item) => item.Name)), new Set(["Nathan Cleary", "Nicholas Hynes"]));
  // Halfback pool: Hynes 120, Cleary 100, Other Half 80.
  const metres = result.p1Percentiles.find((item) => item.stat === "All Run Metres");
  assert.equal(metres?.rank, 2);
  assert.equal(metres?.total, 3);
});

test("compare includes teammate rows for with/without splits", () => {
  const result = buildCompareResult(rows, { ...request, p1: { ...request.p1, player: "Nathan Cleary", teammate: "Isaah Yeo", teammateMode: "with" } });
  assert.ok(result.rows.some((item) => item.Name === "Isaah Yeo"));
});
