export const STATS_VIEWS = ["players", "teams", "plots", "rankings", "archetypes"] as const;
export type StatsView = (typeof STATS_VIEWS)[number];

export const COMPETITIONS = ["nrl", "cup", "origin", "international"] as const;
export type Competition = (typeof COMPETITIONS)[number];

export type SortDirection = "asc" | "desc";

export interface StatsUrlState {
  view: StatsView;
  season: string | null;
  competition: Competition;
  sort: string | null;
  dir: SortDirection;
}

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

const TABLE_VIEWS: ReadonlySet<StatsView> = new Set(["players", "teams"]);
const SORT_KEY_PATTERN = /^[A-Za-z0-9_]{1,64}$/;

export const STATS_VIEW_LABELS: Record<StatsView, string> = {
  players: "Players",
  teams: "Teams",
  plots: "Plots",
  rankings: "Rankings",
  archetypes: "Archetypes",
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function oneOf<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return allowed.find((option) => option === value);
}

export function isTableView(view: StatsView): boolean {
  return TABLE_VIEWS.has(view);
}

export function parseStatsUrlState(params: SearchParamsRecord, seasons: readonly string[]): StatsUrlState {
  const view = oneOf(first(params.view), STATS_VIEWS) ?? "players";
  const season = first(params.season);
  const sort = first(params.sort);
  return {
    view,
    season: season && seasons.includes(season) ? season : null,
    competition: oneOf(first(params.competition), COMPETITIONS) ?? "nrl",
    sort: isTableView(view) && sort && SORT_KEY_PATTERN.test(sort) ? sort : null,
    dir: first(params.dir) === "asc" ? "asc" : "desc",
  };
}

export function statsHref(state: Partial<StatsUrlState>): string {
  const params = new URLSearchParams();
  if (state.view && state.view !== "players") params.set("view", state.view);
  if (state.season) params.set("season", state.season);
  if (state.competition && state.competition !== "nrl") params.set("competition", state.competition);
  if (state.sort) {
    params.set("sort", state.sort);
    if (state.dir === "asc") params.set("dir", "asc");
  }
  const query = params.toString();
  return query ? `/stats?${query}` : "/stats";
}
