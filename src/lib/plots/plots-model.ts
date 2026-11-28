// Plots page model: pure data/labels logic behind components/views/plots-dashboard.tsx.
import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { buildAttackRatingPoints, buildConcededRatingPoints, TEAM_ATTACK_COMPARISON_STATS, TEAM_ATTACK_EFFICIENCY_BASE_STATS, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS, TEAM_DEFENCE_CONCEDED_STATS, type AttackRatingPoint, type TeamAttackComparisonStat, type TeamAttackEfficiencyBaseStat, type TeamAttackEfficiencyOutputStat, type TeamAttackTotalStat, type TeamDefenceConcededStat } from "@/lib/data/attack-ratings";
import { buildDefenceRatingPoints, type DefencePlotMode } from "@/lib/data/defence-ratings";
import { buildTeamShareSeries, type TeamShareMetric, type TeamShareSourceRow } from "@/lib/data/receipt-share";
import { buildHalvesPairingPoints, buildPlayerAttackComparisonPoints, buildPlayerAttackPoints, buildPlayerDefencePoints, canonicalPlayerName, PLAYER_ATTACK_COMPARISON_STATS, PLAYER_ATTACK_POSITIONS, PLAYER_ATTACK_STAT_COMPARISON_STATS, PLAYER_BACK_POSITIONS, PLAYER_EFFICIENCY_BASE_METRICS, PLAYER_EFFICIENCY_OUTPUT_METRICS, type HalvesPairingSort, type PlayerAttackComparisonStat, type PlayerAttackPosition, type PlayerEfficiencyBaseMetric, type PlayerEfficiencyOutputMetric, type PlayerGameWindow, type PlayerPlotMode } from "@/lib/data/player-attack";
import { buildTeamPostMatchStatPoints, buildXPointsPlotPoints, type PostMatchTeamMetricWithRdr, type TeamPostMatchStatPoint } from "@/lib/data/post-match-team-metrics";
import type { QuadrantLabels, TeamQuadrantPoint, TeamQuadrantScatterProps } from "@/lib/charts/scatter-layout";
import { FINALS_MAP } from "@/lib/data/constants";
import { isUsablePlayerImageUrl, normalisePlayerImageUrl } from "@/lib/data/player-images";

export type PlotCompetition = "nrl" | "cup" | "international" | "origin";
export type PlayerPositionFilter = PlayerAttackPosition | "All positions";

export const INTERNATIONAL_COMPETITIONS = [
  { value: "All Internationals", label: "All", id: null },
  { value: "Pacific Championships", label: "Pacific Champs", id: 195 },
  { value: "RLWC", label: "RLWC", id: 131 },
  { value: "International", label: "International", id: 133 },
] as const;

export function competitionQuery(competition: PlotCompetition): string {
  return competition === "nrl" ? "" : `&competition=${competition}`;
}

export function matchesInternationalCompetition(row: unknown, selection: string): boolean {
  const option = INTERNATIONAL_COMPETITIONS.find((item) => item.value === selection);
  const competitionId = row && typeof row === "object" ? (row as { competition_id?: unknown }).competition_id : null;
  return option?.id == null || Number(competitionId) === option.id;
}

export function comparisonQuadrants(xStat: string, yStat: string, suffix = "", xHigherOnRight = true): QuadrantLabels {
  const x = `${xStat.toUpperCase()}${suffix}`;
  const y = `${yStat.toUpperCase()}${suffix}`;
  const leftX = xHigherOnRight ? `LOW ${x}` : `HIGH ${x}`;
  const rightX = xHigherOnRight ? `HIGH ${x}` : `LOW ${x}`;
  return {
    topLeft: [leftX, `HIGH ${y}`],
    topRight: [rightX, `HIGH ${y}`],
    bottomLeft: [leftX, `LOW ${y}`],
    bottomRight: [rightX, `LOW ${y}`],
  };
}

export function withGameWindow(label: string, gameWindow: PlayerGameWindow): string {
  return label && gameWindow !== null ? `L${gameWindow} ${label}` : label;
}

export const LOWER_IS_BETTER_STATS = new Set(["Missed tackles", "Ineffective tackles", "Penalties", "Ruck infringements", "Ruck Infringements", "Inside 10 metres", "Errors", "Handling errors", "One on one lost", "Kicked dead", "On report", "Sin bins", "Send offs", "PTB", "Play-the-ball speed"]);
export const LOCKED_TEAM_STATS = new Set(["Attacking Ruck Rating", "Defensive Ruck Rating", "Ruck Dominance Rating", "PTB Rating", "Line Defense Rating"]);
export const DEFENSIVE_RATING_STATS = new Set(["Contact Rating", "Line Defense Rating", "Defensive Ruck Rating"]);
export const TEAM_FOR_AGAINST_STATS = TEAM_ATTACK_COMPARISON_STATS.filter((stat) => !LOCKED_TEAM_STATS.has(stat));
export const CURRENT_GAME_WINDOW_YEAR = "2026";
export type PlayerStatsAggregation = "Per game" | "Season total";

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

export function buildTeamFormPoints(
  rows: TeamStat[],
  stat: PlayerAttackComparisonStat,
  perStat: OptionalPlayerComparisonStat,
  formWindow: FormWindow,
  minPriorGames: number,
  year: string
): TeamQuadrantPoint[] {
  const groups = new Map<string, TeamStat[]>();
  for (const row of rows) groups.set(row.Team, [...(groups.get(row.Team) ?? []), row]);
  return [...groups.entries()].flatMap(([team, teamRows]): TeamQuadrantPoint[] => {
    const ordered = [...teamRows].sort((left, right) => Number(right.Round) - Number(left.Round));
    if (ordered.length < formWindow + minPriorGames) return [];
    const recent = ordered.slice(0, formWindow);
    const prior = ordered.slice(formWindow);
    const priorValue = formAverage(prior, stat, perStat);
    const formValue = formAverage(recent, stat, perStat);
    if (priorValue === null || formValue === null) return [];
    return [{
      id: `${year}|${team}|form`,
      team,
      year,
      roundLabel: `L${formWindow}`,
      opponent: null,
      games: ordered.length,
      xValue: priorValue,
      yValue: formValue,
      detail: `${prior.length} prior games · change ${(formValue - priorValue) >= 0 ? "+" : ""}${(formValue - priorValue).toFixed(perStat === "None" ? 1 : 2)}`,
    }];
  });
}

export type TeamStatsComparisonStat = TeamAttackComparisonStat | TeamDefenceConcededStat;
export type TeamStatsRatingPoint = AttackRatingPoint & Pick<TeamPostMatchStatPoint, "attackingRuckRating" | "defensiveRuckRating" | "ruckDominanceRating" | "ptbRating" | "contactRating" | "defenseRating">;

export function teamStatSelectOptions(stats: readonly TeamStatsComparisonStat[], canAccessModelPlots: boolean) {
  return stats.map((stat) => {
    if (stat === "PTB") return { value: stat, label: "Play-the-ball time (PTB)" };
    return !canAccessModelPlots && LOCKED_TEAM_STATS.has(stat)
      ? { value: stat, label: `🔒 ${stat}` }
      : stat;
  });
}

export function teamStatHigherIsBetter(stat: TeamStatsComparisonStat, conceded: boolean): boolean {
  if (stat === "PTB") return false;
  if (!conceded) return !LOWER_IS_BETTER_STATS.has(stat);
  if (stat === "Missed tackles") return true;
  return stat === "Contact Rating" || stat === "Line Defense Rating" || stat === "Defensive Ruck Rating";
}

export function defenceStatLabel(stat: TeamDefenceConcededStat): string {
  if (stat === "Possession") return "Opponent possession";
  if (stat === "Completion rate") return "Opponent completion rate";
  if (stat === "Time in possession") return "Opponent time in possession";
  if (stat === "PTB") return "Opponent play-the-ball time";
  return DEFENSIVE_RATING_STATS.has(stat) ? stat : `${stat} conceded`;
}

export function defenceStatAxisLabel(stat: TeamDefenceConcededStat, axisLabel: string): string {
  if (stat === "Possession" || stat === "Completion rate" || stat === "Time in possession") return `OPPONENT ${axisLabel}`;
  return `${axisLabel}${DEFENSIVE_RATING_STATS.has(stat) ? "" : " CONCEDED"}`;
}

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

export const DEFENCE_QUADRANTS: QuadrantLabels = {
  topLeft: ["CONTACT LEAKS", "STRONG DEFENSE"],
  topRight: ["STRONG CONTACT", "STRONG DEFENSE"],
  bottomLeft: ["CONTACT LEAKS", "DEFENSE LEAKS"],
  bottomRight: ["STRONG CONTACT", "DEFENSE LEAKS"],
};

export const XPOINTS_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW XPOINTS", "HIGH ACTUAL"],
  topRight: ["HIGH XPOINTS", "HIGH ACTUAL"],
  bottomLeft: ["LOW XPOINTS", "LOW ACTUAL"],
  bottomRight: ["HIGH XPOINTS", "LOW ACTUAL"],
};

export const XPOINTS_CONCEDED_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW ACTUAL CONCEDED", "HIGH EXPECTED CONCEDED"],
  topRight: ["HIGH ACTUAL CONCEDED", "HIGH EXPECTED CONCEDED"],
  bottomLeft: ["LOW ACTUAL CONCEDED", "LOW EXPECTED CONCEDED"],
  bottomRight: ["HIGH ACTUAL CONCEDED", "LOW EXPECTED CONCEDED"],
};

export const PLAYER_EFFICIENCY_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW EFFICIENCY", "HIGH VOLUME"],
  topRight: ["HIGH EFFICIENCY", "HIGH VOLUME"],
  bottomLeft: ["LOW EFFICIENCY", "LOWER VOLUME"],
  bottomRight: ["HIGH EFFICIENCY", "LOWER VOLUME"],
};

export const DEFENSIVE_EFFICIENCY_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW EFFICIENCY", "HIGH VOLUME"],
  topRight: ["HIGH EFFICIENCY", "HIGH VOLUME"],
  bottomLeft: ["LOW EFFICIENCY", "LOWER VOLUME"],
  bottomRight: ["HIGH EFFICIENCY", "LOWER VOLUME"],
};

export const PLAYER_TACKLE_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW TACKLES", "HIGH EFFICIENCY"],
  topRight: ["HIGH TACKLES", "HIGH EFFICIENCY"],
  bottomLeft: ["LOW TACKLES", "LOW EFFICIENCY"],
  bottomRight: ["HIGH TACKLES", "LOW EFFICIENCY"],
};

export type TeamSection = "Attack" | "Defense" | "Other";
export type AttackPlot = "Stats" | "Efficiency" | "Variance" | "Form" | "Round by Round" | "Attack heatmap" | "Efficiency heatmap" | "xPoints vs actual points";
export type DefencePlot = "Matchup heatmap" | "Efficiency heatmap" | "Contact vs line defense rating" | "Stats Conceded" | "Defensive Efficiency" | "Actual points conceded vs xPoints conceded";
export type EfficiencyView = "Efficiency" | "Volume axis";
export type TeamOtherPlot = "For vs Against" | "Team Share by Position" | "Ruck Dominance Rating";
export type PlayerAttackPlot = "Stats" | "Efficiency" | "Variance" | "Team Proportion" | "Player vs Team" | "Form" | "Round by Round";
export type PlayerSection = "Attack" | "Defense" | "Other";
export type OptionalPlayerComparisonStat = PlayerAttackComparisonStat | "None";
export type OptionalPlayerEfficiencyOutputMetric = PlayerEfficiencyOutputMetric | "None";
export type OptionalTeamAttackComparisonStat = TeamAttackComparisonStat | "None";
export type OptionalTeamDefenceComparisonStat = TeamDefenceConcededStat | "None";
export type FormWindow = 1 | 3 | 5;
export type PlotViewId =
  | "player_round_by_round"
  | "team_round_by_round"
  | "player_attack_stats"
  | "player_attack_efficiency"
  | "player_attack_share"
  | "player_attack_vs_team"
  | "player_variance"
  | "player_form"
  | "player_defense_tackles"
  | "player_combinations_halves"
  | "team_attack_stats"
  | "team_attack_efficiency"
  | "team_variance"
  | "team_attack_xpoints"
  | "team_form"
  | "team_attack_heatmap"
  | "team_attack_efficiency_heatmap"
  | "team_defense_heatmap"
  | "team_defense_efficiency_heatmap"
  | "team_defense_stats"
  | "team_defense_efficiency"
  | "team_defense_contact"
  | "team_defense_xpoints"
  | "team_context_for_against"
  | "team_context_position_share"
  | "team_context_ruck";

export const PLOT_VIEW_SUMMARIES: Record<PlotViewId, string> = {
  player_round_by_round: "Player output or opposing position output each round",
  team_round_by_round: "Team output for or against each round",
  player_attack_stats: "Compare player stats",
  player_attack_efficiency: "Output per action",
  player_attack_share: "Share of team output",
  player_attack_vs_team: "Player stats against their team's stats",
  player_variance: "Game-to-game consistency",
  player_form: "Recent form vs prior form",
  player_defense_tackles: "Tackle volume vs efficiency",
  player_combinations_halves: "Stats share between halves",
  team_attack_stats: "Compare team stats",
  team_attack_efficiency: "Output per action",
  team_variance: "Game-to-game consistency",
  team_attack_xpoints: "Actual points vs expected points",
  team_form: "Recent form vs prior form",
  team_attack_heatmap: "Team output by position",
  team_attack_efficiency_heatmap: "Team output per action by position",
  team_defense_heatmap: "Opposition output allowed by position",
  team_defense_efficiency_heatmap: "Opposition output per action allowed by position",
  team_defense_stats: "Stats against a team",
  team_defense_efficiency: "Conceded per action faced",
  team_defense_contact: "Contact vs line defence",
  team_defense_xpoints: "Actual vs expected points conceded",
  team_context_for_against: "Team output for and against",
  team_context_position_share: "Percentage of a stat by position",
  team_context_ruck: "Ruck performance by team",
};

export const HALVES_PAIRING_SORT_OPTIONS = ["Ascending · most different", "Descending · closest to 50/50"] as const;
export type HalvesPairingSortLabel = (typeof HALVES_PAIRING_SORT_OPTIONS)[number];

export type PlotFinderAction =
  | { kind: "player-stats"; position: PlayerAttackPosition; primary: PlayerAttackComparisonStat; comparison: OptionalPlayerComparisonStat }
  | { kind: "player-efficiency"; position: PlayerAttackPosition; output: PlayerEfficiencyOutputMetric; base: PlayerEfficiencyBaseMetric; volumeAxis: boolean }
  | { kind: "player-share"; position: PlayerAttackPosition; primary: PlayerAttackComparisonStat; comparison: OptionalPlayerComparisonStat }
  | { kind: "player-defense"; position: PlayerAttackPosition }
  | { kind: "player-halves"; stat: PlayerAttackComparisonStat }
  | { kind: "team-stats"; defensive: boolean; primary: TeamStatsComparisonStat; comparison: TeamStatsComparisonStat | "None" }
  | { kind: "team-efficiency"; defensive: boolean; output: TeamAttackEfficiencyOutputStat; base: TeamAttackEfficiencyBaseStat; volumeAxis: boolean };

export type PlotDiscoveryOption = {
  id: string;
  sentence: string;
  category: string;
  keywords: string;
  view: PlotViewId;
  preset?: string;
  locked?: boolean;
  action?: PlotFinderAction;
};

export const PLOT_DISCOVERY_OPTIONS: PlotDiscoveryOption[] = [
  { id: "player-round-by-round", sentence: "How does a player's output change each round?", category: "Player stats", keywords: "round by round player season games for against", view: "player_round_by_round" },
  { id: "team-round-by-round", sentence: "How does a team's output change each round?", category: "Team stats", keywords: "round by round team season games for against conceded", view: "team_round_by_round" },
  { id: "team-matchup-heatmap", sentence: "Which teams allow the most output to each position?", category: "Team Defense", keywords: "matchup heatmap opposition position allowed conceded", view: "team_defense_heatmap" },
  { id: "team-attack-heatmap", sentence: "Which positions drive each team’s output?", category: "Team stats", keywords: "attack heatmap team position output", view: "team_attack_heatmap" },
  { id: "team-efficiency-heatmap", sentence: "Which positions are most efficient for each team?", category: "Team stats", keywords: "team efficiency heatmap position output per runs receipts passes kicks", view: "team_attack_efficiency_heatmap" },
  { id: "player-metres", sentence: "Who gains the most run metres?", category: "Player stats", keywords: "player running carries fullback winger centre", view: "player_attack_stats", preset: "player_metres" },
  { id: "player-efficiency", sentence: "Which players combine run volume and efficiency?", category: "Player stats", keywords: "player metres per run output middle forward", view: "player_attack_efficiency", preset: "player_efficiency" },
  { id: "player-team-role", sentence: "Who contributes the largest share of their team's output?", category: "Player stats", keywords: "player team role proportion share receipts runs metres", view: "player_attack_share", preset: "player_team_role" },
  { id: "player-vs-team", sentence: "How does a player's output compare with their team in the same matches?", category: "Player stats", keywords: "player versus vs team same matches average", view: "player_attack_vs_team" },
  { id: "player-variance", sentence: "Which players are most consistent from match to match?", category: "Players · Variance", keywords: "player variance consistency standard deviation reliable", view: "player_variance" },
  { id: "player-form", sentence: "Whose recent form has improved most?", category: "Players · Form", keywords: "player form recent l3 l5 improvement prior", view: "player_form" },
  { id: "player-defence", sentence: "Who tackles most effectively?", category: "Player stats", keywords: "player defence defense tackles tackle efficiency middles", view: "player_defense_tackles", preset: "player_defence" },
  { id: "player-halves", sentence: "How do each team's halves split kicking metres?", category: "Players · Combinations", keywords: "halfback five eighth halves pairing kicks contribution", view: "player_combinations_halves", preset: "player_halves" },
  { id: "team-metres", sentence: "Which teams gain the most run metres?", category: "Team stats", keywords: "team attack running carries", view: "team_attack_stats", preset: "team_metres" },
  { id: "team-efficiency", sentence: "Which attacks combine run volume and efficiency?", category: "Team stats", keywords: "team metres per run output", view: "team_attack_efficiency", preset: "team_efficiency" },
  { id: "team-variance", sentence: "Which teams are most consistent from match to match?", category: "Teams · Variance", keywords: "team variance consistency standard deviation reliable", view: "team_variance" },
  { id: "team-form", sentence: "Which teams' recent form has improved most?", category: "Teams · Form", keywords: "team form recent l3 l5 improvement prior", view: "team_form" },
  { id: "team-xpoints", sentence: "Which teams score more points than expected?", category: "Team stats", keywords: "team attack actual expected xpoints overperform", view: "team_attack_xpoints", locked: true },
  { id: "team-defence", sentence: "Which defenses concede the fewest points?", category: "Team stats", keywords: "team defence defense points allowed", view: "team_defense_stats", preset: "team_defence" },
  { id: "team-defence-efficiency", sentence: "Which defenses limit attacking output most efficiently?", category: "Team stats", keywords: "team defence defense opponent runs metres volume", view: "team_defense_efficiency" },
  { id: "team-contact", sentence: "Which teams combine strong contact and line defense ratings?", category: "Team stats", keywords: "team defence tackle breaks offloads line rating", view: "team_defense_contact", locked: true },
  { id: "team-xpoints-against", sentence: "Which teams concede fewer points than expected?", category: "Team stats", keywords: "team defence actual expected xpoints against overperform", view: "team_defense_xpoints", locked: true },
  { id: "team-for-against", sentence: "Which teams score most and concede least?", category: "Teams · Team context", keywords: "team points for against attack defence balance", view: "team_context_for_against", preset: "team_for_against" },
  { id: "team-position-share", sentence: "Which starting positions drive each team's runs?", category: "Teams · Team context", keywords: "team player position share fullback winger centres halves edges middles", view: "team_context_position_share", preset: "team_position_share" },
  { id: "team-ruck", sentence: "Which teams dominate the ruck?", category: "Teams · Team context", keywords: "team ruck dominance rating play the ball ptb", view: "team_context_ruck", locked: true },
];
export const POPULAR_PLOT_DISCOVERY_IDS = ["player-metres", "team-metres", "team-defence", "team-for-against", "player-efficiency"];

export type ProModelPlotId = "expected-points" | "expected-points-conceded" | "attacking-ruck" | "defensive-ruck" | "ruck-dominance" | "ptb-rating" | "contact-defense" | "defense-rating";

export type ProModelPlot = {
  id: ProModelPlotId;
  title: string;
  description: string;
  category: string;
};

export const PRO_MODEL_PLOTS: ProModelPlot[] = [
  {
    id: "expected-points",
    title: "Expected vs actual points",
    description: "Compare modelled scoring expectation with the final scoreboard.",
    category: "Attack",
  },
  {
    id: "expected-points-conceded",
    title: "Actual vs expected conceded",
    description: "See which defenses concede fewer points than opponent xPoints predicts.",
    category: "Defense",
  },
  {
    id: "attacking-ruck",
    title: "Attacking ruck rating",
    description: "Measure post-contact metres and play-the-ball speed against expectation.",
    category: "Attack",
  },
  {
    id: "defensive-ruck",
    title: "Defensive ruck rating",
    description: "Rate how well defenses suppress post-contact output and slow the ruck.",
    category: "Defense",
  },
  {
    id: "ruck-dominance",
    title: "Ruck dominance rating",
    description: "Combine attacking and defensive ruck performance into one rating.",
    category: "Team context",
  },
  {
    id: "ptb-rating",
    title: "Play-the-ball rating",
    description: "Compare actual play-the-ball time with the modelled expectation.",
    category: "Attack",
  },
  {
    id: "contact-defense",
    title: "Contact vs line defense rating",
    description: "Compare contact outcomes with the modelled Line Defense Rating.",
    category: "Defense",
  },
  {
    id: "defense-rating",
    title: "Line Defense Rating",
    description: "Compare teams by context-adjusted line-break prevention.",
    category: "Defense",
  },
];

export const PLOT_SEARCH_STOP_WORDS = new Set(["a", "an", "and", "are", "do", "does", "for", "how", "i", "in", "is", "me", "of", "show", "the", "their", "to", "want", "which", "who"]);

export const POSITION_SEARCH_ALIASES: Array<{ position: PlayerAttackPosition; aliases: string[] }> = [
  { position: "Fullbacks", aliases: ["fullback", "fullbacks", "number 1"] },
  { position: "Wingers", aliases: ["wing", "winger", "wingers"] },
  { position: "Centres", aliases: ["centre", "centres", "center", "centers"] },
  { position: "Halves", aliases: ["half", "halves", "halfback", "five eighth", "five-eighth"] },
  { position: "Hookers", aliases: ["hooker", "hookers", "dummy half"] },
  { position: "Edges", aliases: ["edge", "edges", "second row", "second-row"] },
  { position: "Middles", aliases: ["middle", "middles", "prop", "props", "lock forward"] },
  { position: "Interchange", aliases: ["interchange", "bench", "reserve", "replacement", "number 14"] },
];

export const STAT_SEARCH_ALIASES: Record<string, string[]> = {
  Runs: ["run", "runs", "carry", "carries"],
  Receipts: ["receipt", "receipts", "touch", "touches"],
  Passes: ["pass", "passes"],
  "Pass to run ratio": ["pass run ratio", "passes run ratio", "pass to run ratio", "passes to run ratio", "pass/run", "passes/run"],
  "Run metres": ["run metre", "run metres", "running metre", "running metres", "run meter", "run meters"],
  "Non-kick return metres": ["non kick return metre", "non kick return metres", "non-kick return metre", "non-kick return metres", "run metres excluding kick returns", "run metres minus kick returns"],
  "Post-contact metres": ["post contact metre", "post contact metres", "post-contact metre", "post-contact metres", "pcm"],
  "Kick return metres": ["kick return metre", "kick return metres"],
  "Dummy half run metres": ["dummy half run metre", "dummy half run metres"],
  Fantasy: ["fantasy", "fantasy points", "supercoach", "nrl fantasy"],
  Points: ["point", "points", "score", "scoring"],
  Tries: ["try", "tries"],
  "Try assists": ["try assist", "try assists"],
  "Line breaks": ["line break", "line breaks"],
  "Line break assists": ["line break assist", "line break assists"],
  Offloads: ["offload", "offloads"],
  "Tackle breaks": ["tackle break", "tackle breaks", "broken tackle", "broken tackles"],
  "Play the balls": ["play the ball", "play the balls", "ptb"],
  "One on one steals": ["one on one steal", "one-on-one steal", "steals"],
  "Dummy passes": ["dummy pass", "dummy passes"],
  Kicks: ["kick", "kicks"],
  "Kicking metres": ["kicking metre", "kicking metres", "kick metre", "kick metres"],
  "Forced drop outs": ["forced drop out", "forced drop outs", "repeat set", "repeat sets"],
  "Bomb kicks": ["bomb kick", "bomb kicks", "bombs"],
  Grubbers: ["grubber", "grubbers"],
  "40/20s": ["40/20", "40 20", "forty twenty"],
  "20/40s": ["20/40", "20 40", "twenty forty"],
  "Cross field kicks": ["cross field kick", "cross field kicks"],
  "Kicked dead": ["kicked dead"],
  "Tackles made": ["tackle", "tackles", "tackles made"],
  "Missed tackles": ["missed tackle", "missed tackles"],
  "Ineffective tackles": ["ineffective tackle", "ineffective tackles"],
  Intercepts: ["intercept", "intercepts"],
  "Kicks defused": ["kick defused", "kicks defused"],
  Penalties: ["penalty", "penalties"],
  "Ruck infringements": ["ruck infringement", "ruck infringements"],
  "Inside 10 metres": ["inside 10", "inside ten", "inside 10 metres"],
  Errors: ["error", "errors"],
  "Handling errors": ["handling error", "handling errors"],
  "One on one lost": ["one on one lost", "one-on-one lost"],
  "On report": ["on report"],
  "Sin bins": ["sin bin", "sin bins"],
  "Send offs": ["send off", "send offs"],
  Margin: ["margin", "point differential", "points differential"],
  "Completion rate": ["completion rate", "completions", "set completion", "set completions"],
  PTB: ["ptb", "play the ball", "play-the-ball", "ruck speed"],
  "Attacking Ruck Rating": ["attacking ruck rating", "attacking ruck", "attack ruck", "ruck attack"],
  "Defensive Ruck Rating": ["defensive ruck rating", "defensive ruck", "defence ruck", "ruck defence"],
  "Ruck Dominance Rating": ["ruck dominance rating", "ruck dominance", "dominate the ruck", "dominant ruck"],
  "PTB Rating": ["ptb rating", "play the ball rating", "play-the-ball rating", "ruck speed rating"],
  "Contact Rating": ["contact rating", "contact defence", "contact defense"],
  "Line Defense Rating": ["line defense rating", "line defence rating", "defence rating", "defense rating"],
};

export function plotSearchTokens(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter((token) => token && !PLOT_SEARCH_STOP_WORDS.has(token));
}

export function plotSuggestionScore(option: PlotDiscoveryOption, query: string) {
  const normalizedQuery = query.toLowerCase().trim();
  if (!normalizedQuery) return 0;
  const sentence = option.sentence.toLowerCase();
  const haystackTokens = new Set(plotSearchTokens(`${option.sentence} ${option.category} ${option.keywords}`));
  const queryTokens = plotSearchTokens(query);
  let score = sentence.includes(normalizedQuery) ? 12 : 0;
  for (const token of queryTokens) {
    if (haystackTokens.has(token)) score += 4;
    else if ([...haystackTokens].some((candidate) => candidate.startsWith(token) || token.startsWith(candidate))) score += 2;
  }
  return score;
}

export function normalizePlotSearch(value: string) {
  return value.toLowerCase().replace(/defense/g, "defence").replace(/meters/g, "metres").replace(/[^a-z0-9]+/g, " ").trim();
}

export function findRequestedPosition(query: string): PlayerAttackPosition | null {
  const normalized = ` ${normalizePlotSearch(query)} `;
  return POSITION_SEARCH_ALIASES.find(({ aliases }) => aliases.some((alias) => normalized.includes(` ${normalizePlotSearch(alias)} `)))?.position ?? null;
}

export function findRequestedStat<T extends string>(query: string, stats: readonly T[]): T | null {
  const normalized = ` ${normalizePlotSearch(query)} `;
  let best: { stat: T; length: number } | null = null;
  for (const stat of stats) {
    const aliases = STAT_SEARCH_ALIASES[stat] ?? [stat];
    for (const alias of aliases) {
      const normalizedAlias = normalizePlotSearch(alias);
      if (normalized.includes(` ${normalizedAlias} `) && (!best || normalizedAlias.length > best.length)) {
        best = { stat, length: normalizedAlias.length };
      }
    }
  }
  return best?.stat ?? null;
}

export function statUnit(stat: string) {
  return stat === "Runs" ? "run" : stat === "Passes" ? "pass" : stat === "Receipts" ? "receipt" : stat === "Team runs" ? "team run" : stat === "Team receipts" ? "team receipt" : stat.toLowerCase();
}

export function comparisonRequestParts(normalizedQuery: string) {
  const vsParts = normalizedQuery.split(/\b(?:vs|versus)\b/).filter(Boolean);
  if (vsParts.length > 1) return vsParts;
  if (/\b(?:compare|comparison)\b/.test(normalizedQuery)) {
    const comparedParts = normalizedQuery.split(/\b(?:and|with|to)\b/).filter(Boolean);
    if (comparedParts.length > 1) return comparedParts;
  }
  return [normalizedQuery];
}

export function teamStatQuestion(stat: TeamStatsComparisonStat, defensive: boolean) {
  if (stat === "PTB") {
    return defensive ? "Which teams make opponents play the ball most slowly?" : "Which teams play the ball fastest?";
  }
  const higherIsBetter = teamStatHigherIsBetter(stat, defensive);
  if (stat.endsWith("Rating")) {
    return `Which teams have the ${higherIsBetter ? "highest" : "lowest"} ${stat.toLowerCase()}?`;
  }
  if (stat === "Completion rate") {
    return defensive ? "Which teams allow the lowest opponent completion rate?" : "Which teams have the highest completion rate?";
  }
  if (defensive) {
    return higherIsBetter
      ? `Which teams allow the highest opponent ${stat.toLowerCase()}?`
      : `Which teams concede the fewest ${stat.toLowerCase()}?`;
  }
  return higherIsBetter
    ? `Which teams record the most ${stat.toLowerCase()}?`
    : `Which teams record the fewest ${stat.toLowerCase()}?`;
}

export function teamStatRequestLabel(stat: TeamStatsComparisonStat) {
  return stat === "PTB" ? "Play-the-ball time" : stat;
}

export function buildPlotRequestSuggestions(query: string): PlotDiscoveryOption[] {
  const normalized = normalizePlotSearch(query);
  if (!normalized) return [];

  const position = findRequestedPosition(query) ?? "Fullbacks";
  const mentionsPlayer = /\b(player|players)\b/.test(normalized) || findRequestedPosition(query) !== null;
  const mentionsTeam = /\b(team|teams)\b/.test(normalized);
  const wantsDefence = /\b(defence|defensive|concede|concedes|conceded|against|opponent)\b/.test(normalized)
    || /\btackl(?:e|es|ing)\b.*\b(?:efficiency|efficient|effective|effectively)\b/.test(normalized);
  const wantsShare = /\b(share|proportion|percentage|role)\b/.test(normalized);
  const wantsHalves = /\b(halves|halfback|pairing|combination|split)\b/.test(normalized);
  const perSample = /\bper (?:game|match|80|eighty|minute|minutes)\b/.test(normalized);
  const wantsEfficiency = /\b(efficiency|efficient)\b/.test(normalized) || (/\bper\b/.test(normalized) && !perSample);
  const wantsVolumeAxis = /\b(vs|versus|volume)\b/.test(normalized);
  const perParts = normalized.split(/\bper\b/);
  const comparisonParts = comparisonRequestParts(normalized);
  const suggestions: PlotDiscoveryOption[] = [];
  const add = (option: PlotDiscoveryOption) => {
    if (!suggestions.some((existing) => existing.sentence === option.sentence)) suggestions.push(option);
  };

  if (/\b(?:expected|xpoints)\b/.test(normalized) && !mentionsPlayer) {
    const defensiveExpected = wantsDefence;
    add({
      id: `request-team-expected-${defensiveExpected}`,
      sentence: defensiveExpected ? "Which teams concede fewer points than expected?" : "Which teams score more points than expected?",
      category: "Team stats",
      keywords: normalized,
      view: defensiveExpected ? "team_defense_xpoints" : "team_attack_xpoints",
      locked: true,
    });
  }

  if ((/\bfor\b.*\b(?:vs|versus)\b.*\bagainst\b/.test(normalized) || (/\b(?:score|scoring|points)\b/.test(normalized) && /\b(?:concede|concedes|conceded|against)\b/.test(normalized))) && !mentionsPlayer) {
    add({ id: "request-team-for-against", sentence: "Which teams score most and concede least?", category: "Teams · Team context", keywords: normalized, view: "team_context_for_against", preset: "team_for_against" });
  }

  if ((mentionsTeam && wantsShare && /\b(?:position|positions)\b/.test(normalized)) || (/\b(?:position|positions)\b/.test(normalized) && /\b(?:drive|drives|contribute|contribution)\b/.test(normalized))) {
    add({ id: "request-team-position-share", sentence: "Which starting positions drive each team's runs?", category: "Teams · Team context", keywords: normalized, view: "team_context_position_share", preset: "team_position_share" });
  }

  if (wantsHalves && !mentionsTeam) {
    const stat = findRequestedStat(query, PLAYER_ATTACK_COMPARISON_STATS) ?? "Kicking metres";
    add({ id: `request-player-halves-${stat}`, sentence: `How do each team's halves split ${stat.toLowerCase()}?`, category: "Players · Combinations", keywords: normalized, view: "player_combinations_halves", action: { kind: "player-halves", stat } });
  }

  if (!mentionsTeam) {
    const primary = findRequestedStat(query, PLAYER_ATTACK_STAT_COMPARISON_STATS);
    const outputQuery = perParts.length > 1 ? perParts[0] : query;
    const baseQuery = perParts.length > 1 ? perParts.slice(1).join(" ") : query;
    const output = findRequestedStat(outputQuery, PLAYER_EFFICIENCY_OUTPUT_METRICS) ?? (wantsEfficiency ? findRequestedStat(query, PLAYER_EFFICIENCY_OUTPUT_METRICS) : null);
    const base = findRequestedStat(baseQuery, PLAYER_EFFICIENCY_BASE_METRICS) ?? (wantsEfficiency ? "Runs" : null);

    if (wantsDefence && /\btackl(?:e|es|ing)\b/.test(normalized)) {
      add({ id: `request-player-defense-${position}`, sentence: `Which ${position.toLowerCase()} tackle most effectively?`, category: "Player stats", keywords: normalized, view: "player_defense_tackles", action: { kind: "player-defense", position } });
    }

    if (wantsEfficiency && output && base) {
      add({ id: `request-player-efficiency-${position}-${output}-${base}`, sentence: `Which ${position.toLowerCase()} average the most ${output.toLowerCase()} per ${statUnit(base)}?`, category: "Player stats", keywords: normalized, view: "player_attack_efficiency", action: { kind: "player-efficiency", position, output, base, volumeAxis: wantsVolumeAxis } });
    }

    if (wantsShare && primary) {
      add({ id: `request-player-share-${position}-${primary}`, sentence: `Which ${position.toLowerCase()} contribute the largest share of their team's ${primary.toLowerCase()}?`, category: "Player stats", keywords: normalized, view: "player_attack_share", action: { kind: "player-share", position, primary, comparison: "None" } });
    }

    if (comparisonParts.length > 1) {
      const left = findRequestedStat(comparisonParts[0], PLAYER_ATTACK_STAT_COMPARISON_STATS);
      const right = findRequestedStat(comparisonParts.slice(1).join(" "), PLAYER_ATTACK_STAT_COMPARISON_STATS);
      if (left && right) {
        add({ id: `request-player-vs-${position}-${left}-${right}`, sentence: `${left} vs ${right.toLowerCase()} for ${position.toLowerCase()}`, category: "Player stats", keywords: normalized, view: "player_attack_stats", action: { kind: "player-stats", position, primary: left, comparison: right } });
      }
    }

    if (primary) {
      add({ id: `request-player-stat-${position}-${primary}`, sentence: `Which ${position.toLowerCase()} record the most ${primary.toLowerCase()}?`, category: "Player stats", keywords: normalized, view: "player_attack_stats", action: { kind: "player-stats", position, primary, comparison: "None" } });
    }
  }

  if (!mentionsPlayer) {
    const teamStats = wantsDefence ? TEAM_DEFENCE_CONCEDED_STATS : TEAM_ATTACK_COMPARISON_STATS;
    const primary = findRequestedStat(query, teamStats);
    const outputQuery = perParts.length > 1 ? perParts[0] : query;
    const baseQuery = perParts.length > 1 ? perParts.slice(1).join(" ") : query;
    const output = findRequestedStat(outputQuery, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS) ?? (wantsEfficiency ? findRequestedStat(query, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS) : null);
    const base = findRequestedStat(baseQuery, TEAM_ATTACK_EFFICIENCY_BASE_STATS) ?? (wantsEfficiency ? "Runs" : null);

    if (wantsEfficiency && output && base) {
      add({ id: `request-team-efficiency-${wantsDefence}-${output}-${base}`, sentence: wantsDefence ? `Which teams concede the fewest ${output.toLowerCase()} per ${statUnit(base)} faced?` : `Which teams produce the most ${output.toLowerCase()} per ${statUnit(base)}?`, category: "Team stats", keywords: normalized, view: wantsDefence ? "team_defense_efficiency" : "team_attack_efficiency", action: { kind: "team-efficiency", defensive: wantsDefence, output, base, volumeAxis: wantsVolumeAxis } });
    }

    if (comparisonParts.length > 1) {
      const left = findRequestedStat(comparisonParts[0], teamStats);
      const right = findRequestedStat(comparisonParts.slice(1).join(" "), teamStats);
      if (left && right) {
        const leftLabel = teamStatRequestLabel(left);
        const rightLabel = teamStatRequestLabel(right).toLowerCase();
        add({ id: `request-team-vs-${wantsDefence}-${left}-${right}`, sentence: `${leftLabel} vs ${rightLabel} for ${wantsDefence ? "team defenses" : "teams"}`, category: "Team stats", keywords: normalized, view: wantsDefence ? "team_defense_stats" : "team_attack_stats", locked: LOCKED_TEAM_STATS.has(left) || LOCKED_TEAM_STATS.has(right), action: { kind: "team-stats", defensive: wantsDefence, primary: left, comparison: right } });
      }
    }

    if (primary) {
      add({ id: `request-team-stat-${wantsDefence}-${primary}`, sentence: teamStatQuestion(primary, wantsDefence), category: "Team stats", keywords: normalized, view: wantsDefence ? "team_defense_stats" : "team_attack_stats", locked: LOCKED_TEAM_STATS.has(primary), action: { kind: "team-stats", defensive: wantsDefence, primary, comparison: "None" } });
    }
  }

  return suggestions.slice(0, 5);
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

export function roundSelectOptions(entries: Array<{ value: string | number | null | undefined; label?: string | null }>): Array<{ value: string; label: string }> {
  const labels = new Map<number, string>();
  entries.forEach((entry) => {
    const value = roundNumber(entry.label) ?? roundNumber(entry.value);
    if (value !== null && !labels.has(value)) labels.set(value, entry.label || `Round ${value}`);
  });
  return [
    { value: "all", label: "All" },
    ...[...labels.entries()].sort(([left], [right]) => left - right).map(([value, label]) => ({ value: String(value), label })),
  ];
}

export function teamModelPointKey(team: string, year: string, roundLabel: string): string {
  const canonicalRound = roundNumber(roundLabel) ?? normalisePlayerName(roundLabel);
  return `${year}|${normalisePlayerName(team)}|${canonicalRound}`;
}

export function coefficientOfDetermination(points: TeamQuadrantPoint[]): number | null {
  const valid = points.filter((point) => Number.isFinite(point.xValue) && Number.isFinite(point.yValue));
  if (valid.length < 2) return null;
  const xMean = valid.reduce((sum, point) => sum + point.xValue, 0) / valid.length;
  const yMean = valid.reduce((sum, point) => sum + point.yValue, 0) / valid.length;
  const covariance = valid.reduce((sum, point) => sum + (point.xValue - xMean) * (point.yValue - yMean), 0);
  const xVariance = valid.reduce((sum, point) => sum + (point.xValue - xMean) ** 2, 0);
  const yVariance = valid.reduce((sum, point) => sum + (point.yValue - yMean) ** 2, 0);
  if (xVariance <= 0 || yVariance <= 0) return null;
  return (covariance ** 2) / (xVariance * yVariance);
}

export const EFFICIENCY_BASE_UNITS: Record<PlayerEfficiencyBaseMetric, string> = {
  Minutes: "minute",
  Receipts: "receipt",
  Runs: "run",
  Passes: "pass",
  "Team receipts": "team receipt",
  "Team runs": "team run",
};

export const TEAM_EFFICIENCY_BASE_TOTALS: Record<TeamAttackEfficiencyBaseStat, TeamAttackTotalStat> = {
  Receipts: "Receipts",
  Runs: "Runs",
  Passes: "Passes",
  Kicks: "Kicks",
};

export const TEAM_EFFICIENCY_BASE_UNITS: Record<TeamAttackEfficiencyBaseStat, string> = {
  Receipts: "receipt",
  Runs: "run",
  Passes: "pass",
  Kicks: "kick",
};


/** Initial control values of the Plots page (season defaults to the latest). */
export const PLOT_STATE_DEFAULTS = {
  competition: "nrl" as PlotCompetition,
  entity: "Players" as string,
  teamSection: "Attack" as TeamSection,
  playerSection: "Attack" as PlayerSection,
  playerAttackPlot: "Stats" as PlayerAttackPlot,
  playerEfficiencyBaseMetric: "Runs" as PlayerEfficiencyBaseMetric,
  playerEfficiencyOutputMetric: "Run metres" as PlayerEfficiencyOutputMetric,
  playerEfficiencyStat2: "None" as OptionalPlayerEfficiencyOutputMetric,
  playerEfficiencyView: "Efficiency" as EfficiencyView,
  playerComparisonXStat: "Run metres" as PlayerAttackComparisonStat,
  playerComparisonYStat: "None" as OptionalPlayerComparisonStat,
  playerFormStat: "Run metres" as PlayerAttackComparisonStat,
  playerFormPerStat: "None" as OptionalPlayerComparisonStat,
  playerStatsAggregation: "Per game" as PlayerStatsAggregation,
  playerTeamProportionXStat: "Receipts" as PlayerAttackComparisonStat,
  playerTeamProportionYStat: "Run metres" as OptionalPlayerComparisonStat,
  playerVsTeamStat: "Run metres" as PlayerAttackComparisonStat,
  playerVsTeamTeamStat: "Run metres" as TeamAttackComparisonStat,
  playerVsTeamPlayer: "All players" as string,
  playerVarianceStat: "Run metres" as PlayerAttackComparisonStat,
  halvesPairingStat: "Kicking metres" as PlayerAttackComparisonStat,
  halvesPairingSort: "ascending" as HalvesPairingSort,
  playerPosition: "Fullbacks" as PlayerPositionFilter,
  playerPlotMode: "players" as PlayerPlotMode,
  playerMinimumMinutes: 10 as number,
  minimumGames: 4 as number,
  playerCupLeague: "All Cup" as string,
  internationalCompetition: "All Internationals" as string,
  gameWindow: null as PlayerGameWindow,
  attackPlot: "Stats" as AttackPlot,
  teamFormStat: "Run metres" as PlayerAttackComparisonStat,
  teamFormPerStat: "None" as OptionalPlayerComparisonStat,
  formWindow: 5 as FormWindow,
  minPriorGames: 5 as number,
  teamAttackXStat: "Run metres" as TeamAttackComparisonStat,
  teamAttackYStat: "None" as OptionalTeamAttackComparisonStat,
  teamVarianceStat: "Points" as TeamAttackComparisonStat,
  teamEfficiencyBaseMetric: "Runs" as TeamAttackEfficiencyBaseStat,
  teamEfficiencyOutputMetric: "Run metres" as TeamAttackEfficiencyOutputStat,
  teamEfficiencyView: "Efficiency" as EfficiencyView,
  teamDefenceXStat: "Run metres" as TeamDefenceConcededStat,
  teamDefenceYStat: "None" as OptionalTeamDefenceComparisonStat,
  teamDefenceEfficiencyBaseMetric: "Runs" as TeamAttackEfficiencyBaseStat,
  teamDefenceEfficiencyOutputMetric: "Run metres" as TeamAttackEfficiencyOutputStat,
  teamDefenceEfficiencyView: "Efficiency" as EfficiencyView,
  defencePlot: "Contact vs line defense rating" as DefencePlot,
  teamOtherPlot: "Team Share by Position" as TeamOtherPlot,
  teamForStat: "Points" as TeamAttackComparisonStat,
  teamAgainstStat: "Points" as TeamAttackComparisonStat,
  teamShareMetric: "Runs" as TeamShareMetric,
  mode: "season" as DefencePlotMode,
  selectedTeam: "All teams" as string,
  round: "all" as string,
  proPlot: "expected-points" as ProModelPlotId,
  proMode: "season" as DefencePlotMode,
  proRound: "all" as string,
  proGameWindow: null as PlayerGameWindow,
};

export interface PlotsModelInput {
  teamLogos: Record<string, string>;
  competition: PlotCompetition;
  entity: string;
  teamSection: TeamSection;
  playerSection: PlayerSection;
  playerAttackPlot: PlayerAttackPlot;
  playerEfficiencyBaseMetric: PlayerEfficiencyBaseMetric;
  playerEfficiencyOutputMetric: PlayerEfficiencyOutputMetric;
  playerEfficiencyStat2: OptionalPlayerEfficiencyOutputMetric;
  playerEfficiencyView: EfficiencyView;
  playerComparisonXStat: PlayerAttackComparisonStat;
  playerComparisonYStat: OptionalPlayerComparisonStat;
  playerFormStat: PlayerAttackComparisonStat;
  playerFormPerStat: OptionalPlayerComparisonStat;
  playerStatsAggregation: PlayerStatsAggregation;
  playerTeamProportionXStat: PlayerAttackComparisonStat;
  playerTeamProportionYStat: OptionalPlayerComparisonStat;
  playerVsTeamStat: PlayerAttackComparisonStat;
  playerVsTeamTeamStat: TeamAttackComparisonStat;
  playerVsTeamPlayer: string;
  playerVarianceStat: PlayerAttackComparisonStat;
  halvesPairingStat: PlayerAttackComparisonStat;
  halvesPairingSort: HalvesPairingSort;
  playerPosition: PlayerPositionFilter;
  playerPlotMode: PlayerPlotMode;
  playerMinimumMinutes: number;
  minimumGames: number;
  playerCupLeague: string;
  internationalCompetition: string;
  gameWindow: PlayerGameWindow;
  attackPlot: AttackPlot;
  teamFormStat: PlayerAttackComparisonStat;
  teamFormPerStat: OptionalPlayerComparisonStat;
  formWindow: FormWindow;
  minPriorGames: number;
  teamAttackXStat: TeamAttackComparisonStat;
  teamAttackYStat: OptionalTeamAttackComparisonStat;
  teamVarianceStat: TeamAttackComparisonStat;
  teamEfficiencyBaseMetric: TeamAttackEfficiencyBaseStat;
  teamEfficiencyOutputMetric: TeamAttackEfficiencyOutputStat;
  teamEfficiencyView: EfficiencyView;
  teamDefenceXStat: TeamDefenceConcededStat;
  teamDefenceYStat: OptionalTeamDefenceComparisonStat;
  teamDefenceEfficiencyBaseMetric: TeamAttackEfficiencyBaseStat;
  teamDefenceEfficiencyOutputMetric: TeamAttackEfficiencyOutputStat;
  teamDefenceEfficiencyView: EfficiencyView;
  defencePlot: DefencePlot;
  teamOtherPlot: TeamOtherPlot;
  teamForStat: TeamAttackComparisonStat;
  teamAgainstStat: TeamAttackComparisonStat;
  teamShareMetric: TeamShareMetric;
  mode: DefencePlotMode;
  selectedTeam: string;
  year: string;
  round: string;
  proPlot: ProModelPlotId;
  proMode: DefencePlotMode;
  proYear: string;
  proRound: string;
  proGameWindow: PlayerGameWindow;
  rowsByYear: Record<string, TeamStat[]>;
  postMatchMetricsByYear: Record<string, PostMatchTeamMetricWithRdr[]>;
  playerRowsByYear: Record<string, PlayerStat[]>;
  teamShareRowsByYear: Record<string, TeamShareSourceRow[]>;
  availableYears: string[];
  cupAvailableYears: string[];
  internationalAvailableYears: string[];
  originAvailableYears: string[];
  playerFaceImages: Record<string, string>;
  canAccessModelPlots: boolean;
}

// Memoisation lives in the component (one useMemo around the whole model), so
// inside the model each step is computed directly.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- deps mirror the page's original useMemo calls
const memo = <T,>(compute: () => T, _deps?: readonly unknown[]): T => compute();

/**
 * Everything the Plots page derives from its controls and loaded data: plot
 * points, axis labels, titles, quadrant labels... Shared by the page and the
 * /api/chart renderer so a PNG shows exactly what the page shows.
 */
export function buildPlotsModel(input: PlotsModelInput) {
  const { teamLogos, competition, entity, teamSection, playerSection, playerAttackPlot, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, playerEfficiencyStat2, playerEfficiencyView, playerComparisonXStat, playerComparisonYStat, playerFormStat, playerFormPerStat, playerStatsAggregation, playerTeamProportionXStat, playerTeamProportionYStat, playerVsTeamStat, playerVsTeamTeamStat, playerVsTeamPlayer, playerVarianceStat, halvesPairingStat, halvesPairingSort, playerPosition, playerPlotMode, playerMinimumMinutes, minimumGames, playerCupLeague, internationalCompetition, gameWindow, attackPlot, teamFormStat, teamFormPerStat, formWindow, minPriorGames, teamAttackXStat, teamAttackYStat, teamVarianceStat, teamEfficiencyBaseMetric, teamEfficiencyOutputMetric, teamEfficiencyView, teamDefenceXStat, teamDefenceYStat, teamDefenceEfficiencyBaseMetric, teamDefenceEfficiencyOutputMetric, teamDefenceEfficiencyView, defencePlot, teamOtherPlot, teamForStat, teamAgainstStat, teamShareMetric, mode, selectedTeam, year, round, proPlot, proMode, proYear, proRound, proGameWindow, rowsByYear, postMatchMetricsByYear, playerRowsByYear, teamShareRowsByYear, availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, playerFaceImages, canAccessModelPlots } = input;
  const activeAvailableYears = competition === "cup" ? cupAvailableYears : competition === "international" ? internationalAvailableYears : competition === "origin" ? originAvailableYears : availableYears;
  const activeCompetitionQuery = competitionQuery(competition);
  const dataKey = (targetYear: string) => `${competition}:${targetYear}`;
  const activeYearKey = dataKey(year);
  const roundOptions = memo(() => roundSelectOptions([
    ...(playerRowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)).map((row) => ({ value: row.Round, label: row.Round_Label })),
    ...(rowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)).map((row) => ({ value: row.Round, label: row.Round_Label })),
    ...(postMatchMetricsByYear[activeYearKey] ?? []).map((row) => ({ value: row.round, label: row.round })),
  ]), [activeYearKey, competition, internationalCompetition, playerRowsByYear, postMatchMetricsByYear, rowsByYear]);
  const proRoundOptions = memo(() => roundSelectOptions(
    (postMatchMetricsByYear[proYear] ?? []).map((row) => ({ value: row.round, label: row.round }))
  ), [postMatchMetricsByYear, proYear]);
  const selectedPlayerSeasonRows = memo(
    () => (playerRowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)),
    [activeYearKey, competition, internationalCompetition, playerRowsByYear]
  );
  const selectedTeamSeasonRows = memo(
    () => (rowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)),
    [activeYearKey, competition, internationalCompetition, rowsByYear]
  );
  const currentPlayerRows = memo(
    () => forSelectedRound(selectedPlayerSeasonRows, round, (row) => row.Round),
    [round, selectedPlayerSeasonRows]
  );
  const competitionPlayerFaceImages = memo(() => {
    if (competition !== "origin" && competition !== "international") return {};
    const images: Record<string, string> = {};
    for (const row of selectedPlayerSeasonRows) {
      const image = competitionImageUrl(row);
      if (!image) continue;
      const player = canonicalPlayerName(row.Name);
      images[normalisePlayerName(player)] = image;
      images[playerTeamImageKey(player, String(row.Team ?? ""))] = image;
    }
    return images;
  }, [competition, selectedPlayerSeasonRows]);
  const activePlayerFaceImages = memo(
    () => ({ ...playerFaceImages, ...competitionPlayerFaceImages }),
    [competitionPlayerFaceImages, playerFaceImages]
  );
  const currentTeamShareRows = memo(
    () => forSelectedRound(
      (teamShareRowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)),
      round,
      (row) => row.Round
    ),
    [activeYearKey, competition, internationalCompetition, round, teamShareRowsByYear]
  );
  const currentPlayerPlotRows = memo(
    () => currentPlayerRows.filter((row) => {
      if (Number(row["Mins Played"]) < playerMinimumMinutes) return false;
      if (competition !== "cup") return true;
      const league = String(row.cup_competition ?? "").toLowerCase();
      return playerCupLeague === "All Cup" || league.includes(playerCupLeague === "NSW Cup" ? "nsw" : "qld");
    }),
    [competition, currentPlayerRows, playerCupLeague, playerMinimumMinutes]
  );
  const currentRows = memo(
    () => forSelectedRound(selectedTeamSeasonRows, round, (row) => row.Round),
    [round, selectedTeamSeasonRows]
  );
  const playerPlotPositions = memo<readonly PlayerAttackPosition[]>(
    () => playerPosition === "All positions" ? PLAYER_ATTACK_POSITIONS : [playerPosition],
    [playerPosition]
  );
  const playerPositionDisplay = playerPosition;
  const playerPositionDisplayLower = playerPositionDisplay.toLowerCase();
  const playerVsTeamPlayerOptions = memo(() => [
    "All players",
    ...[...new Set(currentPlayerPlotRows
      .filter((row) => {
        const position = formPositionFromRow(row);
        return position !== null && playerPlotPositions.includes(position);
      })
      .map((row) => canonicalPlayerName(row.Name))
      .filter(Boolean))]
      .sort((left, right) => left.localeCompare(right)),
  ], [currentPlayerPlotRows, playerPlotPositions]);
  const effectivePlayerVsTeamPlayer = playerVsTeamPlayerOptions.includes(playerVsTeamPlayer) ? playerVsTeamPlayer : "All players";
  const teamFilterOptions = memo(() => {
    const teams = [...new Set(currentRows.map((row) => row.Team).filter(Boolean))].sort((left, right) => left.localeCompare(right));
    return ["All teams", ...teams];
  }, [currentRows]);
  const currentPostMatchMetrics = memo(
    () => forSelectedRound(postMatchMetricsByYear[activeYearKey] ?? [], round, (row) => row.round),
    [activeYearKey, postMatchMetricsByYear, round]
  );
  const defencePoints = memo(() => buildDefenceRatingPoints(entity === "Teams" ? currentRows : [], mode, currentPostMatchMetrics, gameWindow), [currentPostMatchMetrics, currentRows, entity, gameWindow, mode]);
  const attackPoints = memo(() => buildAttackRatingPoints(entity === "Teams" ? currentRows : [], mode, gameWindow), [currentRows, entity, gameWindow, mode]);
  const concededPoints = memo(() => buildConcededRatingPoints(entity === "Teams" ? currentRows : [], mode, gameWindow), [currentRows, entity, gameWindow, mode]);
  const isAttack = teamSection === "Attack";
  const isDefense = teamSection === "Defense";
  const isOther = teamSection === "Other";
  const isAttackXPoints = isAttack && attackPlot === "xPoints vs actual points";
  const isTeamForm = isAttack && attackPlot === "Form";
  const isTeamAttackEfficiency = isAttack && attackPlot === "Efficiency";
  const isTeamVariance = isAttack && attackPlot === "Variance";
  const teamEfficiencyShowsVolume = isTeamAttackEfficiency && teamEfficiencyView === "Volume axis";
  const isTeamAttackStatComparison = isAttack && attackPlot === "Stats";
  const isMatchupHeatmap = isDefense && defencePlot === "Matchup heatmap";
  const isAttackHeatmap = isAttack && attackPlot === "Attack heatmap";
  const isTeamAttackEfficiencyHeatmap = isAttack && attackPlot === "Efficiency heatmap";
  const isTeamDefenceEfficiencyHeatmap = isDefense && defencePlot === "Efficiency heatmap";
  const isTeamEfficiencyHeatmap = isTeamAttackEfficiencyHeatmap || isTeamDefenceEfficiencyHeatmap;
  const isTeamPositionHeatmap = isMatchupHeatmap || isAttackHeatmap || isTeamEfficiencyHeatmap;
  const isTeamDefenceStatsConceded = isDefense && defencePlot === "Stats Conceded";
  const isTeamDefenceEfficiency = isDefense && defencePlot === "Defensive Efficiency";
  const teamDefenceEfficiencyShowsVolume = isTeamDefenceEfficiency && teamDefenceEfficiencyView === "Volume axis";
  const isRuckDominancePlot = isOther && teamOtherPlot === "Ruck Dominance Rating";
  const isForVsAgainstPlot = isOther && teamOtherPlot === "For vs Against";
  const isTeamSharePlot = isOther && teamOtherPlot === "Team Share by Position";
  const isRoundByRound = entity === "Players"
    ? playerSection === "Attack" && playerAttackPlot === "Round by Round"
    : isAttack && attackPlot === "Round by Round";
  const activePlotView: PlotViewId = isRoundByRound
    ? entity === "Players" ? "player_round_by_round" : "team_round_by_round"
    : entity === "Players"
    ? playerSection === "Defense"
      ? "player_defense_tackles"
      : playerSection === "Other"
        ? "player_combinations_halves"
        : playerAttackPlot === "Form"
          ? "player_form"
        : playerAttackPlot === "Efficiency"
          ? "player_attack_efficiency"
          : playerAttackPlot === "Team Proportion"
            ? "player_attack_share"
            : playerAttackPlot === "Player vs Team"
              ? "player_attack_vs_team"
              : playerAttackPlot === "Variance"
                ? "player_variance"
            : "player_attack_stats"
    : isTeamAttackEfficiencyHeatmap
      ? "team_attack_efficiency_heatmap"
    : isTeamDefenceEfficiencyHeatmap
      ? "team_defense_efficiency_heatmap"
    : isAttackHeatmap
      ? "team_attack_heatmap"
    : isMatchupHeatmap
      ? "team_defense_heatmap"
    : isDefense
      ? defencePlot === "Defensive Efficiency"
        ? "team_defense_efficiency"
        : defencePlot === "Contact vs line defense rating"
          ? "team_defense_contact"
          : defencePlot === "Actual points conceded vs xPoints conceded"
            ? "team_defense_xpoints"
            : "team_defense_stats"
      : isOther
        ? teamOtherPlot === "For vs Against"
          ? "team_context_for_against"
          : teamOtherPlot === "Ruck Dominance Rating"
            ? "team_context_ruck"
            : "team_context_position_share"
        : attackPlot === "Form"
          ? "team_form"
        : attackPlot === "Efficiency"
          ? "team_attack_efficiency"
          : attackPlot === "Variance"
            ? "team_variance"
          : attackPlot === "xPoints vs actual points"
            ? "team_attack_xpoints"
            : "team_attack_stats";
  const isTeamStatsComparison = isTeamAttackStatComparison || isTeamDefenceStatsConceded;
  const isTeamEfficiency = isTeamAttackEfficiency || isTeamDefenceEfficiency;
  const isDefenseXPoints = isDefense && defencePlot === "Actual points conceded vs xPoints conceded";
  const isXPoints = isAttackXPoints || isDefenseXPoints;
  const isModelPlot = isXPoints || isRuckDominancePlot || (isDefense && defencePlot === "Contact vs line defense rating");
  const teamAttackXMeta = TEAM_ATTACK_STAT_META[teamAttackXStat];
  const effectiveTeamAttackYStat = teamAttackYStat === "None" ? teamAttackXStat : teamAttackYStat;
  const teamAttackYMeta = TEAM_ATTACK_STAT_META[effectiveTeamAttackYStat];
  const teamAttackXHigherIsBetter = teamStatHigherIsBetter(teamAttackXStat, false);
  const teamAttackYHigherIsBetter = teamStatHigherIsBetter(effectiveTeamAttackYStat, false);
  const teamForMeta = TEAM_ATTACK_STAT_META[teamForStat];
  const teamAgainstMeta = TEAM_ATTACK_STAT_META[teamAgainstStat];
  const teamForHigherIsBetter = teamStatHigherIsBetter(teamForStat, false);
  const teamAgainstHigherIsBetter = teamStatHigherIsBetter(teamAgainstStat, true);
  const teamForAgainstQuadrants = memo(() => comparisonQuadrants(`${teamForStat} for`, `${teamAgainstStat} against`, "", teamForHigherIsBetter), [teamAgainstStat, teamForHigherIsBetter, teamForStat]);
  const teamAttackQuadrants = memo(() => comparisonQuadrants(teamAttackXStat, effectiveTeamAttackYStat, "", teamAttackXHigherIsBetter), [effectiveTeamAttackYStat, teamAttackXHigherIsBetter, teamAttackXStat]);
  const activeTeamXStat = isTeamDefenceStatsConceded ? teamDefenceXStat : teamAttackXStat;
  const activeTeamYStat = isTeamDefenceStatsConceded ? teamDefenceYStat : teamAttackYStat;
  const isTeamSingleStat = isTeamVariance || isRuckDominancePlot || (isTeamAttackEfficiency && !teamEfficiencyShowsVolume) || (isTeamDefenceEfficiency && !teamDefenceEfficiencyShowsVolume) || (isTeamStatsComparison && activeTeamYStat === "None");
  const effectiveTeamYStat = activeTeamYStat === "None" ? activeTeamXStat : activeTeamYStat;
  const teamXValueSuffix = isForVsAgainstPlot
    ? teamForStat === "Possession" || teamForStat === "Completion rate" ? "%" : ""
    : isTeamStatsComparison && (activeTeamXStat === "Possession" || activeTeamXStat === "Completion rate") ? "%" : "";
  const teamYValueSuffix = isForVsAgainstPlot
    ? teamAgainstStat === "Possession" || teamAgainstStat === "Completion rate" ? "%" : ""
    : isTeamStatsComparison && (effectiveTeamYStat === "Possession" || effectiveTeamYStat === "Completion rate") ? "%" : "";
  const activeTeamXMeta = TEAM_ATTACK_STAT_META[activeTeamXStat];
  const activeTeamYMeta = TEAM_ATTACK_STAT_META[effectiveTeamYStat];
  const activeTeamXHigherIsBetter = teamStatHigherIsBetter(activeTeamXStat, isTeamDefenceStatsConceded);
  const activeTeamYHigherIsBetter = teamStatHigherIsBetter(effectiveTeamYStat, isTeamDefenceStatsConceded);
  const selectedModelStatLocked = isTeamStatsComparison && (
    LOCKED_TEAM_STATS.has(activeTeamXStat) ||
    (activeTeamYStat !== "None" && LOCKED_TEAM_STATS.has(activeTeamYStat))
  );
  const modelPlotLocked = (isModelPlot || selectedModelStatLocked) && !canAccessModelPlots;
  const selectedModelStatName = [activeTeamXStat, activeTeamYStat === "None" ? null : activeTeamYStat]
    .filter((stat): stat is TeamStatsComparisonStat => stat !== null && LOCKED_TEAM_STATS.has(stat))
    .join(" and ");
  const activeTeamXDisplayName = isTeamDefenceStatsConceded ? defenceStatLabel(activeTeamXStat as TeamDefenceConcededStat) : activeTeamXStat === "PTB" ? "Average play-the-ball time" : activeTeamXStat;
  const activeTeamYDisplayName = isTeamDefenceStatsConceded ? defenceStatLabel(effectiveTeamYStat as TeamDefenceConcededStat) : effectiveTeamYStat === "PTB" ? "Average play-the-ball time" : effectiveTeamYStat;
  const activeTeamEfficiencyBaseMetric = isTeamDefenceEfficiency ? teamDefenceEfficiencyBaseMetric : teamEfficiencyBaseMetric;
  const activeTeamEfficiencyOutputMetric = isTeamDefenceEfficiency ? teamDefenceEfficiencyOutputMetric : teamEfficiencyOutputMetric;
  const activeTeamEfficiencyShowsVolume = isTeamDefenceEfficiency ? teamDefenceEfficiencyShowsVolume : teamEfficiencyShowsVolume;
  const teamDefenceQuadrants = memo(() => comparisonQuadrants(teamDefenceXStat, teamDefenceYStat === "None" ? teamDefenceXStat : teamDefenceYStat, "", activeTeamXHigherIsBetter), [activeTeamXHigherIsBetter, teamDefenceXStat, teamDefenceYStat]);
  const teamEfficiencyUnit = TEAM_EFFICIENCY_BASE_UNITS[activeTeamEfficiencyBaseMetric];
  const teamEfficiencyYDecimals = activeTeamEfficiencyOutputMetric.includes("metres")
    ? 1
    : (["Tries", "Try assists", "Line breaks", "Line break assists", "Forced drop outs"] as TeamAttackEfficiencyOutputStat[]).includes(activeTeamEfficiencyOutputMetric) ? 3 : 2;
  const playerUsesPer80 = playerPlotPositions.every((position) => (PLAYER_BACK_POSITIONS as readonly PlayerAttackPosition[]).includes(position));
  const isPlayerEfficiency = playerAttackPlot === "Efficiency";
  const isPlayerVariance = playerSection === "Attack" && playerAttackPlot === "Variance";
  const isPlayerForm = playerSection === "Attack" && playerAttackPlot === "Form";
  const playerEfficiencyShowsVolume = isPlayerEfficiency && playerEfficiencyView === "Volume axis";
  const playerEfficiencyHasStat2 = isPlayerEfficiency && !playerEfficiencyShowsVolume && playerEfficiencyStat2 !== "None";
  const playerEfficiencyUsesPer80 = playerUsesPer80 && playerEfficiencyBaseMetric !== "Minutes" && playerEfficiencyBaseMetric !== "Team receipts" && playerEfficiencyBaseMetric !== "Team runs";
  const isPlayerTeamProportion = playerAttackPlot === "Team Proportion";
  const isPlayerVsTeam = playerSection === "Attack" && playerAttackPlot === "Player vs Team";
  const isPlayerVsTeamSelected = isPlayerVsTeam && effectivePlayerVsTeamPlayer !== "All players";
  const isPlayerGameMode = playerPlotMode === "games";
  const playerMinimumGames = round !== "all" ? 1 : gameWindow ?? minimumGames;
  const isPlayerStatsTotals = !isPlayerGameMode && playerAttackPlot === "Stats" && playerStatsAggregation === "Season total";
  const activePlayerComparisonXStat = isPlayerTeamProportion ? playerTeamProportionXStat : playerComparisonXStat;
  const activePlayerComparisonYStat = isPlayerTeamProportion ? playerTeamProportionYStat : playerComparisonYStat;
  const isPlayerSingleStat = playerSection === "Attack" && !isPlayerVsTeam && (isPlayerVariance || (isPlayerEfficiency && !playerEfficiencyShowsVolume && !playerEfficiencyHasStat2) || (!isPlayerEfficiency && activePlayerComparisonYStat === "None"));
  const effectivePlayerComparisonYStat = activePlayerComparisonYStat === "None" ? activePlayerComparisonXStat : activePlayerComparisonYStat;
  const playerEfficiencyHigherIsBetter = !LOWER_IS_BETTER_STATS.has(playerEfficiencyOutputMetric);
  const playerEfficiencyStat2HigherIsBetter = playerEfficiencyStat2 === "None" || !LOWER_IS_BETTER_STATS.has(playerEfficiencyStat2);
  const playerComparisonXHigherIsBetter = !LOWER_IS_BETTER_STATS.has(activePlayerComparisonXStat);
  const playerComparisonYHigherIsBetter = !LOWER_IS_BETTER_STATS.has(effectivePlayerComparisonYStat);
  const playerComparisonXIsPtbSpeed = activePlayerComparisonXStat === "Play-the-ball speed";
  const playerComparisonYIsPtbSpeed = effectivePlayerComparisonYStat === "Play-the-ball speed";
  const playerComparisonXIsTackleEfficiency = activePlayerComparisonXStat === "Tackle efficiency";
  const playerComparisonYIsTackleEfficiency = effectivePlayerComparisonYStat === "Tackle efficiency";
  const playerComparisonXIsPassRunRatio = !isPlayerTeamProportion && activePlayerComparisonXStat === "Pass to run ratio";
  const playerComparisonYIsPassRunRatio = !isPlayerTeamProportion && effectivePlayerComparisonYStat === "Pass to run ratio";
  const playerComparisonQuadrants = memo(
    () => comparisonQuadrants(activePlayerComparisonXStat, effectivePlayerComparisonYStat, isPlayerTeamProportion ? " %" : "", playerComparisonXHigherIsBetter),
    [activePlayerComparisonXStat, effectivePlayerComparisonYStat, isPlayerTeamProportion, playerComparisonXHigherIsBetter]
  );
  const playerEfficiencyUnit = EFFICIENCY_BASE_UNITS[playerEfficiencyBaseMetric];
  const playerEfficiencyMinYPadding = playerEfficiencyOutputMetric.includes("metres") ? 0.2 : 0.01;
  const playerEfficiencyYDecimals = playerEfficiencyOutputMetric.includes("metres")
    ? 1
    : (["Tries", "Try assists", "Line breaks", "Line break assists", "Forced drop outs"] as PlayerEfficiencyOutputMetric[]).includes(playerEfficiencyOutputMetric) ? 3 : 2;
  const playerEfficiencyStat2Decimals = playerEfficiencyStat2 !== "None" && playerEfficiencyStat2.includes("metres")
    ? 1
    : playerEfficiencyStat2 !== "None" && (["Tries", "Try assists", "Line breaks", "Line break assists", "Forced drop outs"] as PlayerEfficiencyOutputMetric[]).includes(playerEfficiencyStat2) ? 3 : 2;
  const teamShareSeries = memo(
    () => entity === "Teams" && isTeamSharePlot
      ? buildTeamShareSeries(currentTeamShareRows, teamShareMetric, gameWindow)
      : [],
    [currentTeamShareRows, entity, gameWindow, isTeamSharePlot, teamShareMetric]
  );
  const xPointsData = memo(
    () => entity === "Teams" && isXPoints
      ? buildXPointsPlotPoints(currentPostMatchMetrics, mode, isDefenseXPoints ? "defense" : "attack", gameWindow)
      : [],
    [currentPostMatchMetrics, entity, gameWindow, isDefenseXPoints, isXPoints, mode]
  );
  const xPointsScatterPoints = memo<TeamQuadrantPoint[]>(() => xPointsData.map((point) => ({
    id: point.id,
    team: point.team,
    year: point.year,
    roundLabel: point.roundLabel,
    opponent: point.opponent,
    games: point.games,
    xValue: point.xValue,
    yValue: point.yValue,
    detail: `${isDefenseXPoints ? "Defensive" : "Finishing"} delta ${point.performanceDelta >= 0 ? "+" : ""}${point.performanceDelta.toFixed(1)}`,
  })), [isDefenseXPoints, xPointsData]);
  const teamModelStats = memo(() => ({
    attack: new Map(buildTeamPostMatchStatPoints(entity === "Teams" ? currentPostMatchMetrics : [], mode, "attack", gameWindow).map((point) => [
      teamModelPointKey(point.team, point.year, point.roundLabel),
      point,
    ])),
    defense: new Map(buildTeamPostMatchStatPoints(entity === "Teams" ? currentPostMatchMetrics : [], mode, "defense", gameWindow).map((point) => [
      teamModelPointKey(point.team, point.year, point.roundLabel),
      point,
    ])),
  }), [currentPostMatchMetrics, entity, gameWindow, mode]);
  const activeProPlot = PRO_MODEL_PLOTS.find((plot) => plot.id === proPlot) ?? PRO_MODEL_PLOTS[0];
  const proMetrics = memo(
    () => forSelectedRound(postMatchMetricsByYear[proYear] ?? [], proRound, (row) => row.round),
    [postMatchMetricsByYear, proRound, proYear]
  );
  const proModelStats = memo(() => ({
    attack: buildTeamPostMatchStatPoints(proMetrics, proMode, "attack", proGameWindow),
    defense: buildTeamPostMatchStatPoints(proMetrics, proMode, "defense", proGameWindow),
  }), [proGameWindow, proMetrics, proMode]);
  const proPlotPoints = memo<TeamQuadrantPoint[]>(() => {
    if (proPlot === "expected-points" || proPlot === "expected-points-conceded") {
      const defense = proPlot === "expected-points-conceded";
      return buildXPointsPlotPoints(proMetrics, proMode, defense ? "defense" : "attack", proGameWindow).map((point) => ({
        id: point.id,
        team: point.team,
        year: point.year,
        roundLabel: point.roundLabel,
        opponent: point.opponent,
        games: point.games,
        xValue: point.xValue,
        yValue: point.yValue,
        detail: `${defense ? "Defensive" : "Finishing"} delta ${point.performanceDelta >= 0 ? "+" : ""}${point.performanceDelta.toFixed(1)}`,
      }));
    }

    const source = proPlot === "contact-defense" || proPlot === "defense-rating" ? proModelStats.defense : proModelStats.attack;
    return source.flatMap((point): TeamQuadrantPoint[] => {
      const xValue = proPlot === "attacking-ruck"
        ? point.attackingRuckRating
        : proPlot === "defensive-ruck"
          ? point.defensiveRuckRating
          : proPlot === "ruck-dominance"
            ? point.ruckDominanceRating
            : proPlot === "ptb-rating"
              ? point.ptbRating
              : proPlot === "defense-rating"
                ? point.defenseRating
                : point.contactRating;
      const yValue = proPlot === "contact-defense" ? point.defenseRating : xValue;
      if (xValue === null || yValue === null) return [];
      return [{
        id: `${point.year}|${point.team}|${point.roundLabel}|${proPlot}`,
        team: point.team,
        year: point.year,
        roundLabel: point.roundLabel,
        opponent: point.opponent,
        games: point.games,
        xValue,
        yValue,
        detail: activeProPlot.description,
      }];
    });
  }, [activeProPlot.description, proGameWindow, proMetrics, proMode, proModelStats.attack, proModelStats.defense, proPlot]);
  const proIsXPoints = proPlot === "expected-points" || proPlot === "expected-points-conceded";
  const proIsConceded = proPlot === "expected-points-conceded";
  const proIsContactDefense = proPlot === "contact-defense";
  const proIsSingleAxis = !proIsXPoints && !proIsContactDefense;
  const proMetricName = proPlot === "attacking-ruck"
    ? "Attacking ruck rating"
    : proPlot === "defensive-ruck"
      ? "Defensive ruck rating"
      : proPlot === "ruck-dominance"
        ? "Ruck dominance rating"
        : proPlot === "ptb-rating"
          ? "Play-the-ball rating"
          : "Line Defense Rating";
  const proXAxisLabel = proPlot === "expected-points"
    ? proMode === "season" ? "AVERAGE XPOINTS PER GAME →" : "XPOINTS →"
    : proPlot === "expected-points-conceded"
      ? proMode === "season" ? "AVERAGE ACTUAL POINTS CONCEDED PER GAME →" : "ACTUAL POINTS CONCEDED →"
      : proPlot === "contact-defense"
        ? "CONTACT DISRUPTIONS ALLOWED PER 100 RUNS · BETTER →"
        : `${proMetricName.toUpperCase()} · BETTER ${proPlot === "ptb-rating" ? "←" : "→"}`;
  const proYAxisLabel = proPlot === "expected-points"
    ? proMode === "season" ? "AVERAGE ACTUAL POINTS PER GAME ↑" : "ACTUAL POINTS ↑"
    : proPlot === "expected-points-conceded"
      ? proMode === "season" ? "AVERAGE XPOINTS CONCEDED PER GAME ↑" : "XPOINTS CONCEDED ↑"
      : proPlot === "contact-defense"
        ? "LINE DEFENSE RATING · BETTER ↑"
        : "";
  const playerAttackData = memo(
    () => entity === "Players" && playerSection === "Attack" && isPlayerEfficiency
      ? playerPlotPositions.flatMap((position) => buildPlayerAttackPoints(currentPlayerPlotRows, position, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, gameWindow, playerPlotMode, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, isPlayerEfficiency, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const playerEfficiencyStat2Data = memo(
    () => entity === "Players" && playerSection === "Attack" && playerEfficiencyHasStat2
      ? playerPlotPositions.flatMap((position) => buildPlayerAttackPoints(currentPlayerPlotRows, position, playerEfficiencyBaseMetric, playerEfficiencyStat2, gameWindow, playerPlotMode, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, playerEfficiencyBaseMetric, playerEfficiencyHasStat2, playerEfficiencyStat2, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const playerFormPoints = memo(
    () => entity === "Players" && isPlayerForm
      ? playerPlotPositions.flatMap((position) => buildPlayerFormPoints(currentPlayerPlotRows, position, playerFormStat, playerFormPerStat, formWindow, minPriorGames, year))
      : [],
    [currentPlayerPlotRows, entity, formWindow, isPlayerForm, minPriorGames, playerFormPerStat, playerFormStat, playerPlotPositions, year]
  );
  const playerVariancePoints = memo(
    () => entity === "Players" && isPlayerVariance
      ? playerPlotPositions.flatMap((position) => buildPlayerVariancePoints(currentPlayerPlotRows, position, playerVarianceStat, gameWindow, year, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, isPlayerVariance, playerMinimumGames, playerPlotPositions, playerVarianceStat, year]
  );
  const playerAttackComparisonData = memo(
    () => entity === "Players" && playerSection === "Attack" && !isPlayerEfficiency
      ? playerPlotPositions.flatMap((position) => buildPlayerAttackComparisonPoints(
          currentPlayerPlotRows,
          position,
          activePlayerComparisonXStat,
          effectivePlayerComparisonYStat,
          isPlayerTeamProportion ? "team-proportion" : isPlayerStatsTotals ? "totals" : "per-game",
          gameWindow,
          playerPlotMode,
          playerMinimumGames
        ))
      : [],
    [activePlayerComparisonXStat, currentPlayerPlotRows, effectivePlayerComparisonYStat, entity, gameWindow, isPlayerEfficiency, isPlayerStatsTotals, isPlayerTeamProportion, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const playerVsTeamPoints = memo(
    () => entity === "Players" && isPlayerVsTeam
      ? playerPlotPositions.flatMap((position) => buildPlayerVsTeamPoints(
          currentPlayerPlotRows,
          currentRows,
          position,
          playerVsTeamStat,
          playerVsTeamTeamStat,
          effectivePlayerVsTeamPlayer,
          gameWindow,
          playerMinimumGames
        ))
      : [],
    [currentPlayerPlotRows, currentRows, effectivePlayerVsTeamPlayer, entity, gameWindow, isPlayerVsTeam, playerMinimumGames, playerPlotPositions, playerVsTeamStat, playerVsTeamTeamStat]
  );
  const playerDefenceData = memo(
    () => entity === "Players" && playerSection === "Defense"
      ? playerPlotPositions.flatMap((position) => buildPlayerDefencePoints(currentPlayerPlotRows, position, gameWindow, playerPlotMode, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const halvesPairings = memo(
    () => entity === "Players" && playerSection === "Other"
      ? buildHalvesPairingPoints(currentPlayerRows, halvesPairingStat, halvesPairingSort, gameWindow, playerMinimumGames)
      : [],
    [currentPlayerRows, entity, gameWindow, halvesPairingSort, halvesPairingStat, playerMinimumGames, playerSection]
  );
  const playerAttackPoints = memo<TeamQuadrantPoint[]>(() => {
    const stat2ById = new Map(playerEfficiencyStat2Data.map((point) => [point.id, point.efficiencyValue]));
    return playerAttackData.flatMap((point) => {
      const stat2Value = stat2ById.get(point.id);
      if (playerEfficiencyHasStat2 && stat2Value == null) return [];
      return [{
        id: point.id,
        team: point.player,
        year,
        roundLabel: point.roundLabel,
        opponent: point.opponent,
        games: point.games,
        xValue: point.efficiencyValue,
        yValue: playerEfficiencyShowsVolume ? point.volumeValue : playerEfficiencyHasStat2 ? stat2Value ?? 0 : point.efficiencyValue,
        detail: isPlayerGameMode ? `${point.team} · ${point.averageMinutes.toFixed(0)} mins` : `${point.team} · ${point.averageMinutes.toFixed(1)} avg mins${point.isPer80 ? "" : ` · ${point.usualMinutes.toFixed(1)} usual mins`}`,
      }];
    });
  }, [isPlayerGameMode, playerAttackData, playerEfficiencyHasStat2, playerEfficiencyShowsVolume, playerEfficiencyStat2Data, year]);
  const playerAttackComparisonPoints = memo<TeamQuadrantPoint[]>(() => playerAttackComparisonData.map((point) => ({
    id: point.id,
    team: point.player,
    year,
    roundLabel: point.roundLabel,
    opponent: point.opponent,
    games: point.games,
    xValue: point.xValue,
    yValue: point.yValue,
    detail: point.team,
  })), [playerAttackComparisonData, year]);
  const playerDefencePoints = memo<TeamQuadrantPoint[]>(() => playerDefenceData.map((point) => ({
    id: point.id,
    team: point.player,
    year,
    roundLabel: point.roundLabel,
    opponent: point.opponent,
    games: point.games,
    xValue: point.tacklesValue,
    yValue: point.tackleEfficiency,
    detail: isPlayerGameMode ? `${point.team} · ${point.averageMinutes.toFixed(0)} mins` : `${point.team} · ${point.averageMinutes.toFixed(1)} avg mins${point.isPer80 ? "" : ` · ${point.usualMinutes.toFixed(1)} usual mins`}`,
  })), [isPlayerGameMode, playerDefenceData, year]);
  const playerPointImages = memo(() => Object.fromEntries(
    [...playerAttackData, ...playerAttackComparisonData, ...playerDefenceData].flatMap((point) => {
      const image = competitionPlayerFaceImages[playerTeamImageKey(point.player, point.team)]
        ?? activePlayerFaceImages[normalisePlayerName(point.player)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, competitionPlayerFaceImages, playerAttackComparisonData, playerAttackData, playerDefenceData]);
  const playerVsTeamPointImages = memo(() => Object.fromEntries(
    playerVsTeamPoints.flatMap((point) => {
      const image = activePlayerFaceImages[normalisePlayerName(point.team)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, playerVsTeamPoints]);
  const playerVariancePointImages = memo(() => Object.fromEntries(
    playerVariancePoints.flatMap((point) => {
      const image = activePlayerFaceImages[normalisePlayerName(point.team)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, playerVariancePoints]);
  const playerFormPointImages = memo(() => Object.fromEntries(
    playerFormPoints.flatMap((point) => {
      const image = activePlayerFaceImages[normalisePlayerName(point.team)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, playerFormPoints]);
  const teamFormPoints = memo(
    () => entity === "Teams" && isTeamForm
      ? buildTeamFormPoints(currentRows, teamFormStat, teamFormPerStat, formWindow, minPriorGames, year)
      : [],
    [currentRows, entity, formWindow, isTeamForm, minPriorGames, teamFormPerStat, teamFormStat, year]
  );
  const points = memo<TeamQuadrantPoint[]>(() => {
    if (isAttack || isTeamDefenceStatsConceded || isTeamDefenceEfficiency) {
      const sourcePoints = isAttack ? attackPoints : concededPoints;
      const modelPoints = isAttack ? teamModelStats.attack : teamModelStats.defense;
      return sourcePoints.flatMap((point): TeamQuadrantPoint[] => {
        const modelPoint = modelPoints.get(teamModelPointKey(point.team, point.year, point.roundLabel));
        const statsPoint: TeamStatsRatingPoint = {
          ...point,
          attackingRuckRating: modelPoint?.attackingRuckRating ?? null,
          defensiveRuckRating: modelPoint?.defensiveRuckRating ?? null,
          ruckDominanceRating: modelPoint?.ruckDominanceRating ?? null,
          ptbRating: modelPoint?.ptbRating ?? null,
          contactRating: modelPoint?.contactRating ?? null,
          defenseRating: modelPoint?.defenseRating ?? null,
        };
        const efficiencyBase = point.totals[TEAM_EFFICIENCY_BASE_TOTALS[activeTeamEfficiencyBaseMetric]];
        const efficiencyOutput = point.totals[activeTeamEfficiencyOutputMetric];
        const efficiencyValue = efficiencyBase > 0 ? efficiencyOutput / efficiencyBase : 0;
        const xValue = isTeamEfficiency ? efficiencyValue : activeTeamXMeta.value(statsPoint);
        const yValue = isTeamEfficiency && activeTeamEfficiencyShowsVolume ? efficiencyBase / point.games : isTeamEfficiency ? efficiencyValue : activeTeamYMeta.value(statsPoint);
        if (xValue === null || yValue === null) return [];
        return [{
          id: point.id,
          team: point.team,
          year: point.year,
          roundLabel: point.roundLabel,
          opponent: point.opponent,
          games: point.games,
          xValue,
          yValue,
          detail: `${point.runs.toFixed(0)} ${isAttack ? "team" : "opponent"} runs`,
        }];
      });
    }
    if (isRuckDominancePlot) {
      return [...teamModelStats.attack.values()].flatMap((point): TeamQuadrantPoint[] => point.ruckDominanceRating === null ? [] : [{
        id: `${point.year}|${point.team}|${point.roundLabel}|ruck-dominance`,
        team: point.team,
        year: point.year,
        roundLabel: point.roundLabel,
        opponent: point.opponent,
        games: point.games,
        xValue: point.ruckDominanceRating,
        yValue: point.ruckDominanceRating,
        detail: "Combined attacking and defensive ruck performance",
      }]);
    }
    if (isForVsAgainstPlot) {
      const againstById = new Map(concededPoints.map((point) => [point.id, point]));
      return attackPoints.flatMap((forPoint): TeamQuadrantPoint[] => {
        const againstPoint = againstById.get(forPoint.id);
        if (!againstPoint) return [];
        const xValue = teamForMeta.value(forPoint as TeamStatsRatingPoint);
        const yValue = teamAgainstMeta.value(againstPoint as TeamStatsRatingPoint);
        if (xValue === null || yValue === null) return [];
        return [{
          id: `${forPoint.id}|for-against`,
          team: forPoint.team,
          year: forPoint.year,
          roundLabel: forPoint.roundLabel,
          opponent: forPoint.opponent,
          games: forPoint.games,
          xValue,
          yValue,
          detail: `${teamForStat} for · ${teamAgainstStat} against`,
        }];
      });
    }
    return defencePoints.map((point) => ({
      id: point.id,
      team: point.team,
      year: point.year,
      roundLabel: point.roundLabel,
      opponent: point.opponent,
      games: point.games,
      xValue: point.contactRating,
      yValue: point.defenseRating,
      detail: `Expected LB ${point.expectedLineBreaks.toFixed(1)} · Allowed ${point.actualLineBreaks.toFixed(1)}`,
    }));
  }, [activeTeamEfficiencyBaseMetric, activeTeamEfficiencyOutputMetric, activeTeamEfficiencyShowsVolume, activeTeamXMeta, activeTeamYMeta, attackPoints, concededPoints, defencePoints, isAttack, isForVsAgainstPlot, isRuckDominancePlot, isTeamDefenceEfficiency, isTeamDefenceStatsConceded, isTeamEfficiency, teamAgainstMeta, teamAgainstStat, teamForMeta, teamForStat, teamModelStats.attack, teamModelStats.defense]);
  const teamVariancePoints = memo<TeamQuadrantPoint[]>(() => {
    if (entity !== "Teams" || !isTeamVariance) return [];
    const games = buildAttackRatingPoints(currentRows, "games", gameWindow);
    const groups = new Map<string, AttackRatingPoint[]>();
    for (const game of games) groups.set(game.team, [...(groups.get(game.team) ?? []), game]);
    const meta = TEAM_ATTACK_STAT_META[teamVarianceStat];
    return [...groups.entries()].flatMap(([team, teamGames]): TeamQuadrantPoint[] => {
      if (teamGames.length < (gameWindow ?? 4)) return [];
      const values = teamGames.flatMap((game) => {
        const value = meta.value(game as TeamStatsRatingPoint);
        return value !== null && Number.isFinite(value) ? [value] : [];
      });
      if (values.length !== teamGames.length) return [];
      return [{
        id: `${year}|${team}|variance|${teamVarianceStat}`,
        team,
        year,
        roundLabel: "Season",
        opponent: null,
        games: values.length,
        xValue: populationStandardDeviation(values),
        yValue: 0,
        detail: `${teamVarianceStat} match-to-match standard deviation`,
      }];
    }).sort((left, right) => left.xValue - right.xValue || left.team.localeCompare(right.team));
  }, [currentRows, entity, gameWindow, isTeamVariance, teamVarianceStat, year]);
  const rawPlottedTeamPoints = isTeamVariance ? teamVariancePoints : isTeamForm ? teamFormPoints : isXPoints ? xPointsScatterPoints : points;
  const plottedTeamPoints = memo(
    () => mode === "games" && selectedTeam !== "All teams"
      ? rawPlottedTeamPoints.filter((point) => point.team === selectedTeam)
      : rawPlottedTeamPoints,
    [mode, rawPlottedTeamPoints, selectedTeam]
  );
  const teamScatterAriaLabel = isAttackXPoints
    ? "Expected points against actual points scatter plot"
    : isDefenseXPoints
      ? "Actual points conceded against expected points conceded scatter plot"
      : isTeamForm
        ? `${teamFormStat} prior average against L${formWindow} form scatter plot`
      : isTeamVariance
        ? `Team ${teamVarianceStat.toLowerCase()} standard deviation dot plot`
      : isTeamDefenceEfficiency
        ? teamDefenceEfficiencyShowsVolume
          ? `${activeTeamEfficiencyOutputMetric} conceded per ${teamEfficiencyUnit} against ${activeTeamEfficiencyBaseMetric} volume defensive efficiency scatter plot`
          : `${activeTeamEfficiencyOutputMetric} conceded per ${teamEfficiencyUnit} defensive efficiency dot plot`
      : isTeamAttackEfficiency
        ? teamEfficiencyShowsVolume
          ? `${activeTeamEfficiencyOutputMetric} per ${teamEfficiencyUnit} against ${activeTeamEfficiencyBaseMetric} volume attacking efficiency scatter plot`
          : `${activeTeamEfficiencyOutputMetric} per ${teamEfficiencyUnit} attacking efficiency dot plot`
        : isRuckDominancePlot
          ? "Ruck Dominance Rating dot plot"
        : isForVsAgainstPlot
          ? `${teamForStat} for against ${teamAgainstStat} against scatter plot`
        : isTeamSingleStat
          ? `${activeTeamXDisplayName} dot plot`
          : isTeamDefenceStatsConceded
            ? `${activeTeamXDisplayName} against ${activeTeamYDisplayName} scatter plot`
            : isAttack
              ? `${teamAttackXStat} against ${effectiveTeamAttackYStat} scatter plot`
            : "Contact disruptions against line defense rating scatter plot";
  const teamXAxisLabel = isAttackXPoints
    ? mode === "season" ? "AVERAGE XPOINTS PER GAME →" : "XPOINTS →"
    : isDefenseXPoints
      ? mode === "season" ? "AVERAGE ACTUAL POINTS CONCEDED PER GAME →" : "ACTUAL POINTS CONCEDED →"
      : isTeamForm
        ? `PRIOR ${teamFormStat.toUpperCase()}${teamFormPerStat === "None" ? " PER GAME" : ` PER ${teamFormPerStat.toUpperCase()}`} →`
      : isTeamVariance
        ? `${teamVarianceStat.toUpperCase()} STANDARD DEVIATION · LOWER IS BETTER →`
      : isTeamDefenceEfficiency
        ? `${activeTeamEfficiencyOutputMetric.toUpperCase()} CONCEDED PER ${teamEfficiencyUnit.toUpperCase()} · BETTER →`
      : isTeamAttackEfficiency
        ? `${activeTeamEfficiencyOutputMetric.toUpperCase()} PER ${teamEfficiencyUnit.toUpperCase()} · BETTER →`
        : isRuckDominancePlot
          ? "RUCK DOMINANCE RATING · BETTER →"
        : isForVsAgainstPlot
          ? `${teamForMeta.axisLabel} FOR · ${teamForHigherIsBetter ? "BETTER →" : "BETTER ←"}`
        : isTeamDefenceStatsConceded
          ? `${defenceStatAxisLabel(activeTeamXStat as TeamDefenceConcededStat, activeTeamXMeta.axisLabel)} · BETTER →`
          : isAttack
            ? `${teamAttackXMeta.axisLabel} · BETTER →`
            : "CONTACT DISRUPTIONS ALLOWED PER 100 RUNS · BETTER →";
  const teamYAxisLabel = isAttackXPoints
    ? mode === "season" ? "AVERAGE ACTUAL POINTS PER GAME ↑" : "ACTUAL POINTS ↑"
    : isDefenseXPoints
      ? mode === "season" ? "AVERAGE XPOINTS CONCEDED PER GAME ↑" : "XPOINTS CONCEDED ↑"
      : isTeamForm
        ? `L${formWindow} ${teamFormStat.toUpperCase()}${teamFormPerStat === "None" ? " PER GAME" : ` PER ${teamFormPerStat.toUpperCase()}`} ↑`
      : isTeamSingleStat
        ? ""
        : isTeamEfficiency
        ? `${activeTeamEfficiencyBaseMetric.toUpperCase()} ${isTeamDefenceEfficiency ? "FACED " : ""}PER GAME · MORE ↑`
        : isRuckDominancePlot
          ? "Ruck Dominance Rating"
        : isForVsAgainstPlot
          ? `${teamAgainstMeta.axisLabel} AGAINST · ${teamAgainstHigherIsBetter ? "BETTER ↑" : "BETTER ↓"}`
        : isTeamDefenceStatsConceded
          ? `${defenceStatAxisLabel(effectiveTeamYStat as TeamDefenceConcededStat, activeTeamYMeta.axisLabel)} · BETTER ${activeTeamYHigherIsBetter ? "↑" : "↓"}`
          : isAttack
            ? `${teamAttackYMeta.axisLabel} · BETTER ${teamAttackYHigherIsBetter ? "↑" : "↓"}`
            : "LINE DEFENSE RATING · BETTER ↑";
  const teamXMetricLabel = isAttackXPoints
    ? "xPoints"
    : isDefenseXPoints
      ? "Actual conceded"
      : isTeamForm
        ? "Prior"
      : isTeamVariance
        ? `${teamVarianceStat} SD`
      : isTeamDefenceEfficiency
        ? `${activeTeamEfficiencyOutputMetric} conceded/${teamEfficiencyUnit}`
      : isTeamAttackEfficiency
        ? `${activeTeamEfficiencyOutputMetric}/${teamEfficiencyUnit}`
        : isForVsAgainstPlot
          ? `${teamForMeta.metricLabel} for`
        : isTeamDefenceStatsConceded
          ? activeTeamXDisplayName
          : isAttack ? teamAttackXMeta.metricLabel : "Contact";
  const teamYMetricLabel = isAttackXPoints
    ? "Actual points"
    : isDefenseXPoints
      ? "xPoints conceded"
      : isTeamForm
        ? `L${formWindow}`
      : isTeamSingleStat
        ? ""
        : isTeamEfficiency
        ? `${activeTeamEfficiencyBaseMetric}${isTeamDefenceEfficiency ? " faced" : ""}/game`
        : isForVsAgainstPlot
          ? `${teamAgainstMeta.metricLabel} against`
        : isTeamDefenceStatsConceded
          ? activeTeamYDisplayName
          : isAttack ? teamAttackYMeta.metricLabel : "Line Defense Rating";
  const teamGameRSquared = memo(
    () => mode === "games" && !isTeamSingleStat ? coefficientOfDetermination(plottedTeamPoints) : null,
    [isTeamSingleStat, mode, plottedTeamPoints]
  );
  const playerPlotTitle = playerSection === "Other"
    ? `${halvesPairingStat} contribution — halves pairings`
    : playerSection === "Defense"
      ? `Tackles vs tackle efficiency — ${playerPositionDisplay}`
      : isPlayerForm
        ? `${playerFormStat}${playerFormPerStat === "None" ? "" : ` per ${playerFormPerStat.toLowerCase()}`} — ${playerPositionDisplay} · L${formWindow} form`
        : isPlayerEfficiency
          ? playerEfficiencyShowsVolume
            ? `${playerEfficiencyOutputMetric} efficiency vs ${playerEfficiencyBaseMetric} volume — ${playerPositionDisplay}`
            : playerEfficiencyHasStat2
              ? `${playerEfficiencyOutputMetric} vs ${playerEfficiencyStat2} per ${playerEfficiencyUnit} — ${playerPositionDisplay}`
              : `${playerEfficiencyOutputMetric} per ${playerEfficiencyUnit} — ${playerPositionDisplay}`
        : isPlayerVariance
          ? `${playerVarianceStat} variance — ${playerPositionDisplay}`
        : isPlayerVsTeam
          ? `${playerVsTeamStat} vs team ${playerVsTeamTeamStat.toLowerCase()} — ${effectivePlayerVsTeamPlayer === "All players" ? playerPositionDisplay : effectivePlayerVsTeamPlayer}`
        : isPlayerTeamProportion
          ? activePlayerComparisonYStat === "None"
            ? `${activePlayerComparisonXStat} team share — ${playerPositionDisplay}`
            : `${activePlayerComparisonXStat} vs ${effectivePlayerComparisonYStat} team share — ${playerPositionDisplay}`
          : activePlayerComparisonYStat === "None"
            ? `${activePlayerComparisonXStat} — ${playerPositionDisplay}`
            : `${activePlayerComparisonXStat} vs ${effectivePlayerComparisonYStat} — ${playerPositionDisplay}`;
  const teamPlotTitle = isTeamAttackEfficiencyHeatmap ? "Team efficiency heatmap — For" : isTeamDefenceEfficiencyHeatmap ? "Team efficiency heatmap — Against" : isAttackHeatmap ? "Team heatmap — For" : isMatchupHeatmap ? "Team heatmap — Against" : isOther
    ? isForVsAgainstPlot
      ? `${teamForStat} for vs ${teamAgainstStat} against`
      : isTeamSharePlot
        ? `${teamShareMetric} share by starting position`
        : "Ruck dominance rating"
    : isAttack
      ? isAttackXPoints
        ? "Expected points vs actual points"
        : isTeamForm
          ? `${teamFormStat}${teamFormPerStat === "None" ? "" : ` per ${teamFormPerStat.toLowerCase()}`} — Teams · L${formWindow} form`
        : isTeamAttackEfficiency
          ? `${activeTeamEfficiencyOutputMetric} per ${teamEfficiencyUnit}`
          : isTeamVariance
            ? `${teamVarianceStat} variance — Teams`
          : activeTeamYStat === "None"
            ? activeTeamXDisplayName
            : `${activeTeamXDisplayName} vs ${activeTeamYDisplayName}`
      : isDefenseXPoints
        ? "Actual points conceded vs expected points conceded"
        : isTeamDefenceEfficiency
          ? `${activeTeamEfficiencyOutputMetric} conceded per ${teamEfficiencyUnit} faced`
          : isTeamDefenceStatsConceded
            ? activeTeamYStat === "None"
              ? activeTeamXDisplayName
              : `${activeTeamXDisplayName} vs ${activeTeamYDisplayName}`
            : "Contact vs line defense rating";
  const playerPlotDisplayTitle = `${playerPlotTitle} ${year}${gameWindow !== null && !isPlayerForm ? ` · L${gameWindow}` : ""}`;
  const teamPlotDisplayTitle = `${teamPlotTitle} ${year}${gameWindow !== null && !isTeamForm ? ` · L${gameWindow}` : ""}`;
  const proPlotDisplayTitle = `${activeProPlot.title} ${proYear}${proGameWindow !== null ? ` · L${proGameWindow}` : ""}`;
  const playerScatterProps: TeamQuadrantScatterProps = {
    points: isPlayerVariance ? playerVariancePoints : isPlayerVsTeam ? playerVsTeamPoints : isPlayerForm ? playerFormPoints : playerSection === "Defense" ? playerDefencePoints : isPlayerEfficiency ? playerAttackPoints : playerAttackComparisonPoints,
    teamLogos: {},
    useLogos: false,
    pointImages: isPlayerVariance ? playerVariancePointImages : isPlayerVsTeam ? playerVsTeamPointImages : isPlayerForm ? playerFormPointImages : playerPointImages,
    searchEntityLabel: "players",
    emptyMessage: isPlayerVariance ? `No ${playerPositionDisplayLower} have ${playerMinimumGames} qualifying games for a variance calculation.` : isPlayerVsTeam ? `No matched player and team games are available for ${effectivePlayerVsTeamPlayer === "All players" ? playerPositionDisplayLower : effectivePlayerVsTeamPlayer}.` : isPlayerForm ? `No ${playerPositionDisplayLower} have L${formWindow} plus ${minPriorGames} prior games this season.` : round !== "all" ? `No ${playerPositionDisplayLower} recorded a qualifying appearance in Round ${round}.` : `No ${playerPositionDisplayLower} have ${playerMinimumGames} qualifying games this season.`,
    ariaLabel: isPlayerVariance
                    ? `${playerPositionDisplay} ${playerVarianceStat.toLowerCase()} standard deviation dot plot`
                    : isPlayerVsTeam
                    ? `${effectivePlayerVsTeamPlayer === "All players" ? playerPositionDisplay : effectivePlayerVsTeamPlayer} player ${playerVsTeamStat.toLowerCase()} against team ${playerVsTeamTeamStat.toLowerCase()} scatter plot`
                    : isPlayerForm
                    ? `${playerPositionDisplay} ${playerFormStat.toLowerCase()} prior average against L${formWindow} form scatter plot`
                    : playerSection === "Defense"
                    ? `${playerPositionDisplay} tackles against tackle efficiency scatter plot`
                    : isPlayerEfficiency
                      ? playerEfficiencyShowsVolume
                        ? `${playerPositionDisplay} ${playerEfficiencyOutputMetric.toLowerCase()} per ${playerEfficiencyUnit} efficiency against ${playerEfficiencyBaseMetric.toLowerCase()} volume scatter plot`
                        : playerEfficiencyHasStat2
                          ? `${playerPositionDisplay} ${playerEfficiencyOutputMetric.toLowerCase()} against ${playerEfficiencyStat2.toLowerCase()} per ${playerEfficiencyUnit} efficiency scatter plot`
                          : `${playerPositionDisplay} ${playerEfficiencyOutputMetric.toLowerCase()} per ${playerEfficiencyUnit} efficiency dot plot`
                      : isPlayerSingleStat
                        ? `${playerPositionDisplay} ${activePlayerComparisonXStat.toLowerCase()} ${isPlayerTeamProportion ? "team proportion" : isPlayerStatsTotals ? "totals" : playerUsesPer80 ? "per 80 minutes" : "per qualifying game"} dot plot`
                        : `${playerPositionDisplay} ${activePlayerComparisonXStat.toLowerCase()} against ${effectivePlayerComparisonYStat.toLowerCase()} ${isPlayerTeamProportion ? "team proportion" : isPlayerStatsTotals ? "totals" : playerUsesPer80 ? "per 80 minutes" : "per qualifying game"} scatter plot`,
    xAxisLabel: withGameWindow(isPlayerVariance
                    ? `${playerVarianceStat.toUpperCase()} STANDARD DEVIATION · LOWER IS BETTER →`
                    : isPlayerVsTeam
                    ? `TEAM ${playerVsTeamTeamStat.toUpperCase()} PER MATCH →`
                    : isPlayerForm
                    ? `PRIOR ${playerFormStat.toUpperCase()}${playerFormPerStat === "None" ? " PER GAME" : ` PER ${playerFormPerStat.toUpperCase()}`} →`
                    : playerSection === "Defense"
                    ? playerUsesPer80 ? "TACKLES PER 80 MINUTES · MORE →" : "TACKLES PER QUALIFYING GAME · MORE →"
                    : isPlayerEfficiency
                      ? `${playerEfficiencyOutputMetric.toUpperCase()} PER ${playerEfficiencyUnit.toUpperCase()} · ${playerEfficiencyHigherIsBetter ? "BETTER" : "WORSE"} →`
                      : playerComparisonXIsPassRunRatio
                        ? "PASS TO RUN RATIO · HIGHER →"
                      : playerComparisonXIsPtbSpeed
                        ? "PLAY-THE-BALL SPEED · AVERAGE SECONDS · FASTER ←"
                      : playerComparisonXIsTackleEfficiency
                        ? "TACKLE EFFICIENCY · % · BETTER →"
                        : `${activePlayerComparisonXStat.toUpperCase()} ${isPlayerTeamProportion ? "TEAM SHARE · %" : isPlayerStatsTotals ? "TOTAL" : `PER ${playerUsesPer80 ? "80 MINUTES" : "QUALIFYING GAME"}`} →`, isPlayerForm ? null : gameWindow),
    yAxisLabel: withGameWindow(isPlayerVariance ? "" : isPlayerVsTeam ? `PLAYER ${playerVsTeamStat.toUpperCase()} PER MATCH ↑` : isPlayerForm ? `L${formWindow} ${playerFormStat.toUpperCase()}${playerFormPerStat === "None" ? " PER GAME" : ` PER ${playerFormPerStat.toUpperCase()}`} ↑` : playerSection === "Defense" ? "TACKLE EFFICIENCY · BETTER ↑" : isPlayerSingleStat ? "" : isPlayerEfficiency ? playerEfficiencyHasStat2 ? `${playerEfficiencyStat2.toUpperCase()} PER ${playerEfficiencyUnit.toUpperCase()} · ${playerEfficiencyStat2HigherIsBetter ? "BETTER" : "WORSE"} ↑` : `${playerEfficiencyBaseMetric.toUpperCase()} PER ${playerEfficiencyUsesPer80 ? "80 MINUTES" : "QUALIFYING GAME"} · MORE ↑` : playerComparisonYIsPassRunRatio ? "PASS TO RUN RATIO · HIGHER ↑" : playerComparisonYIsPtbSpeed ? "PLAY-THE-BALL SPEED · AVERAGE SECONDS · SLOWER ↑" : playerComparisonYIsTackleEfficiency ? "TACKLE EFFICIENCY · % · BETTER ↑" : `${effectivePlayerComparisonYStat.toUpperCase()} ${isPlayerTeamProportion ? "TEAM SHARE · %" : isPlayerStatsTotals ? "TOTAL" : `PER ${playerUsesPer80 ? "80 MINUTES" : "QUALIFYING GAME"}`} ↑`, isPlayerForm ? null : gameWindow),
    xMetricLabel: isPlayerVariance ? `${playerVarianceStat} SD` : isPlayerVsTeam ? `Team ${playerVsTeamTeamStat}` : isPlayerForm ? "Prior" : playerSection === "Defense" ? playerUsesPer80 ? "Tackles/80" : "Tackles/game" : isPlayerEfficiency ? `${playerEfficiencyOutputMetric}/${playerEfficiencyUnit}` : playerComparisonXIsPassRunRatio ? "Pass/run" : playerComparisonXIsPtbSpeed ? "PTB speed" : `${activePlayerComparisonXStat}${isPlayerTeamProportion ? " share" : isPlayerStatsTotals ? " total" : playerUsesPer80 ? "/80" : "/game"}`,
    yMetricLabel: isPlayerVariance ? "" : isPlayerVsTeam ? `Player ${playerVsTeamStat}` : isPlayerForm ? `L${formWindow}` : playerSection === "Defense" ? "Tackle efficiency" : isPlayerEfficiency ? playerEfficiencyHasStat2 ? `${playerEfficiencyStat2}/${playerEfficiencyUnit}` : `${playerEfficiencyBaseMetric}/${playerEfficiencyUsesPer80 ? "80" : "game"}` : isPlayerSingleStat ? "" : playerComparisonYIsPassRunRatio ? "Pass/run" : playerComparisonYIsPtbSpeed ? "PTB speed" : `${effectivePlayerComparisonYStat}${isPlayerTeamProportion ? " share" : isPlayerStatsTotals ? " total" : playerUsesPer80 ? "/80" : "/game"}`,
    xValueSuffix: isPlayerVariance ? playerVarianceStat === "Play-the-ball speed" ? "s" : "" : isPlayerVsTeam ? playerVsTeamTeamStat === "Possession" || playerVsTeamTeamStat === "Completion rate" ? "%" : playerVsTeamTeamStat === "PTB" ? "s" : "" : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? "s" : "" : isPlayerTeamProportion || playerComparisonXIsTackleEfficiency ? "%" : playerComparisonXIsPtbSpeed ? "s" : "",
    yValueSuffix: isPlayerVariance ? "" : isPlayerVsTeam ? playerVsTeamStat === "Play-the-ball speed" ? "s" : "" : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? "s" : "" : playerSection === "Defense" || isPlayerTeamProportion || playerComparisonYIsTackleEfficiency ? "%" : playerComparisonYIsPtbSpeed ? "s" : "",
    xValueDecimals: isPlayerVariance ? playerVarianceStat === "Play-the-ball speed" ? 2 : 1 : isPlayerVsTeam ? playerVsTeamTeamStat === "PTB" || playerVsTeamTeamStat === "Pass to run ratio" ? 2 : 1 : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? 2 : playerFormPerStat === "None" ? 1 : 2 : isPlayerEfficiency ? playerEfficiencyYDecimals : playerComparisonXIsPtbSpeed || playerComparisonXIsPassRunRatio ? 2 : playerComparisonXIsTackleEfficiency ? 1 : isPlayerStatsTotals ? 0 : 1,
    yValueDecimals: isPlayerVsTeam ? playerVsTeamStat === "Play-the-ball speed" || playerVsTeamStat === "Pass to run ratio" ? 2 : 1 : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? 2 : playerFormPerStat === "None" ? 1 : 2 : playerSection === "Defense" ? 1 : isPlayerEfficiency ? playerEfficiencyHasStat2 ? playerEfficiencyStat2Decimals : 1 : playerComparisonYIsPtbSpeed || playerComparisonYIsPassRunRatio ? 2 : playerComparisonYIsTackleEfficiency ? 1 : isPlayerStatsTotals ? 0 : 1,
    xHigherIsBetter: isPlayerVariance ? false : isPlayerForm || playerSection !== "Attack" || (isPlayerVsTeam ? teamStatHigherIsBetter(playerVsTeamTeamStat, false) : isPlayerEfficiency ? playerEfficiencyHigherIsBetter : playerComparisonXHigherIsBetter),
    yHigherIsBetter: playerSection !== "Attack" || (isPlayerVsTeam ? !LOWER_IS_BETTER_STATS.has(playerVsTeamStat) : isPlayerEfficiency ? playerEfficiencyHasStat2 ? playerEfficiencyStat2HigherIsBetter : true : playerComparisonYHigherIsBetter),
    quadrants: isPlayerVsTeam ? comparisonQuadrants(`Team ${playerVsTeamTeamStat}`, `Player ${playerVsTeamStat}`, "", teamStatHigherIsBetter(playerVsTeamTeamStat, false)) : playerSection === "Defense" ? PLAYER_TACKLE_QUADRANTS : isPlayerEfficiency ? playerEfficiencyHasStat2 ? comparisonQuadrants(playerEfficiencyOutputMetric, playerEfficiencyStat2, " efficiency", playerEfficiencyHigherIsBetter) : PLAYER_EFFICIENCY_QUADRANTS : playerComparisonQuadrants,
    minXPadding: isPlayerVariance ? 0.1 : isPlayerEfficiency ? playerEfficiencyMinYPadding : isPlayerTeamProportion ? 0.5 : 1,
    minYPadding: playerSection === "Defense" ? 2 : isPlayerEfficiency && playerEfficiencyShowsVolume ? 1 : isPlayerEfficiency && playerEfficiencyHasStat2 ? playerEfficiencyStat2.includes("metres") ? 0.2 : 0.01 : isPlayerEfficiency ? playerEfficiencyMinYPadding : isPlayerTeamProportion ? 0.5 : 1,
    singleAxis: isPlayerForm || isPlayerVsTeam ? false : isPlayerSingleStat,
    comparisonLine: isPlayerForm,
    comparisonHigherIsBetter: !LOWER_IS_BETTER_STATS.has(playerFormStat),
    uniformPointColor: isPlayerVsTeam || (!isPlayerVariance && !isPlayerForm && playerPlotMode === "games"),
  };

  const teamScatterProps: TeamQuadrantScatterProps = {
    points: plottedTeamPoints,
    teamLogos: teamLogos,
    ariaLabel: teamScatterAriaLabel,
    xAxisLabel: withGameWindow(teamXAxisLabel, isTeamForm ? null : gameWindow),
    yAxisLabel: withGameWindow(teamYAxisLabel, isTeamForm ? null : gameWindow),
    xMetricLabel: teamXMetricLabel,
    yMetricLabel: teamYMetricLabel,
    xValueSuffix: isTeamVariance && (teamVarianceStat === "Possession" || teamVarianceStat === "Completion rate") ? "%" : teamXValueSuffix,
    yValueSuffix: teamYValueSuffix,
    xValueDecimals: isTeamVariance ? teamVarianceStat === "PTB" || teamVarianceStat === "Pass to run ratio" ? 2 : 1 : isTeamForm ? teamFormPerStat === "None" ? 1 : 2 : isTeamEfficiency ? teamEfficiencyYDecimals : isForVsAgainstPlot && teamForStat === "PTB" ? 2 : isTeamStatsComparison && activeTeamXStat === "PTB" ? 2 : 1,
    yValueDecimals: isTeamForm ? teamFormPerStat === "None" ? 1 : 2 : isForVsAgainstPlot && teamAgainstStat === "PTB" ? 2 : isTeamStatsComparison && effectiveTeamYStat === "PTB" ? 2 : 1,
    comparisonLine: isXPoints || isTeamForm,
    comparisonHigherIsBetter: !LOWER_IS_BETTER_STATS.has(teamFormStat),
    rSquared: teamGameRSquared,
    colorByQuadrant: isAttack || isTeamDefenceStatsConceded || isTeamDefenceEfficiency || isForVsAgainstPlot,
    uniformPointColor: !isTeamVariance && !isTeamForm && mode === "games",
    xHigherIsBetter: isTeamVariance ? false : isTeamForm || isXPoints || isRuckDominancePlot || isTeamAttackEfficiency || (isForVsAgainstPlot && teamForHigherIsBetter) || (isTeamStatsComparison && activeTeamXHigherIsBetter),
    yHigherIsBetter: isForVsAgainstPlot ? teamAgainstHigherIsBetter : isTeamStatsComparison ? activeTeamYHigherIsBetter : true,
    quadrants: isXPoints ? XPOINTS_QUADRANTS : isForVsAgainstPlot ? teamForAgainstQuadrants : isTeamDefenceEfficiency ? DEFENSIVE_EFFICIENCY_QUADRANTS : isTeamAttackEfficiency ? PLAYER_EFFICIENCY_QUADRANTS : isTeamDefenceStatsConceded ? teamDefenceQuadrants : isAttack ? teamAttackQuadrants : DEFENCE_QUADRANTS,
    minXPadding: isTeamVariance ? 0.1 : isXPoints ? 2 : isForVsAgainstPlot ? teamForMeta.minPadding : isTeamEfficiency ? activeTeamEfficiencyOutputMetric.includes("metres") ? 0.2 : 0.01 : isTeamStatsComparison ? activeTeamXMeta.minPadding : 2,
    minYPadding: isXPoints ? 2 : isForVsAgainstPlot ? teamAgainstMeta.minPadding : isTeamEfficiency && activeTeamEfficiencyShowsVolume ? 1 : isTeamEfficiency ? activeTeamEfficiencyOutputMetric.includes("metres") ? 0.2 : 0.01 : isTeamStatsComparison ? activeTeamYMeta.minPadding : 3,
    singleAxis: isTeamForm ? false : isTeamSingleStat,
  };

  const proScatterProps: TeamQuadrantScatterProps = {
    points: proPlotPoints,
    teamLogos: teamLogos,
    emptyMessage: "No model data is available for this selection.",
    ariaLabel: `${activeProPlot.title} ${proIsSingleAxis ? "dot" : "scatter"} plot`,
    xAxisLabel: withGameWindow(proXAxisLabel, proGameWindow),
    yAxisLabel: withGameWindow(proYAxisLabel, proGameWindow),
    xMetricLabel: proIsXPoints ? proIsConceded ? "Actual points conceded" : "xPoints" : proIsContactDefense ? "Contact disruptions allowed" : proMetricName,
    yMetricLabel: proIsXPoints ? proIsConceded ? "xPoints conceded" : "Actual points" : proIsContactDefense ? "Line Defense Rating" : "",
    xValueDecimals: 1,
    yValueDecimals: 1,
    comparisonLine: proIsXPoints,
    colorByQuadrant: proIsXPoints || proIsContactDefense,
    uniformPointColor: proMode === "games",
    xHigherIsBetter: !proIsConceded && !proIsContactDefense && proPlot !== "ptb-rating",
    yHigherIsBetter: !proIsConceded,
    quadrants: proIsConceded ? XPOINTS_CONCEDED_QUADRANTS : proIsXPoints ? XPOINTS_QUADRANTS : proIsContactDefense ? DEFENCE_QUADRANTS : comparisonQuadrants(proMetricName, proMetricName),
    minXPadding: proIsXPoints || proIsContactDefense ? 2 : 1,
    minYPadding: proIsXPoints || proIsContactDefense ? 2 : 1,
    singleAxis: proIsSingleAxis,
  };

  return { playerScatterProps, teamScatterProps, proScatterProps, activeAvailableYears, activeCompetitionQuery, dataKey, activeYearKey, roundOptions, proRoundOptions, selectedPlayerSeasonRows, selectedTeamSeasonRows, currentPlayerRows, competitionPlayerFaceImages, activePlayerFaceImages, currentTeamShareRows, currentPlayerPlotRows, currentRows, playerPlotPositions, playerPositionDisplay, playerPositionDisplayLower, playerVsTeamPlayerOptions, effectivePlayerVsTeamPlayer, teamFilterOptions, currentPostMatchMetrics, defencePoints, attackPoints, concededPoints, isAttack, isDefense, isOther, isAttackXPoints, isTeamForm, isTeamAttackEfficiency, isTeamVariance, teamEfficiencyShowsVolume, isTeamAttackStatComparison, isMatchupHeatmap, isAttackHeatmap, isTeamAttackEfficiencyHeatmap, isTeamDefenceEfficiencyHeatmap, isTeamEfficiencyHeatmap, isTeamPositionHeatmap, isTeamDefenceStatsConceded, isTeamDefenceEfficiency, teamDefenceEfficiencyShowsVolume, isRuckDominancePlot, isForVsAgainstPlot, isTeamSharePlot, isRoundByRound, activePlotView, isTeamStatsComparison, isTeamEfficiency, isDefenseXPoints, isXPoints, isModelPlot, teamAttackXMeta, effectiveTeamAttackYStat, teamAttackYMeta, teamAttackXHigherIsBetter, teamAttackYHigherIsBetter, teamForMeta, teamAgainstMeta, teamForHigherIsBetter, teamAgainstHigherIsBetter, teamForAgainstQuadrants, teamAttackQuadrants, activeTeamXStat, activeTeamYStat, isTeamSingleStat, effectiveTeamYStat, teamXValueSuffix, teamYValueSuffix, activeTeamXMeta, activeTeamYMeta, activeTeamXHigherIsBetter, activeTeamYHigherIsBetter, selectedModelStatLocked, modelPlotLocked, selectedModelStatName, activeTeamXDisplayName, activeTeamYDisplayName, activeTeamEfficiencyBaseMetric, activeTeamEfficiencyOutputMetric, activeTeamEfficiencyShowsVolume, teamDefenceQuadrants, teamEfficiencyUnit, teamEfficiencyYDecimals, playerUsesPer80, isPlayerEfficiency, isPlayerVariance, isPlayerForm, playerEfficiencyShowsVolume, playerEfficiencyHasStat2, playerEfficiencyUsesPer80, isPlayerTeamProportion, isPlayerVsTeam, isPlayerVsTeamSelected, isPlayerGameMode, playerMinimumGames, isPlayerStatsTotals, activePlayerComparisonXStat, activePlayerComparisonYStat, isPlayerSingleStat, effectivePlayerComparisonYStat, playerEfficiencyHigherIsBetter, playerEfficiencyStat2HigherIsBetter, playerComparisonXHigherIsBetter, playerComparisonYHigherIsBetter, playerComparisonXIsPtbSpeed, playerComparisonYIsPtbSpeed, playerComparisonXIsTackleEfficiency, playerComparisonYIsTackleEfficiency, playerComparisonXIsPassRunRatio, playerComparisonYIsPassRunRatio, playerComparisonQuadrants, playerEfficiencyUnit, playerEfficiencyMinYPadding, playerEfficiencyYDecimals, playerEfficiencyStat2Decimals, teamShareSeries, xPointsData, xPointsScatterPoints, teamModelStats, activeProPlot, proMetrics, proModelStats, proPlotPoints, proIsXPoints, proIsConceded, proIsContactDefense, proIsSingleAxis, proMetricName, proXAxisLabel, proYAxisLabel, playerAttackData, playerEfficiencyStat2Data, playerFormPoints, playerVariancePoints, playerAttackComparisonData, playerVsTeamPoints, playerDefenceData, halvesPairings, playerAttackPoints, playerAttackComparisonPoints, playerDefencePoints, playerPointImages, playerVsTeamPointImages, playerVariancePointImages, playerFormPointImages, teamFormPoints, points, teamVariancePoints, rawPlottedTeamPoints, plottedTeamPoints, teamScatterAriaLabel, teamXAxisLabel, teamYAxisLabel, teamXMetricLabel, teamYMetricLabel, teamGameRSquared, playerPlotTitle, teamPlotTitle, playerPlotDisplayTitle, teamPlotDisplayTitle, proPlotDisplayTitle };
}

export type PlotsModel = ReturnType<typeof buildPlotsModel>;
