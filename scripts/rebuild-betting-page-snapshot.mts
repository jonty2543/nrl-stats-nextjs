import nextEnv from "@next/env";
import { createServerSupabaseClient } from "../src/lib/supabase/client";
import { bettingSnapshotBucket } from "../src/lib/betting/prepared-snapshot-store";
import { refreshPreparedBettingSnapshot } from "../src/lib/betting/refresh-prepared-snapshot";

nextEnv.loadEnvConfig(process.cwd());
const client = createServerSupabaseClient();
const bucket = bettingSnapshotBucket();
const { data, error } = await client.storage.getBucket(bucket);
if (error) {
  if (!process.argv.includes("--create-bucket")) throw new Error(`Private snapshot bucket is unavailable. Create ${bucket} or run with --create-bucket.`);
  const result = await client.storage.createBucket(bucket, { public: false, allowedMimeTypes: ["application/gzip"] });
  if (result.error) throw new Error(`Unable to create private snapshot bucket: ${result.error.message}`);
} else if (data.public) {
  throw new Error("Betting snapshots must use a private bucket, not a public bucket.");
}
console.log(JSON.stringify({ ok: true, ...await refreshPreparedBettingSnapshot() }));
