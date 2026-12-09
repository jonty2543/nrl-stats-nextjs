import { isAccessibleSeason } from "@/lib/access/season-access";

// Public stats responses: the CDN serves them for 10 minutes, then keeps serving
// the previous copy for up to a day while it fetches a fresh one in the background.
export const SHARED_DATA_CACHE = { "Cache-Control": "public, max-age=0, s-maxage=600, stale-while-revalidate=86400" };

/** True when every viewer gets the same answer: NRL seasons open to signed-out visitors. */
export function isPublicStatsRequest(competition: string, years: string[] | null): years is string[] {
  return competition === "nrl"
    && Boolean(years?.length)
    && years!.every((year) => isAccessibleSeason(year, false, "stats", false));
}
