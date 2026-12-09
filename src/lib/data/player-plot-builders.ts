// Per-player plot builders shared by the Plots dashboard (browser) and
// /api/stats/player-plot (server), which runs them on cached game rows.
import type { TeamQuadrantPoint } from "@/lib/charts/scatter-layout";
import { canonicalPlayerName, type PlayerAttackComparisonStat, type PlayerAttackPosition, type PlayerGameWindow } from "@/lib/data/player-attack";
import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { FINALS_MAP } from "@/lib/data/constants";

export type OptionalPlayerComparisonStat = PlayerAttackComparisonStat | "None";
export type FormWindow = 1 | 3 | 5;

export const FORM_STAT_FIELDS: Partial<Record<PlayerAttackComparisonStat, keyof PlayerStat>> = {
  Receipts: "Receipts",
  Runs: "All Runs",
  Passes: "Passes",
  "Pass to run ratio": "Passes To Run Ratio",
  "Run metres": "All Run Metres",
  "Post-contact metres": "Post Contact Metres",
  Points: "Points",
  Tries: "Tries",
  "Try assists": "Try Assists",
  "Line breaks": "Line Breaks",
  "Line break assists": "Line Break Assists",
  Offloads: "Offloads",
  "Tackle breaks": "Tackle Breaks",
  "Kick return metres": "Kick Return Metres",
  "Line engaged runs": "Line Engaged Runs",
  "Hit ups": "Hit Ups",
  "Dummy half runs": "Dummy Half Runs",
  "Dummy half run metres": "Dummy Half Run Metres",
  Kicks: "Kicks",
  "Kicking metres": "Kicking Metres",
  "Forced drop outs": "Forced Drop Outs",
  "Tackles made": "Tackles Made",
  "Missed tackles": "Missed Tackles",
  Penalties: "Penalties",
  "Ruck infringements": "Ruck Infringements",
  Errors: "Errors",
  Fantasy: "Fantasy",
  "Play-the-ball speed": "Average Play The Ball Speed",
  "Tackle efficiency": "Tackle Efficiency",
};

export function numericStat(row: PlayerStat | TeamStat, stat: PlayerAttackComparisonStat): number {
  if (stat === "Non-kick return metres") {
    const value = Number(row["All Run Metres"]) - Number(row["Kick Return Metres"]);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  const field = FORM_STAT_FIELDS[stat];
  if (!field) return 0;
  const value = Number(row[field]);
  return Number.isFinite(value) ? value : 0;
}

export function formAverage(rows: Array<PlayerStat | TeamStat>, stat: PlayerAttackComparisonStat, perStat: OptionalPlayerComparisonStat): number | null {
  if (stat === "Pass to run ratio" && perStat === "None") {
    const passes = rows.reduce((sum, row) => sum + numericStat(row, "Passes"), 0);
    const runs = rows.reduce((sum, row) => sum + numericStat(row, "Runs"), 0);
    return runs > 0 ? passes / runs : null;
  }
  if (stat === "Play-the-ball speed" && perStat === "None") {
    const speeds = rows.map((row) => numericStat(row, stat)).filter((value) => value > 0);
    return speeds.length > 0 ? speeds.reduce((sum, value) => sum + value, 0) / speeds.length : null;
  }
  const total = rows.reduce((sum, row) => sum + numericStat(row, stat), 0);
  if (perStat === "None") return rows.length > 0 ? total / rows.length : null;
  const perTotal = rows.reduce((sum, row) => sum + numericStat(row, perStat), 0);
  return perTotal > 0 ? total / perTotal : null;
}

export function populationStandardDeviation(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

export function buildPlayerVariancePoints(
  rows: PlayerStat[],
  position: PlayerAttackPosition,
  stat: PlayerAttackComparisonStat,
  gameWindow: PlayerGameWindow,
  year: string,
  minimumGames: number
): TeamQuadrantPoint[] {
  const players = new Map<string, PlayerStat[]>();
  for (const row of rows) {
    if (formPositionFromRow(row) !== position) continue;
    const player = canonicalPlayerName(row.Name);
    if (!player) continue;
    players.set(player, [...(players.get(player) ?? []), row]);
  }

  return [...players.entries()].flatMap(([player, playerRows]): TeamQuadrantPoint[] => {
    const sorted = [...playerRows].sort((left, right) => Number(left.Round) - Number(right.Round));
    const sample = gameWindow === null ? sorted : sorted.length >= gameWindow ? sorted.slice(-gameWindow) : [];
    if (sample.length < minimumGames) return [];
    const values = sample.map((row) => numericStat(row, stat)).filter((value) => stat !== "Play-the-ball speed" || value > 0);
    if (values.length < minimumGames) return [];
    return [{
      id: `${player}|${position}|variance|${stat}`,
      team: player,
      year,
      roundLabel: "Season",
      opponent: null,
      games: sample.length,
      xValue: populationStandardDeviation(values),
      yValue: 0,
      detail: [...new Set(sample.map((row) => String(row.Team)))].join(" / "),
    }];
  }).sort((left, right) => left.xValue - right.xValue || left.team.localeCompare(right.team));
}

export function formPositionFromRow(row: PlayerStat): PlayerAttackPosition | null {
  const position = String(row.Position ?? "").trim().toUpperCase();
  if (["FB", "FULLBACK", "FULL BACK"].includes(position)) return "Fullbacks";
  if (["WG", "W", "WING", "WINGER"].includes(position)) return "Wingers";
  if (["CE", "C", "CTR", "CENTRE", "CENTER"].includes(position)) return "Centres";
  if (["FE", "FIVE-EIGHTH", "FIVE EIGHTH", "HB", "HLF", "HALFBACK", "HALF"].includes(position)) return "Halves";
  if (["HK", "HOK", "HOOKER"].includes(position)) return "Hookers";
  if (["SR", "2RF", "2ND ROW", "2ND-ROW", "SECOND ROW", "SECOND-ROW", "EDG", "EDGE"].includes(position)) return "Edges";
  if (["PR", "PROP", "LK", "LOCK", "MID", "MIDDLE"].includes(position)) return "Middles";
  if (["INT", "INTERCHANGE", "BENCH", "RESERVE", "REPLACEMENT"].includes(position)) return "Interchange";
  const number = Number(String(row.Number ?? "").match(/\d+/)?.[0]);
  if (number === 1) return "Fullbacks";
  if (number === 2 || number === 5) return "Wingers";
  if (number === 3 || number === 4) return "Centres";
  if (number === 6 || number === 7) return "Halves";
  if (number === 9) return "Hookers";
  if (number === 11 || number === 12) return "Edges";
  if (number === 8 || number === 10 || number === 13) return "Middles";
  if (number >= 14) return "Interchange";
  return null;
}

export function buildPlayerFormPoints(
  rows: PlayerStat[],
  position: PlayerAttackPosition,
  stat: PlayerAttackComparisonStat,
  perStat: OptionalPlayerComparisonStat,
  formWindow: FormWindow,
  minPriorGames: number,
  year: string
): TeamQuadrantPoint[] {
  const groups = new Map<string, PlayerStat[]>();
  for (const row of rows) {
    if (formPositionFromRow(row) !== position || Number(row["Mins Played"]) <= 0) continue;
    const player = canonicalPlayerName(row.Name);
    if (!player) continue;
    groups.set(player, [...(groups.get(player) ?? []), row]);
  }
  return [...groups.entries()].flatMap(([player, playerRows]): TeamQuadrantPoint[] => {
    const ordered = [...playerRows].sort((left, right) => Number(right.Round) - Number(left.Round));
    if (ordered.length < formWindow + minPriorGames) return [];
    const recent = ordered.slice(0, formWindow);
    const prior = ordered.slice(formWindow);
    const priorValue = formAverage(prior, stat, perStat);
    const formValue = formAverage(recent, stat, perStat);
    if (priorValue === null || formValue === null) return [];
    const latest = recent[0];
    return [{
      id: `${player}|${position}|form`,
      team: player,
      year,
      roundLabel: `L${formWindow}`,
      opponent: null,
      games: ordered.length,
      xValue: priorValue,
      yValue: formValue,
      detail: `${latest.Team} · ${prior.length} prior games · change ${(formValue - priorValue) >= 0 ? "+" : ""}${(formValue - priorValue).toFixed(perStat === "None" ? 1 : 2)}`,
    }];
  });
}

export function roundNumber(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (!value) return null;
  for (const [label, finalsRound] of Object.entries(FINALS_MAP)) {
    if (value.toLowerCase().includes(label.toLowerCase())) return finalsRound;
  }
  const abbreviatedFinals = value.match(/\bFW\s*([1-3])\b/i);
  if (abbreviatedFinals) return 27 + Number(abbreviatedFinals[1]);
  if (/\bGF\b/i.test(value)) return 31;
  const match = value.match(/\d+/);
  return match ? Number(match[0]) : null;
}

export function forSelectedRound<T>(rows: T[], selectedRound: string, getRound: (row: T) => string | number | null | undefined): T[] {
  if (selectedRound === "all") return rows;
  const requestedRound = Number(selectedRound);
  return rows.filter((row) => {
    const value = roundNumber(getRound(row));
    return value === requestedRound;
  });
}
