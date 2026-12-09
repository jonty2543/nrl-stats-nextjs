import { NextRequest, NextResponse } from "next/server";
import { parseStatsCompetition, statsReadAccess } from "@/lib/access/stats-read-access";
import { buildCompareResult, parseCompareQuery } from "@/lib/data/compare";
import { fetchPlayerImages, fetchPlayerStats } from "@/lib/supabase/queries";

// Compare view: option lists, teammates and percentiles from cached season rows, plus game rows
// for only the selected players (like NBA's /api/stats routes).
export async function GET(request: NextRequest) {
  const parsed = parseCompareQuery(request.nextUrl.searchParams);
  const competition = parseStatsCompetition(request.nextUrl.searchParams.get("competition"));
  if (!parsed || !competition) return NextResponse.json({ error: "Invalid compare request." }, { status: 400 });
  const access = await statsReadAccess(competition, parsed.years);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const [rows, images] = await Promise.all([fetchPlayerStats(parsed.years, competition), fetchPlayerImages()]);
    return NextResponse.json(buildCompareResult(rows, { ...parsed, competition }, images), { headers: access.headers });
  } catch (error) {
    console.error("Unable to build compare data", error);
    return NextResponse.json({ error: "Compare is temporarily unavailable. Please retry." }, { status: 502 });
  }
}
