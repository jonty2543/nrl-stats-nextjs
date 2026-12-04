import { auth } from "@clerk/nextjs/server";
import { fetchAvailableYears, fetchTeamLogos, fetchTeamStats } from "@/lib/supabase/queries";
import { TeamComparison } from "@/components/views/team-comparison";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { isAccessibleSeason } from "@/lib/access/season-access";

function defaultRecentYears(years: string[], maxYears = 4): string[] {
  return years.slice(0, Math.min(maxYears, years.length));
}

export async function TeamsView({ season }: { season: string | null }) {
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
  const unlockedYears = availableYears.filter((year) =>
    isAccessibleSeason(year, canAccessLoginSeason, "stats", canBypassPlotGate)
  );
  const yearPool = unlockedYears.length > 0 ? unlockedYears : availableYears.slice(0, 1);
  const initialYears = season && yearPool.includes(season) ? [season] : defaultRecentYears(yearPool);
  const initialData = initialYears.length > 0 ? await fetchTeamStats(initialYears) : [];

  return (
    <TeamComparison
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
