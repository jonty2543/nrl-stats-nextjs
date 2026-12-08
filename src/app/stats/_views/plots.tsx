import type { StatsUrlState } from "@/lib/site/stats-url";
import { auth } from "@clerk/nextjs/server";
import { PlotsDashboard } from "@/components/views/plots-dashboard";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { canonicalPlayerName } from "@/lib/data/player-attack";
import { normalisePlayerImageUrl } from "@/lib/data/player-images";
import { fetchAvailableYears, fetchPlayerImages, fetchPlayerStats, fetchTeamLogos, type PlayerImageRecord } from "@/lib/supabase/queries";

function normalisePlayerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function buildPlayerFaceImages(rows: PlayerImageRecord[]): Record<string, string> {
  const faces: Record<string, string> = {};
  for (const row of [...rows].sort((left, right) => (right.last_seen_match_date ?? "").localeCompare(left.last_seen_match_date ?? ""))) {
    const key = normalisePlayerName(canonicalPlayerName(row.player));
    const source = row.cached_head_image ?? row.head_image ?? row.cached_body_image ?? row.body_image;
    if (key && source && !faces[key]) faces[key] = normalisePlayerImageUrl(source);
  }
  return faces;
}

async function withOptionalContextTimeout<T>(label: string, promise: Promise<T>, fallback: T, timeoutMs = 1200): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timeout = setTimeout(() => {
          console.warn(`Timed out loading ${label}; rendering plots without it.`);
          resolve(fallback);
        }, timeoutMs);
      }),
    ]);
  } catch (error) {
    console.warn(`Unable to load ${label}; rendering plots without it.`, error);
    return fallback;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function PlotsView({ state }: { state: StatsUrlState }) {
  const { userId } = await auth();
  const canAccessLoginSeason = Boolean(userId);
  const proAccessPromise = getServerProPlotAccess(userId);
  const availableYearsPromise = fetchAvailableYears();
  const cupAvailableYearsPromise = proAccessPromise.then((canAccess) =>
    canAccess
      ? withOptionalContextTimeout("Cup plot seasons", fetchAvailableYears("cup"), [])
      : Promise.resolve([])
  );
  const internationalAvailableYearsPromise = proAccessPromise.then((canAccess) =>
    canAccess
      ? fetchAvailableYears("international")
      : Promise.resolve([])
  );
  const originAvailableYearsPromise = proAccessPromise.then((canAccess) =>
    canAccess
      ? withOptionalContextTimeout("Origin plot seasons", fetchAvailableYears("origin"), ["2026"])
      : Promise.resolve([])
  );
  const teamLogosPromise = withOptionalContextTimeout("plot team logos", fetchTeamLogos(), {});
  const playerImagesPromise = withOptionalContextTimeout("plot player images", fetchPlayerImages(), []);
  const [canAccessProSeason, availableYears] = await Promise.all([proAccessPromise, availableYearsPromise]);
  const competition = canAccessProSeason ? state.competition : "nrl";
  const competitionYears = competition === "nrl" ? availableYears : await fetchAvailableYears(competition);
  const unlockedYears = competitionYears.filter((year) =>
    isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason)
  );
  const yearOptions = unlockedYears.length > 0 ? unlockedYears : competitionYears.slice(0, 1);
  const defaultYears = ["2026"].filter((year) => yearOptions.includes(year)).join(",");
  const initialYear = state.season?.split(",").filter((year) => yearOptions.includes(year)).join(",") || defaultYears || yearOptions[0] || "";
  const initialPlayerDataPromise = initialYear ? fetchPlayerStats(initialYear.split(","), competition) : Promise.resolve([]);
  const [teamLogos, playerImages, initialPlayerData, cupAvailableYears, internationalAvailableYears, originAvailableYears] = await Promise.all([
    teamLogosPromise,
    playerImagesPromise,
    initialPlayerDataPromise,
    cupAvailableYearsPromise,
    internationalAvailableYearsPromise,
    originAvailableYearsPromise,
  ]);
  const internationalYearOptions = internationalAvailableYears;
  const originYearOptions = canAccessProSeason && originAvailableYears.length === 0 ? ["2026"] : originAvailableYears;

  return <PlotsDashboard syncUrl initialCompetition={competition} initialPlayerData={initialPlayerData} availableYears={availableYears.filter((year) => isAccessibleSeason(year, canAccessLoginSeason, "stats", canAccessProSeason))} cupAvailableYears={cupAvailableYears} internationalAvailableYears={internationalYearOptions} originAvailableYears={originYearOptions} initialYear={initialYear} teamLogos={teamLogos} playerFaceImages={buildPlayerFaceImages(playerImages)} canAccessModelPlots={canAccessProSeason} canAccessCup={canAccessProSeason} />;
}
