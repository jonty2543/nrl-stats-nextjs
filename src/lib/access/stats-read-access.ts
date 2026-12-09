import "server-only";

import { auth } from "@clerk/nextjs/server";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { isPublicStatsRequest, SHARED_DATA_CACHE } from "@/lib/data/cdn-cache";

export type StatsCompetition = "nrl" | "cup" | "international" | "origin";

export function parseStatsCompetition(value: string | null): StatsCompetition | null {
  if (value === null || value === "" || value === "nrl") return "nrl";
  return value === "cup" || value === "international" || value === "origin" ? value : null;
}

type StatsReadAccess =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; status: number; error: string };

/**
 * Who may read these seasons, and how the answer may be cached. Seasons open to
 * everyone go to the CDN without an account lookup; anything gated by login or
 * plan is checked per viewer and never stored in a shared cache.
 */
export async function statsReadAccess(competition: StatsCompetition, years: string[]): Promise<StatsReadAccess> {
  if (isPublicStatsRequest(competition, [...years])) return { ok: true, headers: SHARED_DATA_CACHE };
  const { userId } = await auth();
  const canAccessProSeason = await getServerProPlotAccess(userId);
  if (competition !== "nrl" && !canAccessProSeason) {
    return { ok: false, status: 403, error: "These competition stats require Pro or Premium access" };
  }
  if (!years.every((year) => isAccessibleSeason(year, Boolean(userId), "stats", canAccessProSeason))) {
    return { ok: false, status: 403, error: "This season requires a login or Pro access" };
  }
  return { ok: true, headers: { "Cache-Control": "private, no-store" } };
}
