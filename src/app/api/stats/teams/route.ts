import { NextRequest, NextResponse } from "next/server";
import { parseStatsCompetition, statsReadAccess } from "@/lib/access/stats-read-access";
import { buildTeamCompare, buildTeamTable, parseTeamQuery } from "@/lib/data/team-stats-view";
import { fetchTeamStats } from "@/lib/supabase/queries";

// Teams view: the stats table or a two-team comparison, worked out from cached team game rows
// (like NBA's /api/stats/teams), so the browser never downloads whole seasons.
export async function GET(request: NextRequest) {
  const parsed = parseTeamQuery(request.nextUrl.searchParams);
  const competition = parseStatsCompetition(request.nextUrl.searchParams.get("competition"));
  if (!parsed || !competition) return NextResponse.json({ error: "Invalid teams request." }, { status: 400 });
  const years = parsed.mode === "compare"
    ? [...new Set([...parsed.request.years, ...parsed.request.historyYears])]
    : parsed.request.years;
  const access = await statsReadAccess(competition, years);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const rows = await fetchTeamStats(years, competition);
    const result = parsed.mode === "table"
      ? buildTeamTable(rows, { ...parsed.request, competition })
      : buildTeamCompare(rows, { ...parsed.request, competition });
    return NextResponse.json(result, { headers: access.headers });
  } catch (error) {
    console.error("Unable to build team stats", error);
    return NextResponse.json({ error: "Team stats are temporarily unavailable. Please retry." }, { status: 502 });
  }
}
