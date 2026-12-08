import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { authorizeBettingRefresh } from "@/lib/betting/refresh-auth";
import { forgetLargeDataCache, STATS_CACHE_TAG } from "@/lib/data/large-data-cache";
import { fetchAvailableYears, fetchPlayerStats, fetchTeamStats } from "@/lib/supabase/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Hourly (and after a stats pipeline run): mark cached stats stale, then read the
// latest season so it rebuilds now rather than on a visitor's request. Visitors
// keep getting the previous data until the rebuilt version is stored.
export async function GET(request: Request) {
  if (!authorizeBettingRefresh(request, process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  revalidateTag(STATS_CACHE_TAG, "max");
  forgetLargeDataCache();
  const years = (await fetchAvailableYears("nrl").catch(() => [])).slice(0, 1);
  const warmed = await Promise.allSettled([fetchPlayerStats(years, "nrl"), fetchTeamStats(years, "nrl")]);
  return NextResponse.json({
    refreshed: true,
    tag: STATS_CACHE_TAG,
    warmed: { years, playerStats: warmed[0].status === "fulfilled", teamStats: warmed[1].status === "fulfilled" },
    refreshedAt: new Date().toISOString(),
  }, { headers: { "Cache-Control": "no-store" } });
}
