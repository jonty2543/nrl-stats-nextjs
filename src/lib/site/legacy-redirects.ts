/**
 * Old `/dashboard/*` URLs and where they now live. Used by `next.config.ts`
 * as permanent redirects; order matters (specific paths before `:slug`).
 * Query strings are carried over by Next.js.
 */
export const LEGACY_REDIRECTS: ReadonlyArray<{ source: string; destination: string }> = [
  { source: "/dashboard", destination: "/" },
  { source: "/dashboard/betting", destination: "/betting" },
  { source: "/dashboard/players", destination: "/stats" },
  { source: "/dashboard/stats-hub", destination: "/stats?view=hub" },
  { source: "/dashboard/teams", destination: "/stats?view=teams" },
  { source: "/dashboard/plots", destination: "/stats?view=plots" },
  { source: "/dashboard/rankings", destination: "/stats?view=rankings" },
  { source: "/dashboard/archetypes", destination: "/stats?view=archetypes" },
  { source: "/dashboard/players/:slug", destination: "/stats/player/:slug" },
  { source: "/dashboard/fantasy", destination: "/fantasy" },
  { source: "/dashboard/fantasy/players", destination: "/fantasy" },
  { source: "/dashboard/fantasy/draft", destination: "/fantasy?view=draft" },
  { source: "/dashboard/fantasy/my-team", destination: "/fantasy?view=my-team" },
  { source: "/dashboard/fantasy/analysis", destination: "/fantasy?view=analysis" },
  { source: "/dashboard/fantasy/analytics", destination: "/fantasy?view=analysis" },
  { source: "/dashboard/fantasy-analysis", destination: "/fantasy?view=analysis" },
  { source: "/dashboard/fantasy-analytics", destination: "/fantasy?view=analysis" },
  { source: "/dashboard/fantasy/:slug", destination: "/fantasy/player/:slug" },
  { source: "/dashboard/lineups", destination: "/matches" },
  { source: "/dashboard/billing", destination: "/billing" },
  { source: "/dashboard/billing/return", destination: "/billing/return" },
];

function match(source: string, pathname: string): Record<string, string> | null {
  const sourceParts = source.split("/");
  const pathParts = pathname.replace(/\/+$/, "").split("/");
  if (sourceParts.length !== pathParts.length) return null;
  const params: Record<string, string> = {};
  for (let index = 0; index < sourceParts.length; index += 1) {
    const part = sourceParts[index];
    if (part.startsWith(":")) {
      if (!pathParts[index]) return null;
      params[part.slice(1)] = pathParts[index];
    } else if (part !== pathParts[index]) {
      return null;
    }
  }
  return params;
}

export function resolveLegacyRedirect(pathname: string): string | null {
  for (const { source, destination } of LEGACY_REDIRECTS) {
    const params = match(source, pathname);
    if (params) {
      return destination.replace(/:([a-z]+)/g, (_, name: string) => params[name] ?? "");
    }
  }
  return null;
}
