import { NextRequest, NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { isAccessibleSeason } from "@/lib/access/season-access";
import {
  fetchPlayerImages,
  fetchPlayerStats,
  fetchTeamStats,
} from "@/lib/supabase/queries";
import { isPublicStatsRequest, SHARED_DATA_CACHE } from "@/lib/data/cdn-cache";
import { resolvePlayerImage, slimPlayerImage } from "@/lib/data/player-image-resolve";
import {
  buildStatsTableCache,
  readStatsTableCache,
  selectPlayerStatsTableRows,
  selectTeamStatsTableRows,
} from "@/lib/data/stats-table-cache";
import type {
  PlayerStatsTableAggregateRow,
  PlayerStatsTableGroupBy,
  StatsTableApiResponse,
  TeamStatsTableAggregateRow,
  TeamStatsTableGroupBy,
} from "@/lib/data/stats-table-cache-types";

export const dynamic = "force-dynamic";

const PLAYER_GROUPS: PlayerStatsTableGroupBy[] = ["Player", "Year + Player", "Team + Player", "Position + Player"];
const TEAM_GROUPS: TeamStatsTableGroupBy[] = ["Team", "Year + Team"];

function currentBrisbaneYear(): string {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
  }).format(new Date());
}

function parseYears(value: string | null): string[] {
  return value
    ? value
        .split(",")
        .map((year) => year.trim())
        .filter(Boolean)
    : [];
}

function parseMinGames(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

async function allowedYearsForRequest(
  request: NextRequest,
  canAccessProSeason: boolean
): Promise<string[]> {
  const { userId } = await auth();
  const canAccessLoginSeason = Boolean(userId);
  const requestedYears = parseYears(request.nextUrl.searchParams.get("years"));
  return requestedYears.filter((year) =>
    isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason)
  );
}

export async function GET(request: NextRequest) {
  try {
    const startedAt = performance.now();
    const searchParams = request.nextUrl.searchParams;
    const dataset = searchParams.get("dataset");
    const requestedCompetition = searchParams.get("competition");
    const competition = requestedCompetition === "cup" || requestedCompetition === "international" || requestedCompetition === "origin"
      ? requestedCompetition
      : "nrl";
    // Public NRL seasons are the same for everyone: skip the account lookup and let the CDN cache them.
    const requestedYears = parseYears(searchParams.get("years"));
    const isPublic = isPublicStatsRequest(competition, requestedYears);
    let allowedYears = requestedYears;
    if (!isPublic) {
      const { userId } = await auth();
      const canAccessProSeason = await getServerProPlotAccess(userId);
      if (competition !== "nrl" && !canAccessProSeason) {
        return NextResponse.json({ error: "These competition stats require Pro or Premium access" }, { status: 403 });
      }
      allowedYears = await allowedYearsForRequest(request, canAccessProSeason);
    }
    const cacheHeaders: Record<string, string> = isPublic ? SHARED_DATA_CACHE : { "Cache-Control": "private, no-store" };
    const includesLiveSeason = allowedYears.includes(currentBrisbaneYear());

    if (allowedYears.length === 0) {
      return NextResponse.json({
        rows: [],
        updatedAt: null,
        source: "cache",
        filterOptions: { teams: ["All Teams"], positions: ["All Positions"] },
      });
    }

    const cached = includesLiveSeason ? null : await readStatsTableCache();
    const cacheCoversRequest = competition === "nrl" && cached
      ? allowedYears.every((year) => cached.years.includes(year))
      : false;
    const cache = cacheCoversRequest && cached
      ? cached
      : buildStatsTableCache(
          dataset === "player" ? await fetchPlayerStats(allowedYears, competition) : [],
          dataset === "team" ? await fetchTeamStats(allowedYears, competition) : []
        );
    const source = cacheCoversRequest ? "cache" : "fallback";

    if (dataset === "player") {
      const groupByParam = searchParams.get("groupBy") as PlayerStatsTableGroupBy | null;
      const groupBy = groupByParam && PLAYER_GROUPS.includes(groupByParam) ? groupByParam : "Player";
      const params = {
        years: allowedYears,
        groupBy,
        team: searchParams.get("team") ?? undefined,
        position: searchParams.get("position") ?? undefined,
        minGames: parseMinGames(searchParams.get("minGames")),
      };
      let result = selectPlayerStatsTableRows(cache, params);
      let responseSource: "cache" | "fallback" = source;

      if (cacheCoversRequest && result.rows.length === 0) {
        const freshCache = buildStatsTableCache(await fetchPlayerStats(allowedYears, competition), []);
        result = selectPlayerStatsTableRows(freshCache, params);
        responseSource = "fallback";
      }

      // Attach each player's image so the page needn't ship the whole image list.
      const images = await fetchPlayerImages();
      const response = NextResponse.json({
        ...result,
        rows: result.rows.map((row) => ({ ...row, imageRow: slimPlayerImage(resolvePlayerImage(row.name, null, images)) })),
        source: responseSource,
      } satisfies StatsTableApiResponse<PlayerStatsTableAggregateRow>, { headers: cacheHeaders });
      response.headers.set("x-stats-table-ms", String(Math.round(performance.now() - startedAt)));
      return response;
    }

    if (dataset === "team") {
      const groupByParam = searchParams.get("groupBy") as TeamStatsTableGroupBy | null;
      const groupBy = groupByParam && TEAM_GROUPS.includes(groupByParam) ? groupByParam : "Team";
      const params = {
        years: allowedYears,
        groupBy,
        team: searchParams.get("team") ?? undefined,
      };
      let result = selectTeamStatsTableRows(cache, params);
      let responseSource: "cache" | "fallback" = source;

      if (cacheCoversRequest && result.rows.length === 0) {
        const freshCache = buildStatsTableCache([], await fetchTeamStats(allowedYears, competition));
        result = selectTeamStatsTableRows(freshCache, params);
        responseSource = "fallback";
      }

      const response = NextResponse.json({
        ...result,
        source: responseSource,
      } satisfies StatsTableApiResponse<TeamStatsTableAggregateRow>, { headers: cacheHeaders });
      response.headers.set("x-stats-table-ms", String(Math.round(performance.now() - startedAt)));
      return response;
    }

    return NextResponse.json({ error: "Invalid dataset" }, { status: 400 });
  } catch (error) {
    console.error("Error fetching stats table:", error);
    return NextResponse.json({ error: "Failed to fetch stats table" }, { status: 500 });
  }
}
