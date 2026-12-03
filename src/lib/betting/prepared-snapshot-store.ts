import "server-only";
import { gunzipSync } from "node:zlib";
import { request } from "node:https";
import { unstable_cache } from "next/cache";
import { isPreparedBettingSnapshot, type PreparedBettingSnapshot } from "./prepared-snapshot";

export const BETTING_SNAPSHOT_PATH = "betting/current.json.gz";
export const BETTING_SNAPSHOT_CACHE_TAG = "prepared-betting-snapshot";
export function bettingSnapshotBucket() {
  return process.env.BETTING_SNAPSHOT_BUCKET?.trim() || "shortside-cache";
}

// This module deliberately has no runtime import of the raw odds/model queries.
// Cache compressed data to stay below Next's 2 MB per-entry limit.
type ObjectReader = (url: URL, headers: Record<string, string>) => Promise<Buffer>;

const readStorageObject: ObjectReader = (url, headers) => new Promise((resolve, reject) => {
  // Match the existing summary reader's IPv4 transport; local IPv6 connections
  // to this Supabase project can stall until their timeout.
  const req = request(url, { family: 4, headers }, (response) => {
    if (response.statusCode !== 200) {
      response.resume();
      reject(new Error(`Prepared betting snapshot unavailable (${response.statusCode})`));
      return;
    }
    const chunks: Buffer[] = [];
    response.on("data", (chunk: Buffer) => chunks.push(chunk));
    response.on("error", reject);
    response.on("end", () => resolve(Buffer.concat(chunks)));
  });
  req.setTimeout(10_000, () => req.destroy(new Error("Betting snapshot download timed out")));
  req.on("error", reject);
  req.end();
});

export async function downloadBettingSnapshot(readObject: ObjectReader = readStorageObject): Promise<string> {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!origin || !key) throw new Error("Missing server-side snapshot storage configuration");
  const url = new URL(`/storage/v1/object/authenticated/${encodeURIComponent(bettingSnapshotBucket())}/${BETTING_SNAPSHOT_PATH}`, origin);
  const data = await readObject(url, { apikey: key, authorization: `Bearer ${key}` });
  return data.toString("base64");
}

const downloadCached = unstable_cache(() => downloadBettingSnapshot(), ["prepared-betting-snapshot-v1"], {
  revalidate: 60, tags: [BETTING_SNAPSHOT_CACHE_TAG],
});
let lastGood: { encoded: string; snapshot: PreparedBettingSnapshot } | null = null;

export async function readPreparedBettingSnapshot(): Promise<PreparedBettingSnapshot | null> {
  try {
    const encoded = await downloadCached();
    if (lastGood?.encoded === encoded) return lastGood.snapshot;
    const snapshot: unknown = JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString("utf8"));
    if (!isPreparedBettingSnapshot(snapshot)) throw new Error("Invalid prepared betting snapshot");
    lastGood = { encoded, snapshot };
    return snapshot;
  } catch (error) {
    console.warn("Unable to load prepared betting snapshot; retaining last successful data.", error);
    return lastGood?.snapshot ?? null;
  }
}
