import type { StatsUrlState } from "@/lib/site/stats-url";
import { auth } from "@clerk/nextjs/server";
import { fetchAvailableYears, fetchPlayerImages, fetchPlayerStats, fetchTeamLogos } from "@/lib/supabase/queries";
import { PlayerComparison } from "@/components/views/player-comparison";
import { imagesForPlayers } from "@/lib/data/compare";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { buildStatsTableCache, selectPlayerStatsTableRows } from "@/lib/data/stats-table-cache";
import { isPublicStatsRequest } from "@/lib/data/cdn-cache";

const DEFAULT_STATS_TABLE_YEAR = "2026";

function statsTableQueryKey(years: string[]): string {
  return new URLSearchParams({
    dataset: "player",
    years: years.join(","),
    groupBy: "Player",
    team: "All Teams",
    position: "All Positions",
    minGames: "1",
  }).toString();
}

function defaultRecentYears(years: string[], maxYears = 4): string[] {
  return years.slice(0, Math.min(maxYears, years.length));
}

export async function PlayersView({ state, comparisonMode = false }: { state: StatsUrlState; comparisonMode?: boolean }) {
  const { season } = state;
  const { userId } = await auth();
  const canAccessLoginSeason = Boolean(userId);
  const proAccessPromise = getServerProPlotAccess(userId);
  const availableYearsPromise = fetchAvailableYears();
  const cupAvailableYearsPromise = proAccessPromise.then((canAccess) =>
    canAccess ? fetchAvailableYears("cup") : Promise.resolve([])
  );
  const internationalAvailableYearsPromise = proAccessPromise.then((canAccess) =>
    canAccess ? fetchAvailableYears("international") : Promise.resolve([])
  );
  const originAvailableYearsPromise = proAccessPromise.then((canAccess) =>
    canAccess ? fetchAvailableYears("origin") : Promise.resolve([])
  );
  const playerImagesPromise = comparisonMode ? Promise.resolve([]) : fetchPlayerImages();
  const teamLogosPromise = fetchTeamLogos();
  const [canBypassPlotGate, availableYears] = await Promise.all([
    proAccessPromise,
    availableYearsPromise,
  ]);
  const competition = canBypassPlotGate ? state.competition : "nrl";
  const competitionYears = competition === "nrl" ? availableYears : await fetchAvailableYears(competition);
  const unlockedYears = competitionYears.filter((year) =>
    isAccessibleSeason(year, canAccessLoginSeason, "stats", canBypassPlotGate)
  );
  const yearPool = unlockedYears.length > 0 ? unlockedYears : competitionYears.slice(0, 1);
  const initialYears = season && season.split(",").every((year) => yearPool.includes(year))
    ? season.split(",")
    : yearPool.includes(DEFAULT_STATS_TABLE_YEAR)
    ? [DEFAULT_STATS_TABLE_YEAR]
    : defaultRecentYears(yearPool);
  // Only the NRL stats table is built here; Compare gets its numbers from /api/stats/compare.
  // Public seasons load the table from the CDN-cached /api/stats-table after first paint (like NBA).
  const embedTable = initialYears.length > 0 && !comparisonMode && competition === "nrl" && !isPublicStatsRequest(competition, initialYears);
  const initialDataPromise = embedTable
    ? fetchPlayerStats(initialYears, competition)
    : Promise.resolve([]);
  const [playerImages, teamLogos, initialData, cupAvailableYears, internationalAvailableYears, originAvailableYears] = await Promise.all([
    playerImagesPromise,
    teamLogosPromise,
    initialDataPromise,
    cupAvailableYearsPromise,
    internationalAvailableYearsPromise,
    originAvailableYearsPromise,
  ]);
  const initialStatsTable =
    embedTable
      ? {
          ...selectPlayerStatsTableRows(buildStatsTableCache(initialData, []), {
            years: initialYears,
            groupBy: "Player",
            team: "All Teams",
            position: "All Positions",
            minGames: 1,
          }),
          source: "fallback" as const,
        }
      : undefined;
  // Ship images only for players in the table (the full list is ~2,400 records).
  // /api/stats-table attaches each row's image, so only an embedded table needs images here.
  const tableImages = initialStatsTable ? imagesForPlayers(playerImages, initialStatsTable.rows.map((row) => row.name)) : [];

  return (
    <PlayerComparison
      initialCompetition={competition}
      initialSort={state.sort}
      initialSortDirection={state.dir}
      comparisonMode={comparisonMode}
      syncUrl
      // Compare is served by /api/stats/compare, keeping game rows out of the HTML.
      initialData={[]}
      initialStatsTable={comparisonMode || competition !== "nrl" ? undefined : initialStatsTable}
      initialStatsTableQueryKey={statsTableQueryKey(initialYears)}
      // Compare gets images for the players it shows from /api/stats/compare.
      playerImages={comparisonMode ? [] : tableImages}
      teamLogos={teamLogos}
      availableYears={availableYears}
      cupAvailableYears={cupAvailableYears}
      internationalAvailableYears={internationalAvailableYears.length > 0 ? internationalAvailableYears : ["2025"]}
      originAvailableYears={originAvailableYears.length > 0 ? originAvailableYears : ["2026"]}
      defaultYears={initialYears}
      initialCanAccessLoginSeason={canAccessLoginSeason}
      canBypassPlotGate={canBypassPlotGate}
      canAccessCup={canBypassPlotGate}
    />
  );
}
