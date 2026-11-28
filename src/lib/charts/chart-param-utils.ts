import { isAccessibleSeason } from "@/lib/access/season-access";
import type { PlayerGameWindow } from "@/lib/data/player-attack";
import { CURRENT_GAME_WINDOW_YEAR } from "@/lib/plots/plots-model";

export { CURRENT_GAME_WINDOW_YEAR };
import { fetchAvailableYears, type StatsCompetition } from "@/lib/supabase/queries";
import type { CardSize } from "./chart-card-svg";

// Shared query-param parsing for /api/chart chart types.

export class ChartParamError extends Error {}
export class ChartNotFoundError extends Error {}

export interface ChartContext {
  /** True when CHART_API_KEY is set and the request supplied it: unlocks Pro data. */
  privileged: boolean;
}

export interface ChartType<Options> {
  parse(params: URLSearchParams, context: ChartContext): Options;
  render(options: Options, size: CardSize, context: ChartContext): Promise<string>;
}

export const slugKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Matches a param against a list of labels, ignoring case, spaces, dashes and underscores. */
export function choiceParam<T extends string>(params: URLSearchParams, name: string, choices: readonly T[], fallback: T): T {
  const raw = params.get(name);
  if (raw == null || raw === "") return fallback;
  const match = choices.find((choice) => slugKey(choice) === slugKey(raw));
  if (!match) throw new ChartParamError(`${name} must be one of ${choices.map((choice) => choice.toLowerCase().replace(/[^a-z0-9]+/g, "_")).join(", ")}`);
  return match;
}

const COMPETITIONS = ["nrl", "cup", "international", "origin"] as const satisfies readonly StatsCompetition[];

export function competitionParam(params: URLSearchParams, context: ChartContext): StatsCompetition {
  const competition = choiceParam(params, "competition", COMPETITIONS, "nrl");
  if (competition !== "nrl" && !context.privileged) {
    throw new ChartParamError(`competition=${competition} is Pro data and needs a valid key`);
  }
  return competition;
}

export function seasonParam(params: URLSearchParams): string | null {
  const raw = params.get("season");
  if (raw == null || raw === "") return null;
  if (!/^\d{4}$/.test(raw)) throw new ChartParamError("season must be a year, e.g. 2026");
  return raw;
}

/** Resolves the season the same way the Plots page does: requested, else latest available. */
export async function resolveSeason(requested: string | null, competition: StatsCompetition, context: ChartContext): Promise<string> {
  const available = await fetchAvailableYears(competition);
  const season = requested ?? available[0];
  if (!season || !available.includes(season)) throw new ChartParamError(`season must be one of ${available.join(", ")}`);
  if (!context.privileged && !isAccessibleSeason(season, false, "stats", false)) {
    throw new ChartParamError(`season ${season} needs a login on the site, so it needs a valid key here`);
  }
  return season;
}


export function intParam(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const raw = params.get(name);
  if (raw == null || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new ChartParamError(`${name} must be a whole number`);
  return Math.min(max, Math.max(min, Number(raw)));
}

/** Plots page "Round" filter: all, or one round number (finals are 28-31). */
export function roundParam(params: URLSearchParams): number | null {
  const raw = params.get("round");
  if (raw == null || raw === "" || raw.toLowerCase() === "all") return null;
  if (!/^\d{1,2}$/.test(raw)) throw new ChartParamError("round must be all or a round number (finals: 28-31)");
  return Number(raw);
}

/** Matches the page: "Last 3/5/10" game windows only apply to the current season. */
export function gameWindowParam(params: URLSearchParams): PlayerGameWindow {
  const raw = params.get("last");
  if (raw == null || raw === "" || raw === "all") return null;
  if (raw !== "3" && raw !== "5" && raw !== "10") throw new ChartParamError("last must be 3, 5 or 10");
  return Number(raw) as PlayerGameWindow;
}

export const forRound = <T extends { Round: number | string }>(rows: T[], round: number | null) =>
  round === null ? rows : rows.filter((row) => Number(row.Round) === round);

