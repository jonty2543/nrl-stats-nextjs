import type { PlayerStat, TeamStat } from "./types";
import { positionFromRow } from "./player-attack";
import type { BarSlot } from "@/lib/charts/bar-chart-layout";

export const ROUND_BY_ROUND_STATS = {
  "Run metres": "All Run Metres", Runs: "All Runs", Receipts: "Receipts", Passes: "Passes",
  "Post-contact metres": "Post Contact Metres", Points: "Points", Tries: "Tries",
  "Try assists": "Try Assists", "Line breaks": "Line Breaks", "Line break assists": "Line Break Assists",
  "Tackle breaks": "Tackle Breaks", Offloads: "Offloads", Tackles: "Tackles Made",
  "Missed tackles": "Missed Tackles", "Ineffective tackles": "Ineffective Tackles",
  "Kicking metres": "Kicking Metres", Kicks: "Kicks", "Forced drop outs": "Forced Drop Outs",
  Errors: "Errors", Penalties: "Penalties", "Kick return metres": "Kick Return Metres",
} as const satisfies Record<string, keyof PlayerStat & keyof TeamStat>;
export type RoundStat = keyof typeof ROUND_BY_ROUND_STATS;
export type RoundRow = PlayerStat | TeamStat;
const normalise = (value: string | null) => (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function buildRoundByRound(rows: RoundRow[], entity: "Players" | "Teams", selected: string, stat: RoundStat, against: boolean) {
  const field = ROUND_BY_ROUND_STATS[stat];
  return rows.filter((row) => entity === "Players" ? (row as PlayerStat).Name === selected : row.Team === selected)
    .sort((a, b) => Number(a.Year) - Number(b.Year) || Number(a.Round) - Number(b.Round))
    .map((row) => {
      let sources: RoundRow[] = [row];
      if (against) {
        const position = entity === "Players" ? positionFromRow(row as PlayerStat) : null;
        sources = rows.filter((opponent) => opponent.Year === row.Year && opponent.Round === row.Round
          && normalise(opponent.Team) === normalise(row.Opponent)
          && normalise(opponent.Opponent) === normalise(row.Team)
          && (entity === "Teams" || (position !== null && positionFromRow(opponent as PlayerStat) === position)));
      }
      const values = sources.map((source) => source[field]).filter((value): value is number => typeof value === "number" && Number.isFinite(value));
      return {
        year: String(row.Year), team: row.Team,
        round: Number(row.Round), label: row.Round_Label || `Round ${row.Round}`, opponent: row.Opponent,
        value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
        sample: values.length,
      };
    });
}

export function gameTrend(points: { year: string; value: number | null }[], window: number) {
  const values = points.flatMap((point) => point.value === null ? [] : [point.value]);
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  const deviation = values.length ? Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / values.length) : 0;
  let season = "";
  let sample: number[] = [];
  const rolling = points.map((point) => {
    if (point.year !== season) { season = point.year; sample = []; }
    if (point.value === null) return null;
    sample.push(point.value);
    if (sample.length > window) sample.shift();
    return sample.length === window ? sample.reduce((sum, value) => sum + value, 0) / window : null;
  });
  return { average, volatility: average ? deviation / Math.abs(average) * 100 : null, rolling, games: values.length };
}

export type RoundByRoundPoint = ReturnType<typeof buildRoundByRound>[number];

/** Every round present in the dataset (the chart's x axis), ascending. */
export function roundsInRows(rows: RoundRow[]): number[] {
  return [...new Set(rows.map((row) => Number(row.Round)))].filter(Number.isFinite).sort((a, b) => a - b);
}

/** One bar slot per round, shared by the site chart and the PNG endpoint. */
export function roundByRoundSlots(points: RoundByRoundPoint[], rounds: number[]): BarSlot[] {
  return rounds.map((round) => {
    const point = points.find((item) => item.round === round);
    return {
      key: round,
      label: `R${round}`,
      value: point?.value ?? null,
      title: point
        ? `${point.label} vs ${point.opponent ?? "unknown"}: ${point.value?.toFixed(1) ?? "No data"}`
        : `Round ${round}: no game recorded`,
    };
  });
}

/** Page frame for the Round by Round chart (viewBox units). */
export const ROUND_BY_ROUND_FRAME = { height: 300, top: 20, bottom: 48, left: 48, right: 16 } as const;
export const roundByRoundWidth = (roundCount: number) => Math.max(720, roundCount * 34 + 64);

/** Everything the Game by game view lets a visitor change. */
export type GameByGameOptions = {
  entity: "Players" | "Teams";
  stat: RoundStat;
  team: string;
  search: string;
  /** Teams only: show what opponents did against each team. */
  against: boolean;
  minGames: number;
  minMinutes: number;
  window: number;
  order: "Game average" | "Volatility" | "Games" | "Name";
  descending: boolean;
  limit: number;
};

/**
 * The Game by game list: one series per player or team, filtered, sorted and cut to
 * `limit`. Runs on the server (/api/stats/game-by-game) so the browser receives only
 * the series it draws, not the season's game rows.
 */
export function buildGameByGame(rows: RoundRow[], options: GameByGameOptions) {
  const { entity, stat, search, against, minGames, minMinutes, window, order, descending, limit } = options;
  const teams = ["All teams", ...new Set(rows.map((row) => row.Team).filter(Boolean).sort())];
  const team = teams.includes(options.team) ? options.team : "All teams";
  const query = search.trim().toLowerCase();
  const groups = new Map<string, RoundRow[]>();
  for (const row of rows) {
    if (team !== "All teams" && row.Team !== team) continue;
    if (entity === "Players" && (row as PlayerStat)["Mins Played"] < minMinutes) continue;
    const name = entity === "Players" ? (row as PlayerStat).Name : row.Team;
    if (!name || !name.toLowerCase().includes(query)) continue;
    const group = groups.get(name) ?? [];
    group.push(row);
    groups.set(name, group);
  }
  const series = [...groups].map(([name, group]) => {
    const teamAgainst = entity === "Teams" && against;
    const points = buildRoundByRound(teamAgainst ? rows : group, entity, name, stat, teamAgainst);
    return { name, points, ...gameTrend(points, window) };
  }).filter((item) => item.games >= minGames && item.games > 0)
    .sort((a, b) => {
      const difference = order === "Name" ? a.name.localeCompare(b.name) : order === "Games" ? a.games - b.games : order === "Volatility" ? (a.volatility ?? 0) - (b.volatility ?? 0) : a.average - b.average;
      return (descending ? -difference : difference) || a.name.localeCompare(b.name);
    });
  return { teams, team, total: series.length, series: series.slice(0, limit) };
}

export type GameByGameResult = ReturnType<typeof buildGameByGame>;

const ORDERS = ["Game average", "Volatility", "Games", "Name"] as const;

function bounded(value: string | null, min: number, max: number, fallback: number): number | null {
  if (value === null) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

/** Query string for the Game by game route; the inverse of parseGameByGameQuery. */
export function gameByGameQuery(competition: string, years: string, options: GameByGameOptions): string {
  return new URLSearchParams({
    competition, years, entity: options.entity, stat: options.stat, team: options.team, search: options.search.trim(),
    against: options.against ? "1" : "0", minGames: String(options.minGames), minMinutes: String(options.minMinutes),
    window: String(options.window), order: options.order, dir: options.descending ? "desc" : "asc", limit: String(options.limit),
  }).toString();
}

export function parseGameByGameQuery(params: URLSearchParams): (GameByGameOptions & { years: string[] }) | null {
  const years = (params.get("years") ?? "").split(",").filter(Boolean);
  const entity = params.get("entity");
  const stat = params.get("stat");
  const order = params.get("order");
  const minGames = bounded(params.get("minGames"), 1, 200, 4);
  const minMinutes = bounded(params.get("minMinutes"), 0, 100, 10);
  const window = bounded(params.get("window"), 1, 20, 5);
  const limit = bounded(params.get("limit"), 1, 2000, 20);
  if (!years.length || years.length > 12 || years.some((year) => !/^\d{4}$/.test(year))
    || (entity !== "Players" && entity !== "Teams") || !stat || !(stat in ROUND_BY_ROUND_STATS)
    || !order || !(ORDERS as readonly string[]).includes(order)
    || minGames === null || minMinutes === null || window === null || limit === null) return null;
  return {
    years, entity, stat: stat as RoundStat, team: (params.get("team") ?? "All teams").slice(0, 80),
    search: (params.get("search") ?? "").slice(0, 80), against: params.get("against") === "1",
    minGames, minMinutes, window, order: order as GameByGameOptions["order"], descending: params.get("dir") !== "asc", limit,
  };
}
