import { NextRequest, NextResponse } from "next/server";
import { isPublicStatsRequest, SHARED_DATA_CACHE } from "@/lib/data/cdn-cache";
import { buildPlayerPlotResult, parsePlayerPlotQuery } from "@/lib/data/player-plot-points";
import { fetchPlayerStats } from "@/lib/supabase/queries";

// Chart-ready points for the Players plots, worked out here from the cached game
// rows so the browser never downloads a season of them. Public NRL seasons only,
// so every viewer gets the same answer and the CDN can serve it.
export async function GET(request: NextRequest) {
  const plot = parsePlayerPlotQuery(request.nextUrl.searchParams);
  if (!plot || !isPublicStatsRequest("nrl", [plot.year])) {
    return NextResponse.json({ error: "Invalid or non-public plot request." }, { status: 400 });
  }
  try {
    const startedAt = performance.now();
    const result = buildPlayerPlotResult(await fetchPlayerStats([plot.year], "nrl"), plot);
    return NextResponse.json(result, {
      headers: { ...SHARED_DATA_CACHE, "x-player-plot-ms": String(Math.round(performance.now() - startedAt)) },
    });
  } catch (error) {
    console.error("Unable to build player plot", error);
    return NextResponse.json({ error: "Player plot is temporarily unavailable. Please retry." }, { status: 502 });
  }
}
