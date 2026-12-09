// Per-player plot builders shared by the Plots dashboard (browser) and
// /api/stats/player-plot (server), which runs them on cached game rows.
import type { TeamQuadrantPoint } from "@/lib/charts/scatter-layout";
import { canonicalPlayerName, type PlayerAttackComparisonStat, type PlayerAttackPosition, type PlayerGameWindow } from "@/lib/data/player-attack";
import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { FINALS_MAP } from "@/lib/data/constants";
import { isUsablePlayerImageUrl, normalisePlayerImageUrl } from "@/lib/data/player-images";
import { buildAttackRatingPoints, type AttackRatingPoint, type TeamAttackComparisonStat, type TeamAttackTotalStat, type TeamDefenceConcededStat } from "@/lib/data/attack-ratings";
import type { TeamPostMatchStatPoint } from "@/lib/data/post-match-team-metrics";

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

export const INTERNATIONAL_COMPETITIONS = [
  { value: "All Internationals", label: "All", id: null },
  { value: "Pacific Championships", label: "Pacific Champs", id: 195 },
  { value: "RLWC", label: "RLWC", id: 131 },
  { value: "International", label: "International", id: 133 },
] as const;

export function matchesInternationalCompetition(row: unknown, selection: string): boolean {
  const option = INTERNATIONAL_COMPETITIONS.find((item) => item.value === selection);
  const competitionId = row && typeof row === "object" ? (row as { competition_id?: unknown }).competition_id : null;
  return option?.id == null || Number(competitionId) === option.id;
}

export type TeamStatsComparisonStat = TeamAttackComparisonStat | TeamDefenceConcededStat;
export type TeamStatsRatingPoint = AttackRatingPoint & Pick<TeamPostMatchStatPoint, "attackingRuckRating" | "defensiveRuckRating" | "ruckDominanceRating" | "ptbRating" | "contactRating" | "defenseRating">;

export function perGameAttackStat(stat: TeamAttackTotalStat) {
  return {
    axisLabel: `${stat.toUpperCase()} PER GAME`,
    metricLabel: `${stat}/game`,
    description: `Average ${stat.toLowerCase()} per game.`,
    minPadding: stat.includes("metres") ? 5 : 0.5,
    value: (point: AttackRatingPoint) => point.games > 0 ? point.totals[stat] / point.games : 0,
  };
}

export const TEAM_ATTACK_STAT_META: Record<TeamStatsComparisonStat, {
  axisLabel: string;
  metricLabel: string;
  description: string;
  minPadding: number;
  value: (point: TeamStatsRatingPoint) => number | null;
}> = {
  Disruptions: perGameAttackStat("Disruptions"),
  "Line breaks": perGameAttackStat("Line breaks"),
  "Run metres per run": {
    axisLabel: "RUN METRES PER RUN",
    metricLabel: "Run metres/run",
    description: "All run metres divided by runs.",
    minPadding: 0.25,
    value: (point) => point.runMetresPerRun,
  },
  Tries: perGameAttackStat("Tries"),
  Points: perGameAttackStat("Points"),
  Margin: {
    axisLabel: "AVERAGE MARGIN",
    metricLabel: "Margin/game",
    description: "Average points differential per game. Positive is better.",
    minPadding: 1,
    value: (point) => point.margin,
  },
  Possession: {
    axisLabel: "POSSESSION",
    metricLabel: "Possession",
    description: "Average possession percentage per game.",
    minPadding: 1,
    value: (point) => point.games > 0 ? point.totals.Possession / point.games : 0,
  },
  "Completion rate": {
    axisLabel: "COMPLETION RATE",
    metricLabel: "Completion rate",
    description: "Average completion rate per game.",
    minPadding: 1,
    value: (point) => point.completionRate,
  },
  "Time in possession": {
    axisLabel: "TIME IN POSSESSION PER GAME (MIN)",
    metricLabel: "Time in possession/game",
    description: "Average minutes in possession per game.",
    minPadding: 1,
    value: (point) => point.games > 0 ? point.totals["Time in possession"] / point.games : 0,
  },
  Runs: perGameAttackStat("Runs"),
  Passes: perGameAttackStat("Passes"),
  "Pass to run ratio": {
    axisLabel: "PASS TO RUN RATIO",
    metricLabel: "Pass/run",
    description: "Passes divided by runs.",
    minPadding: 0.05,
    value: (point) => point.totals.Runs > 0 ? point.totals.Passes / point.totals.Runs : null,
  },
  Receipts: perGameAttackStat("Receipts"),
  "Run metres": perGameAttackStat("Run metres"),
  "Post-contact metres": perGameAttackStat("Post-contact metres"),
  "Try assists": perGameAttackStat("Try assists"),
  Offloads: perGameAttackStat("Offloads"),
  "Tackle breaks": perGameAttackStat("Tackle breaks"),
  "Line break assists": perGameAttackStat("Line break assists"),
  Kicks: perGameAttackStat("Kicks"),
  "Kicking metres": perGameAttackStat("Kicking metres"),
  "Forced drop outs": perGameAttackStat("Forced drop outs"),
  PTB: {
    axisLabel: "AVERAGE PTB SPEED",
    metricLabel: "PTB",
    description: "Average play-the-ball speed in seconds.",
    minPadding: 0.1,
    value: (point) => point.ptb > 0 ? point.ptb : null,
  },
  "Attacking Ruck Rating": {
    axisLabel: "ATTACKING RUCK RATING",
    metricLabel: "Attacking Ruck Rating",
    description: "Measures how much more post-contact metres and faster play-the-balls a team produces than the model expects for its carry mix and opposition. It weights post-contact metres 75% and play-the-ball speed 25%.",
    minPadding: 2,
    value: (point) => point.attackingRuckRating,
  },
  "Defensive Ruck Rating": {
    axisLabel: "DEFENSIVE RUCK RATING",
    metricLabel: "Defensive Ruck Rating",
    description: "Measures how well a team suppresses opponent post-contact metres, slows play-the-balls and prevents tackle breaks and offloads. Those components are weighted 60%, 25% and 15%.",
    minPadding: 2,
    value: (point) => point.defensiveRuckRating,
  },
  "PTB Rating": {
    axisLabel: "PTB RATING",
    metricLabel: "PTB Rating",
    description: "Expected PTB seconds minus actual PTB seconds. Positive is faster than expected.",
    minPadding: 0.1,
    value: (point) => point.ptbRating,
  },
  "Contact Rating": {
    axisLabel: "CONTACT RATING",
    metricLabel: "Contact Rating",
    description: "Opponent tackle breaks and offloads per 100 opponent runs.",
    minPadding: 1,
    value: (point) => point.contactRating ?? point.disruptionRate,
  },
  "Line Defense Rating": {
    axisLabel: "LINE DEFENSE RATING",
    metricLabel: "Line Defense Rating",
    description: "Context-adjusted line-break prevention rating, centred on 50.",
    minPadding: 2,
    value: (point) => point.defenseRating,
  },
  Tackles: perGameAttackStat("Tackles"),
  "Missed tackles": perGameAttackStat("Missed tackles"),
  Penalties: perGameAttackStat("Penalties"),
  "Ruck infringements": perGameAttackStat("Ruck infringements"),
  Errors: perGameAttackStat("Errors"),
};

export function teamMatchStatValue(row: TeamStat, stat: TeamAttackComparisonStat): number {
  const point = buildAttackRatingPoints([row], "games")[0];
  if (!point) return 0;
  const value = TEAM_ATTACK_STAT_META[stat].value(point as TeamStatsRatingPoint);
  return value !== null && Number.isFinite(value) ? value : 0;
}

export function playerTeamGameKey(row: Pick<PlayerStat | TeamStat, "Year" | "Round" | "Team">): string {
  return `${row.Year}|${row.Round}|${row.Team}`;
}

export function buildPlayerVsTeamPoints(
  playerRows: PlayerStat[],
  teamRows: TeamStat[],
  position: PlayerAttackPosition,
  playerStat: PlayerAttackComparisonStat,
  teamStat: TeamAttackComparisonStat,
  selectedPlayer: string,
  gameWindow: PlayerGameWindow,
  minimumGamesOverride?: number
): TeamQuadrantPoint[] {
  const teamGames = new Map(teamRows.map((row) => [playerTeamGameKey(row), row]));
  const players = new Map<string, PlayerStat[]>();

  for (const row of playerRows) {
    if (formPositionFromRow(row) !== position) continue;
    const player = canonicalPlayerName(row.Name);
    if (!player || (selectedPlayer !== "All players" && player !== selectedPlayer)) continue;
    if (!teamGames.has(playerTeamGameKey(row))) continue;
    players.set(player, [...(players.get(player) ?? []), row]);
  }

  return [...players.entries()].flatMap(([player, rows]): TeamQuadrantPoint[] => {
    const sorted = [...rows].sort((left, right) => Number(left.Round) - Number(right.Round));
    const sample = gameWindow === null ? sorted : sorted.length >= gameWindow ? sorted.slice(-gameWindow) : [];
    const minimumGames = minimumGamesOverride ?? (selectedPlayer === "All players" ? gameWindow ?? 4 : gameWindow ?? 1);
    if (sample.length < minimumGames) return [];

    if (selectedPlayer !== "All players") {
      return sample.map((row) => {
        const teamRow = teamGames.get(playerTeamGameKey(row))!;
        return {
          id: `${playerTeamGameKey(row)}|${player}|player-v-team|${playerStat}|${teamStat}`,
          team: player,
          year: String(row.Year),
          roundLabel: String(row.Round_Label || row.Round),
          opponent: row.Opponent,
          games: 1,
          xValue: teamMatchStatValue(teamRow, teamStat),
          yValue: numericStat(row, playerStat),
          detail: String(row.Team),
        };
      });
    }

    const teamTotal = sample.reduce((sum, row) => sum + teamMatchStatValue(teamGames.get(playerTeamGameKey(row))!, teamStat), 0);
    const playerTotal = sample.reduce((sum, row) => sum + numericStat(row, playerStat), 0);
    const teams = [...new Set(sample.map((row) => String(row.Team)))];
    return [{
      id: `${player}|${position}|player-v-team|${playerStat}|${teamStat}`,
      team: player,
      year: String(sample[0].Year),
      roundLabel: "Season",
      opponent: null,
      games: sample.length,
      xValue: teamTotal / sample.length,
      yValue: playerTotal / sample.length,
      detail: teams.join(" / "),
    }];
  }).sort((left, right) => right.yValue - left.yValue || left.team.localeCompare(right.team));
}

export function normalisePlayerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function playerTeamImageKey(player: string, team: string): string {
  return `${normalisePlayerName(team)}|${normalisePlayerName(player)}`;
}

export function competitionImageUrl(row: PlayerStat): string | null {
  const candidates = [row.head_image, row.body_image];
  const source = candidates.find(isUsablePlayerImageUrl);
  return source ? normalisePlayerImageUrl(source) : null;
}
