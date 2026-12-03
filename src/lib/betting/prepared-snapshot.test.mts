import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync, gunzipSync } from "node:zlib";
import { prepareBettingSnapshot, isPreparedBettingSnapshot, bettingSnapshotIsStale } from "./prepared-snapshot";
import { authorizeBettingRefresh } from "./refresh-auth";
import { downloadBettingSnapshot } from "./prepared-snapshot-store";
import type { BettingOddsRow, BettingOddsSnapshot } from "./types";
import type { BettingPageSummary, PlayerImageRecord } from "@/lib/supabase/queries";

const now = "2026-10-22T10:00:00.000Z";
const odds: BettingOddsSnapshot = {
  h2h: [], line: [], margin: [], total: [], generatedAt: now,
  tryscorer: [{ date: "2026-10-23", result: "Test Player" } as BettingOddsRow],
};
const summary: BettingPageSummary = {
  id: "current", year: 2026, games: [], teamLogos: {}, playerTeamsByName: {},
  tryscorerFormByPlayer: {}, tryscorerLastFiveVsOpponentByMatch: {}, tryscorerKickoffsByMatch: {},
  lineupPlayersByMatch: { "2026-10-23|team|other": { players: ["Test Player"] }, "2026-05-01|old|match": { players: ["Other Player"] } },
  teamLastFiveByMatch: {}, updatedAt: now,
};

test("builds complete snapshots without altering odds or including historical context", () => {
  const images = [{ player: "Test Player" }, { player: "Other Player" }] as PlayerImageRecord[];
  const snapshot = prepareBettingSnapshot(odds, summary, images, {}, now);
  assert.equal(snapshot.odds, odds);
  assert.ok(isPreparedBettingSnapshot(snapshot));
  assert.deepEqual(snapshot.playerImages, [images[0]]);
  assert.deepEqual(Object.keys(snapshot.summary.lineupPlayersByMatch), ["2026-10-23|team|other"]);
  assert.equal(Object.keys(summary.lineupPlayersByMatch).length, 2);
});

test("rejects malformed stored snapshots", () => {
  for (const value of [null, {}, { version: 1 }, { version: 1, preparedAt: "invalid" }]) {
    assert.equal(isPreparedBettingSnapshot(value), false);
  }
});

test("marks stale source odds even when preparation succeeds recently", () => {
  const time = Date.parse(now);
  assert.equal(bettingSnapshotIsStale(now, now, time), false);
  assert.equal(bettingSnapshotIsStale(now, "2026-10-22T09:00:00Z", time), true);
  assert.equal(bettingSnapshotIsStale("2026-10-22T09:00:00Z", now, time), true);
  assert.equal(bettingSnapshotIsStale(now, "unknown", time), true);
});

test("refresh endpoint always requires the exact configured bearer secret", () => {
  const request = (authorization?: string) => new Request("https://example.com/api/admin/refresh-betting-snapshot", { headers: authorization ? { authorization } : {} });
  assert.equal(authorizeBettingRefresh(request(), undefined), false);
  assert.equal(authorizeBettingRefresh(request(), "secret"), false);
  assert.equal(authorizeBettingRefresh(request("Bearer wrong"), "secret"), false);
  assert.equal(authorizeBettingRefresh(request("Bearer secret"), "secret"), true);
});

test("request read downloads exactly one prepared object, not database tables", async (context) => {
  const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-not-a-real-key";
  const compressed = gzipSync(JSON.stringify(prepareBettingSnapshot(odds, summary, [], {}, now)));
  const urls: string[] = [];
  context.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected database request"); });
  try {
    const encoded = await downloadBettingSnapshot(async (url, headers) => {
      urls.push(String(url));
      assert.equal(headers.authorization, "Bearer test-only-not-a-real-key");
      return compressed;
    });
    assert.equal(urls.length, 1);
    assert.match(urls[0], /\/storage\/v1\/object\/.*betting\/current\.json\.gz/);
    assert.equal(urls.some((url) => url.includes("/rest/v1/")), false);
    assert.ok(isPreparedBettingSnapshot(JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString())));
  } finally {
    if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});
