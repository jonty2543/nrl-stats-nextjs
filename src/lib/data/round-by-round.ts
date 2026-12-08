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
