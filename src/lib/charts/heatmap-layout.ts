import type { PlayerStat } from "@/lib/data/types";
import type { TeamAttackEfficiencyBaseStat } from "@/lib/data/attack-ratings";
import { FINALS_MAP } from "@/lib/data/constants";
import { singleAxisHeatColor } from "@/lib/data/heat-colors";
import { PLAYER_ATTACK_POSITIONS } from "@/lib/data/player-attack";
import {
  buildMatchupHeatmap,
  GROUPED_MATCHUP_POSITIONS,
  type MatchupDirection,
  type MatchupMetric,
  type MatchupPosition,
  type MatchupValueMode,
} from "@/lib/data/matchup-heatmap";

// Pure table logic for the team position heatmaps (components/charts/
// matchup-heatmap.tsx). The page and /api/chart both build their table here.

export const LOWER_IS_BETTER_MATCHUP_METRICS = new Set<MatchupMetric>([
  "Missed tackles",
  "Ineffective tackles",
  "Errors",
  "Penalties",
  "Handling errors",
  "One on one lost",
  "Ruck infringements",
  "Inside 10 metres",
  "On report",
  "Sin bins",
  "Send offs",
  "Kicked dead",
]);

export function heatmapRoundNumber(value: string | number | null | undefined): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const text = String(value ?? "");
  for (const [label, finalsRound] of Object.entries(FINALS_MAP)) {
    if (text.toLowerCase().includes(label.toLowerCase())) return finalsRound;
  }
  const abbreviatedFinals = text.match(/\bFW\s*([1-3])\b/i);
  if (abbreviatedFinals) return 27 + Number(abbreviatedFinals[1]);
  if (/\bGF\b/i.test(text)) return 31;
  const match = text.match(/\d+/);
  return match ? Number(match[0]) : null;
}

export function matchesHeatmapRound(row: PlayerStat, selectedRound: string): boolean {
  if (selectedRound === "all") return true;
  const requestedRound = heatmapRoundNumber(selectedRound);
  if (requestedRound === null) return false;
  return heatmapRoundNumber(row.Round_Label) === requestedRound || heatmapRoundNumber(row.Round) === requestedRound;
}

export function heatmapLogoFor(team: string, logos: Record<string, string>): string | undefined {
  const normalise = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");
  const key = normalise(team);
  const aliases: Record<string, string[]> = {
    brisbanebroncos: ["broncos"], canterburybankstownbulldogs: ["bulldogs", "canterburybulldogs"],
    canberraraiders: ["raiders"], cronullasutherlandsharks: ["sharks", "cronullasharks"],
    goldcoasttitans: ["titans"], manlywarringahseaeagles: ["seaeagles", "manlyseaeagles"],
    melbournestorm: ["storm"], newcastleknights: ["knights"],
    northqueenslandcowboys: ["cowboys", "northqueenslandcowboys"], parramattaeels: ["eels"],
    penrithpanthers: ["panthers"], southsydneyrabbitohs: ["rabbitohs"],
    stgeorgeillawarradragons: ["dragons", "stgeorgedragons"], sydneyroosters: ["roosters"],
    newzealandwarriors: ["warriors"], weststigers: ["tigers"], thedolphins: ["dolphins"],
  };
  const candidates = [key, ...(aliases[key] ?? [])];
  for (const candidate of candidates) {
    const match = Object.entries(logos).find(([name]) => normalise(name) === candidate);
    if (match) return match[1];
  }
  return Object.entries(logos).find(([name]) => {
    const logoKey = normalise(name);
    return candidates.some((candidate) => logoKey.includes(candidate) || candidate.includes(logoKey));
  })?.[1];
}

export function isRabbitohs(team: string): boolean {
  return /rabbitoh|south\s*sydney/i.test(team);
}

export type HeatmapSort = MatchupPosition | "Team";

export interface HeatmapTableOptions {
  metric: MatchupMetric;
  round: string;
  gameWindow: number | null;
  valueMode: MatchupValueMode;
  direction: MatchupDirection;
  groupOutsideBacks: boolean;
  /** Set for the efficiency heatmaps. */
  efficiencyBaseMetric: TeamAttackEfficiencyBaseStat | null;
  sortPosition: HeatmapSort;
  sortAscending: boolean;
}

export type HeatmapTeam = ReturnType<typeof buildMatchupHeatmap>[number];

/** Heat ratio for a cell, 0 = worst (red) … 1 = best (green); null for no data. */
export function heatmapCellRatio(value: number | null, range: { min: number; max: number }, higherIsGood: boolean): number | null {
  if (value == null) return null;
  const fraction = !Number.isFinite(range.min) || range.max === range.min ? 0.5 : (value - range.min) / (range.max - range.min);
  return higherIsGood ? fraction : 1 - fraction;
}

/** The page mixes the heat colour 82% with the panel colour. */
export function heatmapCellColor(ratio: number, panel: string): string {
  const heat = singleAxisHeatColor(ratio).match(/\d+/g)!.map(Number);
  const hex = panel.replace("#", "");
  const base = [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
  return `rgb(${heat.map((channel, index) => Math.round(channel * 0.82 + base[index] * 0.18)).join(", ")})`;
}

export function buildHeatmapTable(rows: PlayerStat[], options: HeatmapTableOptions) {
  const { metric, round, gameWindow, valueMode, direction, groupOutsideBacks, efficiencyBaseMetric, sortPosition, sortAscending } = options;
  const efficiency = efficiencyBaseMetric !== null;
  const positions: readonly MatchupPosition[] = groupOutsideBacks ? GROUPED_MATCHUP_POSITIONS : PLAYER_ATTACK_POSITIONS;
  const teams = buildMatchupHeatmap(
    rows.filter((row) => matchesHeatmapRound(row, round)),
    metric, round === "all" ? gameWindow : null, valueMode, direction, groupOutsideBacks, efficiencyBaseMetric
  );
  const seasonTeams = round === "all" ? null : buildMatchupHeatmap(rows, metric, null, valueMode, direction, groupOutsideBacks, efficiencyBaseMetric);
  const columnRanges = positions.map((_, index) => {
    const values = teams.flatMap((team) => {
      const value = team.cells[index]?.value;
      return value == null ? [] : [value];
    });
    return { min: Math.min(...values), max: Math.max(...values) };
  });
  const higherIsGood = direction === "attack"
    ? !LOWER_IS_BETTER_MATCHUP_METRICS.has(metric)
    : LOWER_IS_BETTER_MATCHUP_METRICS.has(metric);
  const positionIndex = sortPosition === "Team" ? -1 : positions.indexOf(sortPosition);
  const sortedTeams = positionIndex === -1 ? teams : [...teams].sort((left, right) => {
    const leftValue = left.cells[positionIndex]?.value;
    const rightValue = right.cells[positionIndex]?.value;
    if (leftValue == null && rightValue == null) return left.team.localeCompare(right.team);
    if (leftValue == null) return 1;
    if (rightValue == null) return -1;
    return (sortAscending ? leftValue - rightValue : rightValue - leftValue) || left.team.localeCompare(right.team);
  });
  const summarySourceTeams = seasonTeams ?? sortedTeams;
  const summaryCells = positions.map((position, index) => {
    const values = summarySourceTeams.flatMap((team) => {
      const value = team.cells[index]?.value;
      return value == null ? [] : [value];
    });
    return {
      position,
      avg: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null,
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
    };
  });
  const valueSuffix = metric === "Tackle efficiency" || (!efficiency && valueMode === "Percentage") ? "%" : "";
  return {
    positions,
    teams,
    sortedTeams,
    /** Column the rows are sorted by, -1 for team order. */
    sortIndex: positionIndex,
    columnRanges,
    higherIsGood,
    summaryCells,
    summaryScopeLabel: round === "all" ? "visible teams" : "season",
    decimals: efficiency ? 2 : 1,
    valueSuffix,
  };
}

export type HeatmapTable = ReturnType<typeof buildHeatmapTable>;

export const HEATMAP_SUMMARY_ROWS = [
  { label: "AVG", key: "avg" as const, title: "Average across" },
  { label: "MIN", key: "min" as const, title: "Minimum across" },
  { label: "MAX", key: "max" as const, title: "Maximum across" },
];
