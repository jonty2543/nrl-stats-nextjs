import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { authorizeBettingRefresh } from "@/lib/betting/refresh-auth";
import { refreshPreparedBettingSnapshot } from "@/lib/betting/refresh-prepared-snapshot";
import { BETTING_SNAPSHOT_CACHE_TAG, readPreparedBettingSnapshot } from "@/lib/betting/prepared-snapshot-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(request: Request) {
  if (!authorizeBettingRefresh(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await refreshPreparedBettingSnapshot();
    try {
      revalidateTag(BETTING_SNAPSHOT_CACHE_TAG, { expire: 0 });
      // Populate the shared Next cache here, not on the next visitor's request.
      await readPreparedBettingSnapshot();
    } catch (error) {
      console.warn("Snapshot published; cache will refresh on its 60-second TTL.", error);
    }
    return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Betting snapshot refresh failed; previous snapshot retained.", error);
    return NextResponse.json({ error: "Refresh failed; previous snapshot retained" }, { status: 500 });
  }
}

export const POST = GET;
