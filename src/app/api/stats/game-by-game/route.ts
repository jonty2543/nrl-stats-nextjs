import { NextRequest, NextResponse } from "next/server";
import { parseStatsCompetition, statsReadAccess } from "@/lib/access/stats-read-access";
import { buildGameByGame, parseGameByGameQuery } from "@/lib/data/round-by-round";
import { fetchPlayerStats, fetchTeamStats } from "@/lib/supabase/queries";

// The Game by game list, worked out from cached game rows; the browser gets only
// the series it draws (like NBA's /api/stats/game-by-game).
export async function GET(request: NextRequest) {
  const options = parseGameByGameQuery(request.nextUrl.searchParams);
  const competition = parseStatsCompetition(request.nextUrl.searchParams.get("competition"));
  if (!options || !competition) return NextResponse.json({ error: "Invalid game by game request." }, { status: 400 });
  const access = await statsReadAccess(competition, options.years);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const rows = options.entity === "Players"
      ? await fetchPlayerStats(options.years, competition)
      : await fetchTeamStats(options.years, competition);
    return NextResponse.json(buildGameByGame(rows, options), { headers: access.headers });
  } catch (error) {
    console.error("Unable to build game by game", error);
    return NextResponse.json({ error: "Game by game is temporarily unavailable. Please retry." }, { status: 502 });
  }
}
