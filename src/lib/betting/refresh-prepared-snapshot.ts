import "server-only";
import { gzipSync } from "node:zlib";
import { createServerSupabaseClient } from "@/lib/supabase/client";
import {
  fetchBettingOddsSnapshotFromSummary, fetchBettingPageSummaryFromSupabase,
  fetchPlayerImagesFromSupabase, fetchTeamLogosFromSupabase,
} from "@/lib/supabase/queries";
import { prepareBettingSnapshot, isPreparedBettingSnapshot } from "./prepared-snapshot";
import { BETTING_SNAPSHOT_PATH, bettingSnapshotBucket } from "./prepared-snapshot-store";

async function retryRead<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch {
    // One retry for transient upstream timeouts; never publish partial results.
    return load();
  }
}

// Only the scheduler/CLI imports this module. Never run it during page rendering.
export async function refreshPreparedBettingSnapshot() {
  const startedAt = Date.now();
  const client = createServerSupabaseClient();
  const bucket = await client.storage.getBucket(bettingSnapshotBucket());
  if (bucket.error || !bucket.data || bucket.data.public) throw new Error("A private betting snapshot bucket is required");
  const [odds, summary, images, logos] = await Promise.all([
    retryRead(() => fetchBettingOddsSnapshotFromSummary(10_000, { requireModels: true })), retryRead(fetchBettingPageSummaryFromSupabase),
    retryRead(fetchPlayerImagesFromSupabase), retryRead(fetchTeamLogosFromSupabase),
  ]);
  if (!summary.updatedAt) throw new Error("Betting page summary is missing; retaining the previous snapshot");
  const snapshot = prepareBettingSnapshot(odds, summary, images, logos);
  if (!isPreparedBettingSnapshot(snapshot)) throw new Error("Refusing to publish an invalid betting snapshot");
  const compressed = gzipSync(JSON.stringify(snapshot));
  if (compressed.length > 1_400_000) throw new Error("Betting snapshot exceeds the shared cache entry limit");
  const { error } = await client.storage.from(bettingSnapshotBucket()).upload(BETTING_SNAPSHOT_PATH, compressed, {
    upsert: true, contentType: "application/gzip", cacheControl: "0",
  });
  if (error) throw new Error(`Unable to publish betting snapshot: ${error.message}`);
  return { preparedAt: snapshot.preparedAt, sourceAt: odds.generatedAt, bytes: compressed.length, durationMs: Date.now() - startedAt };
}
