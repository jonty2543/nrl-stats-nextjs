import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { fetchAvailableYears, fetchTeamStats } from "@/lib/supabase/queries";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { isPublicStatsRequest, SHARED_DATA_CACHE } from "@/lib/data/cdn-cache";

export async function GET(request: NextRequest) {
  try {
    const publicParams = request.nextUrl.searchParams;
    const publicYears = publicParams.get("years")?.split(",").map((year) => year.trim()).filter(Boolean) ?? null;
    const publicCompetition = publicParams.get("competition") ?? "nrl";
    // Seasons everyone can see: same answer for every viewer, served from the CDN.
    if (isPublicStatsRequest(publicCompetition, publicYears)) {
      return NextResponse.json(await fetchTeamStats(publicYears, "nrl"), { headers: SHARED_DATA_CACHE });
    }
    const { userId } = await auth();
    const canAccessLoginSeason = Boolean(userId);
    const canAccessProSeason = await getServerProPlotAccess(userId);
    const { searchParams } = request.nextUrl;
    const yearsParam = searchParams.get("years");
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
      ? requestedYears.filter((year) =>
          isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason)
        )
      : (await fetchAvailableYears(competition)).filter((year) =>
          isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason)
        );

    if (allowedYears.length === 0) {
      return NextResponse.json([]);
    }

    const data = await fetchTeamStats(allowedYears, competition);
    return NextResponse.json(data);
  } catch (error) {
    console.error("Error fetching team stats:", error);
    return NextResponse.json(
      { error: "Failed to fetch team stats" },
      { status: 500 }
    );
  }
}
