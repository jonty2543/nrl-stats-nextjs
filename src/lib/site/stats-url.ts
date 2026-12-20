import { PLAYER_STATS, TEAM_STATS } from "@/lib/data/constants";

export const STATS_VIEWS = ["plots", "archetypes", "players", "teams", "compare", "rankings", "hub"] as const;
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

const TABLE_VIEWS: ReadonlySet<StatsView> = new Set(["players", "teams", "rankings"]);
const PLAYER_SORT_KEYS = new Set(["year", "name", "team", "position", "games", ...PLAYER_STATS.map((stat) => `stat:${stat}`), "stat:Goals", "stat:Field Goals"]);
const TEAM_SORT_KEYS = new Set(["year", "team", "games", ...TEAM_STATS.map((stat) => `stat:${stat}`)]);

export const STATS_VIEW_LABELS: Record<StatsView, string> = {
  players: "Players",
  teams: "Teams",
  compare: "Compare",
  hub: "Hub",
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
  const view = oneOf(first(params.view), STATS_VIEWS) ?? "plots";
  const season = first(params.season);
  const requestedSort = first(params.sort);
  const sortKeys = view === "rankings" ? new Set([...PLAYER_SORT_KEYS, ...TEAM_SORT_KEYS]) : view === "players" ? PLAYER_SORT_KEYS : TEAM_SORT_KEYS;
  const sort = isTableView(view) && requestedSort && sortKeys.has(requestedSort) ? requestedSort : null;
  return {
    view,
    season: season && season.split(",").every((year) => seasons.includes(year)) ? season : null,
    competition: oneOf(first(params.competition), COMPETITIONS) ?? "nrl",
    sort,
    dir: sort && first(params.dir) === "asc" ? "asc" : "desc",
  };
}

export function statsHref(state: Partial<StatsUrlState>): string {
  const params = new URLSearchParams();
  if (state.view && state.view !== "plots") params.set("view", state.view);
  if (state.season) params.set("season", state.season);
  if (state.competition && state.competition !== "nrl") params.set("competition", state.competition);
  if (state.sort && isTableView(state.view ?? "plots")) {
    params.set("sort", state.sort);
    if (state.dir === "asc") params.set("dir", "asc");
  }
  const query = params.toString();
  return query ? `/stats?${query}` : "/stats";
}
