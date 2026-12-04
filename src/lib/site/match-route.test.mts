import assert from "node:assert/strict";
import test from "node:test";
import { matchHref, parseMatchRoute } from "./match-route";

test("a shared match URL restores the exact season, competition and round", () => {
  const href = matchHref({ year: 2026, competition: "nrl", round: "Round 1", matchId: "roosters-v-broncos" });
  assert.equal(href, "/matches/2026~nrl~Round%201~roosters-v-broncos");
  assert.deepEqual(parseMatchRoute(href.slice("/matches/".length)), {
    year: 2026, competition: "nrl", round: "Round 1", matchId: "roosters-v-broncos",
  });
});

test("historical match pages include twentieth-century seasons", () => {
  assert.deepEqual(parseMatchRoute("1999~nrl~Grand Final~storm-dragons"), {
    year: 1999, competition: "nrl", round: "Grand Final", matchId: "storm-dragons",
  });
});

test("invalid match URLs cannot substitute another competition or season", () => {
  for (const value of ["garbage", "2026~afl~Round 1~match", "2026~nrl~~match", "2026~nrl~Round 1~", "3000~nrl~Round 1~match", "2026~nrl~Round%ZZ1~match"]) {
    assert.equal(parseMatchRoute(value), null);
  }
});


test("escaped source match IDs resolve without changing their separators", () => {
  assert.deepEqual(parseMatchRoute("2026~nrl~Round%201~2026-03-01%7Cknights%7Ccowboys"), {
    year: 2026, competition: "nrl", round: "Round 1", matchId: "2026-03-01|knights|cowboys",
  });
});
