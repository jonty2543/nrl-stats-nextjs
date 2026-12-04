import assert from "node:assert/strict";
import test from "node:test";
import { resolveLegacyRedirect } from "./legacy-redirects";

const cases: Array<[string, string]> = [
  ["/dashboard", "/"],
  ["/dashboard/betting", "/betting"],
  ["/dashboard/players", "/stats"],
  ["/dashboard/stats-hub", "/stats?view=hub"],
  ["/dashboard/teams", "/stats?view=teams"],
  ["/dashboard/plots", "/stats?view=plots"],
  ["/dashboard/rankings", "/stats?view=rankings"],
  ["/dashboard/archetypes", "/stats?view=archetypes"],
  ["/dashboard/players/nathan-cleary", "/stats/player/nathan-cleary"],
  ["/dashboard/fantasy", "/fantasy"],
  ["/dashboard/fantasy/players", "/fantasy"],
  ["/dashboard/fantasy/draft", "/fantasy?view=draft"],
  ["/dashboard/fantasy/my-team", "/fantasy?view=my-team"],
  ["/dashboard/fantasy/analysis", "/fantasy?view=analysis"],
  ["/dashboard/fantasy/analytics", "/fantasy?view=analysis"],
  ["/dashboard/fantasy-analysis", "/fantasy?view=analysis"],
  ["/dashboard/fantasy-analytics", "/fantasy?view=analysis"],
  ["/dashboard/fantasy/payne-haas", "/fantasy/player/payne-haas"],
  ["/dashboard/lineups", "/matches"],
  ["/dashboard/billing", "/billing"],
  ["/dashboard/billing/return", "/billing/return"],
];

for (const [from, to] of cases) {
  test(`${from} redirects to ${to}`, () => {
    assert.equal(resolveLegacyRedirect(from), to);
  });
}

test("pages left out of the rebuild are not redirected", () => {
  assert.equal(resolveLegacyRedirect("/dashboard/ai"), null);
  assert.equal(resolveLegacyRedirect("/dashboard/articles"), null);
  assert.equal(resolveLegacyRedirect("/dashboard/articles/some-post"), null);
  assert.equal(resolveLegacyRedirect("/dashboard/about"), null);
});

test("new routes are not redirected", () => {
  assert.equal(resolveLegacyRedirect("/stats"), null);
  assert.equal(resolveLegacyRedirect("/dashboard/players/a/b"), null);
});
