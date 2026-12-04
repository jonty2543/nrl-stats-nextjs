import type { StatsUrlState } from "@/lib/site/stats-url";
import { auth } from "@clerk/nextjs/server";
import { fetchAvailableYears, fetchTeamLogos, fetchTeamStats } from "@/lib/supabase/queries";
import { TeamComparison } from "@/components/views/team-comparison";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { isAccessibleSeason } from "@/lib/access/season-access";

function defaultRecentYears(years: string[], maxYears = 4): string[] {
  return years.slice(0, Math.min(maxYears, years.length));
}

export async function TeamsView({ state, comparisonMode = false }: { state: StatsUrlState; comparisonMode?: boolean }) {
  const { season } = state;
  const { userId } = await auth();
  const canAccessLoginSeason = Boolean(userId);
  const canBypassPlotGate = await getServerProPlotAccess(userId);
  const cupAvailableYearsPromise = canBypassPlotGate ? fetchAvailableYears("cup") : Promise.resolve([]);
  const internationalAvailableYearsPromise = canBypassPlotGate ? fetchAvailableYears("international") : Promise.resolve([]);
  const originAvailableYearsPromise = canBypassPlotGate ? fetchAvailableYears("origin") : Promise.resolve([]);
  const [availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, teamLogos] = await Promise.all([
    fetchAvailableYears(),
    cupAvailableYearsPromise,
    internationalAvailableYearsPromise,
    originAvailableYearsPromise,
    fetchTeamLogos(),
  ]);
  const competition = canBypassPlotGate ? state.competition : "nrl";
  const competitionYears = competition === "cup" ? cupAvailableYears : competition === "origin" ? originAvailableYears : competition === "international" ? internationalAvailableYears : availableYears;
  const unlockedYears = competitionYears.filter((year) =>
    isAccessibleSeason(year, canAccessLoginSeason, "stats", canBypassPlotGate)
  );
  const yearPool = unlockedYears.length > 0 ? unlockedYears : competitionYears.slice(0, 1);
  const initialYears = season && season.split(",").every((year) => yearPool.includes(year)) ? season.split(",") : defaultRecentYears(yearPool);
  const initialData = initialYears.length > 0 ? await fetchTeamStats(initialYears, competition) : [];

  return (
    <TeamComparison
      initialCompetition={competition}
      initialSort={state.sort}
      initialSortDirection={state.dir}
      comparisonMode={comparisonMode}
      syncUrl
      initialData={initialData}
      availableYears={availableYears}
      cupAvailableYears={cupAvailableYears}
      internationalAvailableYears={internationalAvailableYears.length > 0 ? internationalAvailableYears : ["2025"]}
      originAvailableYears={originAvailableYears.length > 0 ? originAvailableYears : ["2026"]}
      defaultYears={initialYears}
      teamLogos={teamLogos}
      canBypassPlotGate={canBypassPlotGate}
      canAccessCup={canBypassPlotGate}
    />
  );
}
