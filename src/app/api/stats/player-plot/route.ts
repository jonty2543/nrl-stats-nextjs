import { NextRequest, NextResponse } from "next/server";
import { statsReadAccess } from "@/lib/access/stats-read-access";
import { buildPlayerPlotResult, needsTeamRows, parsePlayerPlotQuery } from "@/lib/data/player-plot-points";
import { fetchPlayerStats, fetchTeamStats } from "@/lib/supabase/queries";

// Chart-ready points for the Players plots, worked out here from the cached game
// rows so the browser never downloads a season of them. Public NRL seasons are
// cached by the CDN; login- and Pro-only ones are checked per viewer and not stored.
export async function GET(request: NextRequest) {
  const plot = parsePlayerPlotQuery(request.nextUrl.searchParams);
  if (!plot) return NextResponse.json({ error: "Invalid plot request." }, { status: 400 });
  const access = await statsReadAccess(plot.competition, [plot.year]);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const startedAt = performance.now();
    const [playerRows, teamRows] = await Promise.all([
      fetchPlayerStats([plot.year], plot.competition),
      needsTeamRows(plot) ? fetchTeamStats([plot.year], plot.competition) : Promise.resolve([]),
    ]);
    const result = buildPlayerPlotResult(playerRows, plot, teamRows);
    return NextResponse.json(result, {
      headers: { ...access.headers, "x-player-plot-ms": String(Math.round(performance.now() - startedAt)) },
    });
  } catch (error) {
    console.error("Unable to build player plot", error);
    return NextResponse.json({ error: "Player plot is temporarily unavailable. Please retry." }, { status: 502 });
  }
}
