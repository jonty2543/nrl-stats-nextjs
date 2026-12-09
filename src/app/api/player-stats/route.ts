import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { fetchAvailableYears, fetchFantasyPlayerStatsForYears, fetchPlayerStats, fetchPlayerStatsFromSupabase } from "@/lib/supabase/queries";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { selectTeamShareSourceRows } from "@/lib/data/receipt-share";
import { isPublicStatsRequest, SHARED_DATA_CACHE } from "@/lib/data/cdn-cache";

function parseYears(value: string | null): string[] | null {
  return value ? value.split(",").map((year) => year.trim()).filter(Boolean) : null;
}

function parseCompetition(value: string | null) {
  return value === "cup" || value === "international" || value === "origin" ? value : "nrl";
}

export async function GET(request: NextRequest) {
  try {
    const startedAt = performance.now();
    const publicParams = request.nextUrl.searchParams;
    const publicYears = parseYears(publicParams.get("years"));
    // Seasons everyone can see get the same answer for every viewer, so skip the
    // account lookup and let the CDN serve them.
    if (
      !publicParams.has("player") && !publicParams.has("context") && publicParams.get("fresh") !== "1"
      && isPublicStatsRequest(parseCompetition(publicParams.get("competition")), publicYears)
    ) {
      const rows = await fetchPlayerStats(publicYears, "nrl");
      const responseData = publicParams.get("scope") === "team-share" ? selectTeamShareSourceRows(rows) : rows;
      return NextResponse.json(responseData, {
        headers: { ...SHARED_DATA_CACHE, "x-player-stats-ms": String(Math.round(performance.now() - startedAt)) },
      });
    }
    const { userId } = await auth();
    const canAccessLoginSeason = Boolean(userId);
    const canAccessProSeason = await getServerProPlotAccess(userId);
    const accessResolvedAt = performance.now();
    const { searchParams } = request.nextUrl;
    const yearsParam = searchParams.get("years");
    const playerParam = searchParams.get("player")?.trim();
    const isFantasyContext = searchParams.get("context") === "fantasy";
    const isTeamShareContext = searchParams.get("scope") === "team-share";
    const fresh = searchParams.get("fresh") === "1";
    const requestedCompetition = searchParams.get("competition");
    const competition = requestedCompetition === "cup" || requestedCompetition === "international" || requestedCompetition === "origin"
      ? requestedCompetition
      : "nrl";
    if (competition !== "nrl" && !canAccessProSeason) {
      return NextResponse.json({ error: "These competition stats require Pro or Premium access" }, { status: 403 });
    }
    const requestedYears = yearsParam
      ? yearsParam
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean)
      : null;

    const allowedYears = requestedYears
      ? isFantasyContext
        ? requestedYears
        : requestedYears.filter((year) =>
            isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason)
          )
      : isFantasyContext
        ? await fetchAvailableYears(competition)
        : (await fetchAvailableYears(competition)).filter((year) =>
            isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason)
          );

    if (allowedYears.length === 0) {
      return NextResponse.json([]);
    }

    const data = playerParam
      ? await fetchFantasyPlayerStatsForYears(playerParam, allowedYears)
      : fresh
        ? await fetchPlayerStatsFromSupabase(allowedYears, competition)
        : await fetchPlayerStats(allowedYears, competition);
    const responseData = isTeamShareContext ? selectTeamShareSourceRows(data) : data;
    const dataResolvedAt = performance.now();
    const response = NextResponse.json(responseData);
    response.headers.set("x-player-stats-mode", playerParam ? "player" : isTeamShareContext ? "team-share" : "bulk");
    response.headers.set("x-player-stats-count", String(responseData.length));
    response.headers.set("x-player-stats-access-ms", String(Math.round(accessResolvedAt - startedAt)));
    response.headers.set("x-player-stats-data-ms", String(Math.round(dataResolvedAt - accessResolvedAt)));
    response.headers.set("x-player-stats-ms", String(Math.round(dataResolvedAt - startedAt)));
    return response;
  } catch (error) {
    console.error("Error fetching player stats:", error);
    return NextResponse.json(
      { error: "Failed to fetch player stats" },
      { status: 500 }
    );
  }
}
