import { NextRequest, NextResponse } from "next/server";
import { parseStatsCompetition, statsReadAccess } from "@/lib/access/stats-read-access";
import { buildHeatmapTable } from "@/lib/charts/heatmap-layout";
import { parseHeatmapQuery } from "@/lib/charts/heatmap-query";
import { fetchPlayerStats } from "@/lib/supabase/queries";

// The team position heatmap table, built from cached game rows (like NBA's /api/stats/heatmap).
export async function GET(request: NextRequest) {
  const options = parseHeatmapQuery(request.nextUrl.searchParams);
  const competition = parseStatsCompetition(request.nextUrl.searchParams.get("competition"));
  if (!options || !competition) return NextResponse.json({ error: "Invalid heatmap request." }, { status: 400 });
  const access = await statsReadAccess(competition, [options.year]);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const { year, ...tableOptions } = options;
    return NextResponse.json(buildHeatmapTable(await fetchPlayerStats([year], competition), tableOptions), { headers: access.headers });
  } catch (error) {
    console.error("Unable to build heatmap", error);
    return NextResponse.json({ error: "Heatmap is temporarily unavailable. Please retry." }, { status: 502 });
  }
}
