import assert from "node:assert/strict";
import test from "node:test";
import { createBettingPreview } from "./preview-data";

const now = new Date("2026-12-04T03:00:00Z");

test("the betting preview includes priced examples for every market", () => {
  const { snapshot } = createBettingPreview(now);
  for (const key of ["h2h", "line", "margin", "total", "tryscorer"] as const) {
    assert.ok(snapshot[key].length > 0, `${key} must have preview data`);
    for (const row of snapshot[key]) {
      assert.ok(row.bestPrice != null && row.bestPrice > 1);
      assert.equal(row.bestBookie, "Pointsbet");
      assert.equal(row.bestPrice, row.Pointsbet);
      assert.ok(row.model != null && row.model > 0 && row.model < 100);
    }
  }
  assert.deepEqual([...new Set([...snapshot.h2h, ...snapshot.line, ...snapshot.margin, ...snapshot.total, ...snapshot.tryscorer].map((row) => row.market))].sort(), ["H2H", "Line", "Margin", "Total", "Tryscorer"]);
});

test("sample matches remain upcoming across the Brisbane year boundary", () => {
  const preview = createBettingPreview(new Date("2026-12-31T23:30:00Z"));
  assert.equal(preview.displayTodayIso, "2027-01-01");
  assert.deepEqual([...new Set(preview.snapshot.h2h.map((row) => row.date))], ["2027-01-02", "2027-01-03"]);
});

test("line, total and multi-try selections have values for their market controls", () => {
  const { snapshot, tryscorerKickoffsByMatch } = createBettingPreview(now);
  assert.ok(snapshot.line.some((row) => row.value === -4.5));
  assert.ok(snapshot.line.some((row) => row.value === 4.5));
  assert.ok(snapshot.total.some((row) => row.result === "Over" && row.value === 40.5));
  assert.ok(snapshot.total.some((row) => row.result === "Under" && row.value === 40.5));
  assert.ok(snapshot.tryscorer.some((row) => row.value === 1));
  assert.ok(snapshot.tryscorer.some((row) => row.value === 2));
  assert.equal(tryscorerKickoffsByMatch["2026-12-05|broncos|panthers"], "2026-12-05T08:00:00.000Z");
});
