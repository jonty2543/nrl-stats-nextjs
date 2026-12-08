import "server-only";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";

/**
 * Shared cache for large public stats datasets (whole seasons of rows).
 *
 * Next's Data Cache on Vercel skips any entry over 2 MB, and one NRL season is
 * about 10 MB of JSON, so a plain `unstable_cache` never stored it and every
 * visit re-read Supabase. Following shortside-nba, each dataset is gzipped and
 * stored as base64 parts that each fit under the limit, every entry carries the
 * `nrl-stats` tag so the refresh endpoint can clear it, and each server instance
 * keeps recent results in memory so repeat requests skip the Data Cache too.
 *
 * Public sports data only: never cache auth, user metadata or personalised data.
 */

export const STATS_CACHE_TAG = "nrl-stats";

// Base64 characters per stored part: comfortably under Vercel's 2 MB item limit.
const PART_SIZE = 1_500_000;
const MEMORY_ENTRIES = 24;

type Encoded = { id: string; data: string };
type Head = { id: string; parts: number; first: string };
type MemoryEntry = { value: Promise<unknown>; expiresAt: number };

const memory = new Map<string, MemoryEntry>();

function remember<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const existing = memory.get(key);
  if (existing && existing.expiresAt > now) return existing.value as Promise<T>;
  if (memory.size >= MEMORY_ENTRIES) memory.delete(memory.keys().next().value!);
  const entry: MemoryEntry = { value: Promise.resolve(), expiresAt: Infinity };
  entry.value = load().then(
    (value) => { entry.expiresAt = Date.now() + ttlMs; return value; },
    (error) => { if (memory.get(key) === entry) memory.delete(key); throw error; },
  );
  memory.set(key, entry);
  return entry.value as Promise<T>;
}

/** Clear this instance's in-memory copies (the refresh endpoint calls this). */
export function forgetLargeDataCache() {
  memory.clear();
}

export function encodeLargeData(value: unknown): Encoded {
  const data = gzipSync(JSON.stringify(value)).toString("base64");
  return { id: createHash("sha1").update(data).digest("hex").slice(0, 16), data };
}

export function decodeLargeData<T>(data: string): T {
  return JSON.parse(gunzipSync(Buffer.from(data, "base64")).toString("utf8")) as T;
}

export function splitParts(data: string, size = PART_SIZE): string[] {
  const parts: string[] = [];
  for (let offset = 0; offset < data.length; offset += size) parts.push(data.slice(offset, offset + size));
  return parts.length ? parts : [""];
}

/**
 * Load `load()` through the shared cache. `key` must identify the dataset
 * exactly (competition, season and a version suffix).
 */
export function cachedLargeData<T>(
  key: string[],
  load: () => Promise<T>,
  { revalidate }: { revalidate: number },
): Promise<T> {
  const memoryKey = key.join("|");
  return remember(memoryKey, revalidate * 1000, async () => {
    if (process.env.NODE_ENV !== "production") return load();

    // One database read per instance, shared by the head and every part.
    let encoded: Promise<Encoded> | null = null;
    const encode = () => (encoded ??= load().then(encodeLargeData));
    const options = { revalidate, tags: [STATS_CACHE_TAG] };

    const head = await unstable_cache(async (): Promise<Head> => {
      const { id, data } = await encode();
      const parts = splitParts(data);
      return { id, parts: parts.length, first: parts[0] };
    }, ["large-data", ...key, "head"], options)();

    if (head.parts === 1) return decodeLargeData<T>(head.first);

    const rest = await Promise.all(Array.from({ length: head.parts - 1 }, (_, index) => unstable_cache(async () => {
      const { id, data } = await encode();
      return { id, part: splitParts(data)[index + 1] ?? "" };
    }, ["large-data", ...key, head.id, String(index + 1)], options)()));

    // A part rebuilt from newer data than the head can't be stitched together:
    // use this instance's fresh read instead.
    if (rest.some((part) => part.id !== head.id)) return decodeLargeData<T>((await encode()).data);
    return decodeLargeData<T>(head.first + rest.map((part) => part.part).join(""));
  });
}
