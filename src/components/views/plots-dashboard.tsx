"use client";

import { DataState } from "@/components/site/ui";
import { useStatsNavigation } from "@/components/site/use-stats-navigation";

import { useEffectEvent, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { buildAttackRatingPoints, buildConcededRatingPoints, TEAM_ATTACK_COMPARISON_STATS, TEAM_ATTACK_EFFICIENCY_BASE_STATS, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS, TEAM_DEFENCE_CONCEDED_STATS, type AttackRatingPoint, type TeamAttackComparisonStat, type TeamAttackEfficiencyBaseStat, type TeamAttackEfficiencyOutputStat, type TeamAttackTotalStat, type TeamDefenceConcededStat } from "@/lib/data/attack-ratings";
import { buildDefenceRatingPoints, type DefencePlotMode } from "@/lib/data/defence-ratings";
import {
  buildTeamShareSeries,
  selectTeamShareSourceRows,
  TEAM_SHARE_METRICS,
  type TeamShareMetric,
  type TeamShareSourceRow,
} from "@/lib/data/receipt-share";
import { buildHalvesPairingPoints, buildPlayerAttackComparisonPoints, buildPlayerAttackPoints, buildPlayerDefencePoints, canonicalPlayerName, PLAYER_ATTACK_COMPARISON_STATS, PLAYER_ATTACK_POSITIONS, PLAYER_ATTACK_STAT_COMPARISON_STATS, PLAYER_BACK_POSITIONS, PLAYER_EFFICIENCY_BASE_METRICS, PLAYER_EFFICIENCY_OUTPUT_METRICS, type HalvesPairingSort, type PlayerAttackComparisonStat, type PlayerAttackPosition, type PlayerEfficiencyBaseMetric, type PlayerEfficiencyOutputMetric, type PlayerGameWindow, type PlayerPlotMode } from "@/lib/data/player-attack";
import { buildTeamPostMatchStatPoints, buildXPointsPlotPoints, type PostMatchTeamMetricWithRdr, type TeamPostMatchStatPoint } from "@/lib/data/post-match-team-metrics";
import type { QuadrantLabels, TeamQuadrantPoint } from "@/components/charts/defence-scatter";
import { MatchupHeatmap } from "@/components/charts/matchup-heatmap";
import { RoundByRound } from "@/components/charts/round-by-round";
import { HalvesPairingBars } from "@/components/charts/halves-pairing-bars";
import { BillingPageLink } from "@/components/billing/billing-page-link";
import { CompetitionToggle } from "@/components/ui/competition-toggle";
import { PillRadio } from "@/components/ui/pill-radio";
import { Select } from "@/components/ui/select";
import { FINALS_MAP } from "@/lib/data/constants";
import { isUsablePlayerImageUrl, normalisePlayerImageUrl } from "@/lib/data/player-images";

type PlotCompetition = "nrl" | "cup" | "international" | "origin";
type PlayerPositionFilter = PlayerAttackPosition | "All positions";

const INTERNATIONAL_COMPETITIONS = [
  { value: "All Internationals", label: "All", id: null },
  { value: "Pacific Championships", label: "Pacific Champs", id: 195 },
  { value: "RLWC", label: "RLWC", id: 131 },
  { value: "International", label: "International", id: 133 },
] as const;

function competitionQuery(competition: PlotCompetition): string {
  return competition === "nrl" ? "" : `&competition=${competition}`;
}

function matchesInternationalCompetition(row: unknown, selection: string): boolean {
  const option = INTERNATIONAL_COMPETITIONS.find((item) => item.value === selection);
  const competitionId = row && typeof row === "object" ? (row as { competition_id?: unknown }).competition_id : null;
  return option?.id == null || Number(competitionId) === option.id;
}

const TeamQuadrantScatter = dynamic(
  () => import("@/components/charts/defence-scatter").then((module) => module.TeamQuadrantScatter),
  {
    ssr: false,
    loading: () => <div className="aspect-[45/28] w-full" aria-label="Loading team plot" />,
  }
);

const ReceiptShareLines = dynamic(
  () => import("@/components/charts/receipt-share-lines").then((module) => module.ReceiptShareLines),
  { ssr: false, loading: () => <div className="min-h-96" aria-label="Loading receipt share plot" /> }
);

function comparisonQuadrants(xStat: string, yStat: string, suffix = "", xHigherOnRight = true): QuadrantLabels {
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

function GameWindowButtons({ value, onChange, disabled = false }: { value: PlayerGameWindow; onChange: (value: PlayerGameWindow) => void; disabled?: boolean }) {
  return (
    <div className={`flex shrink-0 flex-col gap-0.5 ${disabled ? "opacity-50" : ""}`} aria-disabled={disabled}>
      <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Sample</span>
      <div className="flex h-8 rounded-md border border-nrl-border bg-nrl-panel-2 p-0.5" aria-label="Qualifying game window">
        {([{ label: "All", value: null }, { label: "L3", value: 3 }, { label: "L5", value: 5 }, { label: "L10", value: 10 }] as const).map((option) => (
          <button
            key={option.label}
            type="button"
            disabled={disabled}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
            className={`rounded px-2 py-1 text-[9px] font-black uppercase tracking-wide transition-colors disabled:cursor-not-allowed ${value === option.value ? "bg-transparent text-nrl-accent shadow-[inset_0_0_0_1px_var(--color-nrl-accent)]" : "text-nrl-muted hover:text-nrl-text"}`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function MinimumGamesFilter({ value, onChange, disabled = false }: { value: number; onChange: (value: number) => void; disabled?: boolean }) {
  return (
    <label className={`flex w-20 shrink-0 flex-col gap-0.5 ${disabled ? "opacity-50" : ""}`}>
      <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min games</span>
      <input
        type="number"
        min={1}
        max={30}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Math.min(30, Math.max(1, Number(event.target.value) || 1)))}
        className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent disabled:cursor-not-allowed"
      />
    </label>
  );
}

function CupLeagueFilter({ cupLeague, onCupLeagueChange }: { cupLeague: string; onCupLeagueChange: (value: string) => void }) {
  return (
    <div className="w-22 shrink-0"><Select label="Cup" compact value={cupLeague} options={["All Cup", "NSW Cup", "QLD Cup"]} onChange={onCupLeagueChange} /></div>
  );
}

function InternationalCompetitionFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="w-32 shrink-0"><Select label="Competition" compact value={value} options={INTERNATIONAL_COMPETITIONS.map((option) => ({ value: option.value, label: option.label }))} onChange={onChange} /></div>
  );
}

function withGameWindow(label: string, gameWindow: PlayerGameWindow): string {
  return label && gameWindow !== null ? `L${gameWindow} ${label}` : label;
}

function PlotSummary({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-nrl-border px-4 py-3 sm:px-5">
      <div className="min-w-0">
        <h2 className="text-sm font-black text-nrl-text sm:text-base">{title}</h2>
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2">{children}</div> : null}
    </div>
  );
}

function FiltersButton({ open, onClick, controls }: { open: boolean; onClick: () => void; controls: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={open ? "Hide filters" : "Show filters"}
      title={open ? "Hide filters" : "Show filters"}
      onClick={onClick}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border transition-colors ${open ? "border-nrl-accent/60 bg-nrl-accent/10 text-nrl-accent" : "border-nrl-border bg-nrl-panel-2 text-nrl-muted hover:text-nrl-text"}`}
    >
      <span aria-hidden="true" className="flex w-3.5 flex-col gap-[3px]">
        <span className="h-px w-full rounded-full bg-current" />
        <span className="h-px w-full rounded-full bg-current" />
        <span className="h-px w-full rounded-full bg-current" />
      </span>
    </button>
  );
}

function VolumeAxisToggle({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md border border-nrl-border bg-nrl-panel-2 px-2.5 text-[9px] font-black uppercase tracking-wide text-nrl-muted transition-colors hover:text-nrl-text">
      <span>Volume axis</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only"
      />
      <span aria-hidden="true" className={`grid h-4 w-4 place-items-center rounded-full border text-[10px] leading-none ${checked ? "border-nrl-accent bg-nrl-accent text-[#07111f]" : "border-nrl-muted/70 bg-transparent"}`}>
        {checked ? "✓" : ""}
      </span>
    </label>
  );
}

const LOWER_IS_BETTER_STATS = new Set(["Missed tackles", "Ineffective tackles", "Penalties", "Ruck infringements", "Ruck Infringements", "Inside 10 metres", "Errors", "Handling errors", "One on one lost", "Kicked dead", "On report", "Sin bins", "Send offs", "PTB", "Play-the-ball speed"]);
const LOCKED_TEAM_STATS = new Set(["Attacking Ruck Rating", "Defensive Ruck Rating", "Ruck Dominance Rating", "PTB Rating", "Line Defense Rating"]);
const DEFENSIVE_RATING_STATS = new Set(["Contact Rating", "Line Defense Rating", "Defensive Ruck Rating"]);
const TEAM_FOR_AGAINST_STATS = TEAM_ATTACK_COMPARISON_STATS.filter((stat) => !LOCKED_TEAM_STATS.has(stat));
const CURRENT_GAME_WINDOW_YEAR = "2026";
type PlayerStatsAggregation = "Per game" | "Season total";

const FORM_STAT_FIELDS: Partial<Record<PlayerAttackComparisonStat, keyof PlayerStat>> = {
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

function numericStat(row: PlayerStat | TeamStat, stat: PlayerAttackComparisonStat): number {
  if (stat === "Non-kick return metres") {
    const value = Number(row["All Run Metres"]) - Number(row["Kick Return Metres"]);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  const field = FORM_STAT_FIELDS[stat];
  if (!field) return 0;
  const value = Number(row[field]);
  return Number.isFinite(value) ? value : 0;
}

function formAverage(rows: Array<PlayerStat | TeamStat>, stat: PlayerAttackComparisonStat, perStat: OptionalPlayerComparisonStat): number | null {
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

function populationStandardDeviation(values: number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function buildPlayerVariancePoints(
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

function playerTeamGameKey(row: Pick<PlayerStat | TeamStat, "Year" | "Round" | "Team">): string {
  return `${row.Year}|${row.Round}|${row.Team}`;
}

function buildPlayerVsTeamPoints(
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

function formPositionFromRow(row: PlayerStat): PlayerAttackPosition | null {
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

function buildPlayerFormPoints(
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

function buildTeamFormPoints(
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

type TeamStatsComparisonStat = TeamAttackComparisonStat | TeamDefenceConcededStat;
type TeamStatsRatingPoint = AttackRatingPoint & Pick<TeamPostMatchStatPoint, "attackingRuckRating" | "defensiveRuckRating" | "ruckDominanceRating" | "ptbRating" | "contactRating" | "defenseRating">;

function teamStatSelectOptions(stats: readonly TeamStatsComparisonStat[], canAccessModelPlots: boolean) {
  return stats.map((stat) => {
    if (stat === "PTB") return { value: stat, label: "Play-the-ball time (PTB)" };
    return !canAccessModelPlots && LOCKED_TEAM_STATS.has(stat)
      ? { value: stat, label: `🔒 ${stat}` }
      : stat;
  });
}

function teamStatHigherIsBetter(stat: TeamStatsComparisonStat, conceded: boolean): boolean {
  if (stat === "PTB") return false;
  if (!conceded) return !LOWER_IS_BETTER_STATS.has(stat);
  if (stat === "Missed tackles") return true;
  return stat === "Contact Rating" || stat === "Line Defense Rating" || stat === "Defensive Ruck Rating";
}

function defenceStatLabel(stat: TeamDefenceConcededStat): string {
  if (stat === "Possession") return "Opponent possession";
  if (stat === "Completion rate") return "Opponent completion rate";
  if (stat === "Time in possession") return "Opponent time in possession";
  if (stat === "PTB") return "Opponent play-the-ball time";
  return DEFENSIVE_RATING_STATS.has(stat) ? stat : `${stat} conceded`;
}

function defenceStatAxisLabel(stat: TeamDefenceConcededStat, axisLabel: string): string {
  if (stat === "Possession" || stat === "Completion rate" || stat === "Time in possession") return `OPPONENT ${axisLabel}`;
  return `${axisLabel}${DEFENSIVE_RATING_STATS.has(stat) ? "" : " CONCEDED"}`;
}

function perGameAttackStat(stat: TeamAttackTotalStat) {
  return {
    axisLabel: `${stat.toUpperCase()} PER GAME`,
    metricLabel: `${stat}/game`,
    description: `Average ${stat.toLowerCase()} per game.`,
    minPadding: stat.includes("metres") ? 5 : 0.5,
    value: (point: AttackRatingPoint) => point.games > 0 ? point.totals[stat] / point.games : 0,
  };
}

const TEAM_ATTACK_STAT_META: Record<TeamStatsComparisonStat, {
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

function teamMatchStatValue(row: TeamStat, stat: TeamAttackComparisonStat): number {
  const point = buildAttackRatingPoints([row], "games")[0];
  if (!point) return 0;
  const value = TEAM_ATTACK_STAT_META[stat].value(point as TeamStatsRatingPoint);
  return value !== null && Number.isFinite(value) ? value : 0;
}

const DEFENCE_QUADRANTS: QuadrantLabels = {
  topLeft: ["CONTACT LEAKS", "STRONG DEFENSE"],
  topRight: ["STRONG CONTACT", "STRONG DEFENSE"],
  bottomLeft: ["CONTACT LEAKS", "DEFENSE LEAKS"],
  bottomRight: ["STRONG CONTACT", "DEFENSE LEAKS"],
};

const XPOINTS_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW XPOINTS", "HIGH ACTUAL"],
  topRight: ["HIGH XPOINTS", "HIGH ACTUAL"],
  bottomLeft: ["LOW XPOINTS", "LOW ACTUAL"],
  bottomRight: ["HIGH XPOINTS", "LOW ACTUAL"],
};

const XPOINTS_CONCEDED_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW ACTUAL CONCEDED", "HIGH EXPECTED CONCEDED"],
  topRight: ["HIGH ACTUAL CONCEDED", "HIGH EXPECTED CONCEDED"],
  bottomLeft: ["LOW ACTUAL CONCEDED", "LOW EXPECTED CONCEDED"],
  bottomRight: ["HIGH ACTUAL CONCEDED", "LOW EXPECTED CONCEDED"],
};

const PLAYER_EFFICIENCY_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW EFFICIENCY", "HIGH VOLUME"],
  topRight: ["HIGH EFFICIENCY", "HIGH VOLUME"],
  bottomLeft: ["LOW EFFICIENCY", "LOWER VOLUME"],
  bottomRight: ["HIGH EFFICIENCY", "LOWER VOLUME"],
};

const DEFENSIVE_EFFICIENCY_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW EFFICIENCY", "HIGH VOLUME"],
  topRight: ["HIGH EFFICIENCY", "HIGH VOLUME"],
  bottomLeft: ["LOW EFFICIENCY", "LOWER VOLUME"],
  bottomRight: ["HIGH EFFICIENCY", "LOWER VOLUME"],
};

const PLAYER_TACKLE_QUADRANTS: QuadrantLabels = {
  topLeft: ["LOW TACKLES", "HIGH EFFICIENCY"],
  topRight: ["HIGH TACKLES", "HIGH EFFICIENCY"],
  bottomLeft: ["LOW TACKLES", "LOW EFFICIENCY"],
  bottomRight: ["HIGH TACKLES", "LOW EFFICIENCY"],
};

type TeamSection = "Attack" | "Defense" | "Other";
type AttackPlot = "Stats" | "Efficiency" | "Variance" | "Form" | "Round by Round" | "Attack heatmap" | "Efficiency heatmap" | "xPoints vs actual points";
type DefencePlot = "Matchup heatmap" | "Efficiency heatmap" | "Contact vs line defense rating" | "Stats Conceded" | "Defensive Efficiency" | "Actual points conceded vs xPoints conceded";
type EfficiencyView = "Efficiency" | "Volume axis";
type TeamOtherPlot = "For vs Against" | "Team Share by Position" | "Ruck Dominance Rating";
type PlayerAttackPlot = "Stats" | "Efficiency" | "Variance" | "Team Proportion" | "Player vs Team" | "Form" | "Round by Round";
type PlayerSection = "Attack" | "Defense" | "Other";
type OptionalPlayerComparisonStat = PlayerAttackComparisonStat | "None";
type OptionalPlayerEfficiencyOutputMetric = PlayerEfficiencyOutputMetric | "None";
type OptionalTeamAttackComparisonStat = TeamAttackComparisonStat | "None";
type OptionalTeamDefenceComparisonStat = TeamDefenceConcededStat | "None";
type FormWindow = 1 | 3 | 5;
type PlotViewId =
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

const PLOT_VIEW_SUMMARIES: Record<PlotViewId, string> = {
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

const HALVES_PAIRING_SORT_OPTIONS = ["Ascending · most different", "Descending · closest to 50/50"] as const;
type HalvesPairingSortLabel = (typeof HALVES_PAIRING_SORT_OPTIONS)[number];

type PlotFinderAction =
  | { kind: "player-stats"; position: PlayerAttackPosition; primary: PlayerAttackComparisonStat; comparison: OptionalPlayerComparisonStat }
  | { kind: "player-efficiency"; position: PlayerAttackPosition; output: PlayerEfficiencyOutputMetric; base: PlayerEfficiencyBaseMetric; volumeAxis: boolean }
  | { kind: "player-share"; position: PlayerAttackPosition; primary: PlayerAttackComparisonStat; comparison: OptionalPlayerComparisonStat }
  | { kind: "player-defense"; position: PlayerAttackPosition }
  | { kind: "player-halves"; stat: PlayerAttackComparisonStat }
  | { kind: "team-stats"; defensive: boolean; primary: TeamStatsComparisonStat; comparison: TeamStatsComparisonStat | "None" }
  | { kind: "team-efficiency"; defensive: boolean; output: TeamAttackEfficiencyOutputStat; base: TeamAttackEfficiencyBaseStat; volumeAxis: boolean };

type PlotDiscoveryOption = {
  id: string;
  sentence: string;
  category: string;
  keywords: string;
  view: PlotViewId;
  preset?: string;
  locked?: boolean;
  action?: PlotFinderAction;
};

const PLOT_DISCOVERY_OPTIONS: PlotDiscoveryOption[] = [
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
const POPULAR_PLOT_DISCOVERY_IDS = ["player-metres", "team-metres", "team-defence", "team-for-against", "player-efficiency"];

type ProModelPlotId = "expected-points" | "expected-points-conceded" | "attacking-ruck" | "defensive-ruck" | "ruck-dominance" | "ptb-rating" | "contact-defense" | "defense-rating";

type ProModelPlot = {
  id: ProModelPlotId;
  title: string;
  description: string;
  category: string;
};

const PRO_MODEL_PLOTS: ProModelPlot[] = [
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

const PLOT_SEARCH_STOP_WORDS = new Set(["a", "an", "and", "are", "do", "does", "for", "how", "i", "in", "is", "me", "of", "show", "the", "their", "to", "want", "which", "who"]);

const POSITION_SEARCH_ALIASES: Array<{ position: PlayerAttackPosition; aliases: string[] }> = [
  { position: "Fullbacks", aliases: ["fullback", "fullbacks", "number 1"] },
  { position: "Wingers", aliases: ["wing", "winger", "wingers"] },
  { position: "Centres", aliases: ["centre", "centres", "center", "centers"] },
  { position: "Halves", aliases: ["half", "halves", "halfback", "five eighth", "five-eighth"] },
  { position: "Hookers", aliases: ["hooker", "hookers", "dummy half"] },
  { position: "Edges", aliases: ["edge", "edges", "second row", "second-row"] },
  { position: "Middles", aliases: ["middle", "middles", "prop", "props", "lock forward"] },
  { position: "Interchange", aliases: ["interchange", "bench", "reserve", "replacement", "number 14"] },
];

const STAT_SEARCH_ALIASES: Record<string, string[]> = {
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

function plotSearchTokens(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(/\s+/).filter((token) => token && !PLOT_SEARCH_STOP_WORDS.has(token));
}

function plotSuggestionScore(option: PlotDiscoveryOption, query: string) {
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

function normalizePlotSearch(value: string) {
  return value.toLowerCase().replace(/defense/g, "defence").replace(/meters/g, "metres").replace(/[^a-z0-9]+/g, " ").trim();
}

function findRequestedPosition(query: string): PlayerAttackPosition | null {
  const normalized = ` ${normalizePlotSearch(query)} `;
  return POSITION_SEARCH_ALIASES.find(({ aliases }) => aliases.some((alias) => normalized.includes(` ${normalizePlotSearch(alias)} `)))?.position ?? null;
}

function findRequestedStat<T extends string>(query: string, stats: readonly T[]): T | null {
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

function statUnit(stat: string) {
  return stat === "Runs" ? "run" : stat === "Passes" ? "pass" : stat === "Receipts" ? "receipt" : stat === "Team runs" ? "team run" : stat === "Team receipts" ? "team receipt" : stat.toLowerCase();
}

function comparisonRequestParts(normalizedQuery: string) {
  const vsParts = normalizedQuery.split(/\b(?:vs|versus)\b/).filter(Boolean);
  if (vsParts.length > 1) return vsParts;
  if (/\b(?:compare|comparison)\b/.test(normalizedQuery)) {
    const comparedParts = normalizedQuery.split(/\b(?:and|with|to)\b/).filter(Boolean);
    if (comparedParts.length > 1) return comparedParts;
  }
  return [normalizedQuery];
}

function teamStatQuestion(stat: TeamStatsComparisonStat, defensive: boolean) {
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

function teamStatRequestLabel(stat: TeamStatsComparisonStat) {
  return stat === "PTB" ? "Play-the-ball time" : stat;
}

function buildPlotRequestSuggestions(query: string): PlotDiscoveryOption[] {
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

interface PlotsDashboardProps {
  initialCompetition?: PlotCompetition;
  syncUrl?: boolean;
  initialPlayerData: PlayerStat[];
  availableYears: string[];
  cupAvailableYears: string[];
  internationalAvailableYears: string[];
  originAvailableYears: string[];
  initialYear: string;
  teamLogos: Record<string, string>;
  playerFaceImages: Record<string, string>;
  canAccessModelPlots: boolean;
  canAccessCup: boolean;
}

function normalisePlayerName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function playerTeamImageKey(player: string, team: string): string {
  return `${normalisePlayerName(team)}|${normalisePlayerName(player)}`;
}

function competitionImageUrl(row: PlayerStat): string | null {
  const candidates = [row.head_image, row.body_image];
  const source = candidates.find(isUsablePlayerImageUrl);
  return source ? normalisePlayerImageUrl(source) : null;
}

function roundNumber(value: string | number | null | undefined): number | null {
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

function forSelectedRound<T>(rows: T[], selectedRound: string, getRound: (row: T) => string | number | null | undefined): T[] {
  if (selectedRound === "all") return rows;
  const requestedRound = Number(selectedRound);
  return rows.filter((row) => {
    const value = roundNumber(getRound(row));
    return value === requestedRound;
  });
}

function roundSelectOptions(entries: Array<{ value: string | number | null | undefined; label?: string | null }>): Array<{ value: string; label: string }> {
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

function teamModelPointKey(team: string, year: string, roundLabel: string): string {
  const canonicalRound = roundNumber(roundLabel) ?? normalisePlayerName(roundLabel);
  return `${year}|${normalisePlayerName(team)}|${canonicalRound}`;
}

function coefficientOfDetermination(points: TeamQuadrantPoint[]): number | null {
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

const EFFICIENCY_BASE_UNITS: Record<PlayerEfficiencyBaseMetric, string> = {
  Minutes: "minute",
  Receipts: "receipt",
  Runs: "run",
  Passes: "pass",
  "Team receipts": "team receipt",
  "Team runs": "team run",
};

const TEAM_EFFICIENCY_BASE_TOTALS: Record<TeamAttackEfficiencyBaseStat, TeamAttackTotalStat> = {
  Receipts: "Receipts",
  Runs: "Runs",
  Passes: "Passes",
  Kicks: "Kicks",
};

const TEAM_EFFICIENCY_BASE_UNITS: Record<TeamAttackEfficiencyBaseStat, string> = {
  Receipts: "receipt",
  Runs: "run",
  Passes: "pass",
  Kicks: "kick",
};

function InfoCircleButton({ open, onClick, controls }: { open: boolean; onClick: () => void; controls: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={open ? "Hide plot information" : "Show plot information"}
      title={open ? "Hide plot information" : "Show plot information"}
      onClick={onClick}
      className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border text-xs font-black transition-colors ${open ? "border-nrl-accent bg-nrl-accent/15 text-nrl-accent" : "border-nrl-border bg-nrl-panel-2 text-nrl-muted hover:border-nrl-accent/70 hover:text-nrl-accent"}`}
    >
      i
    </button>
  );
}

function ModelPlotLock({ plotName }: { plotName: string }) {
  return (
    <div className="grid min-h-[420px] place-items-center rounded-xl border border-white/8 bg-white/[0.02] p-6 text-center">
      <BillingPageLink className="rounded-[1rem] bg-[linear-gradient(135deg,rgba(141,99,255,0.95),rgba(0,245,138,0.95))] p-[1px] shadow-[0_12px_30px_rgba(0,0,0,0.28)] transition-transform hover:scale-[1.01]">
        <div className="rounded-[calc(1rem-1px)] bg-slate-950/90 px-5 py-4 backdrop-blur-sm">
          <div aria-hidden="true" className="text-lg grayscale">🔒</div>
          <div className="mt-1 text-xs font-black uppercase tracking-[0.16em] text-slate-100">Pro model plot</div>
          <div className="mt-1 max-w-56 text-[10px] leading-relaxed text-slate-400">Unlock {plotName} and all model-powered stats plots.</div>
        </div>
      </BillingPageLink>
    </div>
  );
}

export function PlotsDashboard({ initialCompetition = "nrl", syncUrl = false, initialPlayerData, availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, initialYear, teamLogos, playerFaceImages, canAccessModelPlots, canAccessCup }: PlotsDashboardProps) {
  const navigateStats = useStatsNavigation();
  const [competition, setCompetition] = useState<PlotCompetition>(initialCompetition);
  const [entity, setEntity] = useState("Players");
  const [teamSection, setTeamSection] = useState<TeamSection>("Attack");
  const [playerSection, setPlayerSection] = useState<PlayerSection>("Attack");
  const [playerAttackPlot, setPlayerAttackPlot] = useState<PlayerAttackPlot>("Stats");
  const [playerEfficiencyBaseMetric, setPlayerEfficiencyBaseMetric] = useState<PlayerEfficiencyBaseMetric>("Runs");
  const [playerEfficiencyOutputMetric, setPlayerEfficiencyOutputMetric] = useState<PlayerEfficiencyOutputMetric>("Run metres");
  const [playerEfficiencyStat2, setPlayerEfficiencyStat2] = useState<OptionalPlayerEfficiencyOutputMetric>("None");
  const [playerEfficiencyView, setPlayerEfficiencyView] = useState<EfficiencyView>("Efficiency");
  const [playerComparisonXStat, setPlayerComparisonXStat] = useState<PlayerAttackComparisonStat>("Run metres");
  const [playerComparisonYStat, setPlayerComparisonYStat] = useState<OptionalPlayerComparisonStat>("None");
  const [playerFormStat, setPlayerFormStat] = useState<PlayerAttackComparisonStat>("Run metres");
  const [playerFormPerStat, setPlayerFormPerStat] = useState<OptionalPlayerComparisonStat>("None");
  const [playerStatsAggregation, setPlayerStatsAggregation] = useState<PlayerStatsAggregation>("Per game");
  const [playerTeamProportionXStat, setPlayerTeamProportionXStat] = useState<PlayerAttackComparisonStat>("Receipts");
  const [playerTeamProportionYStat, setPlayerTeamProportionYStat] = useState<OptionalPlayerComparisonStat>("Run metres");
  const [playerVsTeamStat, setPlayerVsTeamStat] = useState<PlayerAttackComparisonStat>("Run metres");
  const [playerVsTeamTeamStat, setPlayerVsTeamTeamStat] = useState<TeamAttackComparisonStat>("Run metres");
  const [playerVsTeamPlayer, setPlayerVsTeamPlayer] = useState("All players");
  const [playerVarianceStat, setPlayerVarianceStat] = useState<PlayerAttackComparisonStat>("Run metres");
  const [halvesPairingStat, setHalvesPairingStat] = useState<PlayerAttackComparisonStat>("Kicking metres");
  const [halvesPairingSort, setHalvesPairingSort] = useState<HalvesPairingSort>("ascending");
  const [playerPosition, setPlayerPosition] = useState<PlayerPositionFilter>("Fullbacks");
  const [playerPlotMode, setPlayerPlotMode] = useState<PlayerPlotMode>("players");
  const [playerMinimumMinutes, setPlayerMinimumMinutes] = useState(10);
  const [minimumGames, setMinimumGames] = useState(initialCompetition === "origin" || initialCompetition === "international" ? 1 : 4);
  const [playerCupLeague, setPlayerCupLeague] = useState("All Cup");
  const [internationalCompetition, setInternationalCompetition] = useState("All Internationals");
  const [gameWindow, setGameWindow] = useState<PlayerGameWindow>(null);
  const [playerInfoOpen, setPlayerInfoOpen] = useState(false);
  const [teamInfoOpen, setTeamInfoOpen] = useState(false);
  const [playerFiltersOpen, setPlayerFiltersOpen] = useState(false);
  const [teamFiltersOpen, setTeamFiltersOpen] = useState(false);
  const [plotFinderOpen, setPlotFinderOpen] = useState(false);
  const [plotFinderQuery, setPlotFinderQuery] = useState("");
  const plotFinderRef = useRef<HTMLDivElement>(null);
  const plotFinderInputRef = useRef<HTMLInputElement>(null);
  const [attackPlot, setAttackPlot] = useState<AttackPlot>("Stats");
  const [teamFormStat, setTeamFormStat] = useState<PlayerAttackComparisonStat>("Run metres");
  const [teamFormPerStat, setTeamFormPerStat] = useState<OptionalPlayerComparisonStat>("None");
  const [formWindow, setFormWindow] = useState<FormWindow>(initialCompetition === "origin" || initialCompetition === "international" ? 1 : 5);
  const [minPriorGames, setMinPriorGames] = useState(initialCompetition === "origin" || initialCompetition === "international" ? 1 : 5);
  const [teamAttackXStat, setTeamAttackXStat] = useState<TeamAttackComparisonStat>("Run metres");
  const [teamAttackYStat, setTeamAttackYStat] = useState<OptionalTeamAttackComparisonStat>("None");
  const [teamVarianceStat, setTeamVarianceStat] = useState<TeamAttackComparisonStat>("Points");
  const [teamEfficiencyBaseMetric, setTeamEfficiencyBaseMetric] = useState<TeamAttackEfficiencyBaseStat>("Runs");
  const [teamEfficiencyOutputMetric, setTeamEfficiencyOutputMetric] = useState<TeamAttackEfficiencyOutputStat>("Run metres");
  const [teamEfficiencyView, setTeamEfficiencyView] = useState<EfficiencyView>("Efficiency");
  const [teamDefenceXStat, setTeamDefenceXStat] = useState<TeamDefenceConcededStat>("Run metres");
  const [teamDefenceYStat, setTeamDefenceYStat] = useState<OptionalTeamDefenceComparisonStat>("None");
  const [teamDefenceEfficiencyBaseMetric, setTeamDefenceEfficiencyBaseMetric] = useState<TeamAttackEfficiencyBaseStat>("Runs");
  const [teamDefenceEfficiencyOutputMetric, setTeamDefenceEfficiencyOutputMetric] = useState<TeamAttackEfficiencyOutputStat>("Run metres");
  const [teamDefenceEfficiencyView, setTeamDefenceEfficiencyView] = useState<EfficiencyView>("Efficiency");
  const [defencePlot, setDefencePlot] = useState<DefencePlot>("Contact vs line defense rating");
  const [teamOtherPlot, setTeamOtherPlot] = useState<TeamOtherPlot>("Team Share by Position");
  const [teamForStat, setTeamForStat] = useState<TeamAttackComparisonStat>("Points");
  const [teamAgainstStat, setTeamAgainstStat] = useState<TeamAttackComparisonStat>("Points");
  const [teamShareMetric, setTeamShareMetric] = useState<TeamShareMetric>("Runs");
  const [mode, setMode] = useState<DefencePlotMode>("season");
  const [selectedTeam, setSelectedTeam] = useState("All teams");
  const [year, setYear] = useState(initialYear);
  const [round, setRound] = useState("all");
  const [proPlot, setProPlot] = useState<ProModelPlotId>("expected-points");
  const [proMode, setProMode] = useState<DefencePlotMode>("season");
  const [proYear, setProYear] = useState(initialYear);
  const [proRound, setProRound] = useState("all");
  const [proGameWindow, setProGameWindow] = useState<PlayerGameWindow>(null);
  const [proInfoOpen, setProInfoOpen] = useState(false);
  const [proFiltersOpen, setProFiltersOpen] = useState(false);
  const [proLoading, setProLoading] = useState(false);
  const [rowsByYear, setRowsByYear] = useState<Record<string, TeamStat[]>>({});
  const [postMatchMetricsByYear, setPostMatchMetricsByYear] = useState<Record<string, PostMatchTeamMetricWithRdr[]>>({});
  const [playerRowsByYear, setPlayerRowsByYear] = useState<Record<string, PlayerStat[]>>({ [`${initialCompetition}:${initialYear}`]: initialPlayerData });
  const [teamShareRowsByYear, setTeamShareRowsByYear] = useState<Record<string, TeamShareSourceRow[]>>({
    [`${initialCompetition}:${initialYear}`]: selectTeamShareSourceRows(initialPlayerData),
  });
  const [loading, setLoading] = useState(false);
  const urlStateKey = `${initialCompetition}:${initialYear}`;
  const [appliedUrlState, setAppliedUrlState] = useState(urlStateKey);
  if (syncUrl && appliedUrlState !== urlStateKey) {
    setAppliedUrlState(urlStateKey);
    if (competition !== initialCompetition) {
      const shortSeries = initialCompetition === "origin" || initialCompetition === "international";
      setMinimumGames(shortSeries ? 1 : 4);
      setFormWindow(shortSeries ? 1 : 5);
      setMinPriorGames(shortSeries ? 1 : 5);
    }
    if (initialYear !== CURRENT_GAME_WINDOW_YEAR) setGameWindow(null);
    setCompetition(initialCompetition);
    setYear(initialYear);
    setRound("all");
    setPlayerRowsByYear((current) => ({ ...current, [`${initialCompetition}:${initialYear}`]: initialPlayerData }));
    setTeamShareRowsByYear((current) => ({ ...current, [`${initialCompetition}:${initialYear}`]: selectTeamShareSourceRows(initialPlayerData) }));
  }
  const activeAvailableYears = competition === "cup" ? cupAvailableYears : competition === "international" ? internationalAvailableYears : competition === "origin" ? originAvailableYears : availableYears;
  const activeCompetitionQuery = competitionQuery(competition);
  const dataKey = (targetYear: string) => `${competition}:${targetYear}`;
  const plotFinderSuggestions = useMemo(() => {
    const popular = POPULAR_PLOT_DISCOVERY_IDS
      .map((id) => PLOT_DISCOVERY_OPTIONS.find((option) => option.id === id))
      .filter((option): option is PlotDiscoveryOption => Boolean(option));
    if (!plotFinderQuery.trim()) return popular;

    const requestSuggestions = buildPlotRequestSuggestions(plotFinderQuery);
    if (requestSuggestions.length > 0) return requestSuggestions;

    const matches = PLOT_DISCOVERY_OPTIONS
      .map((option, index) => ({ option, index, score: plotSuggestionScore(option, plotFinderQuery) }))
      .filter(({ score }) => score > 0)
      .sort((left, right) => right.score - left.score || left.index - right.index)
      .slice(0, 5)
      .map(({ option }) => option);
    return matches.length > 0 ? matches : popular;
  }, [plotFinderQuery]);

  useEffect(() => {
    if (!plotFinderOpen) return;
    plotFinderInputRef.current?.focus();

    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!plotFinderRef.current?.contains(event.target as Node)) setPlotFinderOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPlotFinderOpen(false);
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [plotFinderOpen]);

  useEffect(() => {
    if (!canAccessModelPlots || postMatchMetricsByYear[proYear]) return;
    let cancelled = false;
    setProLoading(true);
    void fetch(`/api/post-match-team-metrics?years=${encodeURIComponent(proYear)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok || cancelled) return;
        const metrics = await response.json() as PostMatchTeamMetricWithRdr[];
        if (!cancelled) setPostMatchMetricsByYear((current) => ({ ...current, [proYear]: metrics }));
      })
      .finally(() => {
        if (!cancelled) setProLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canAccessModelPlots, postMatchMetricsByYear, proYear]);

  const activeYearKey = dataKey(year);
  const roundOptions = useMemo(() => roundSelectOptions([
    ...(playerRowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)).map((row) => ({ value: row.Round, label: row.Round_Label })),
    ...(rowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)).map((row) => ({ value: row.Round, label: row.Round_Label })),
    ...(postMatchMetricsByYear[activeYearKey] ?? []).map((row) => ({ value: row.round, label: row.round })),
  ]), [activeYearKey, competition, internationalCompetition, playerRowsByYear, postMatchMetricsByYear, rowsByYear]);
  const proRoundOptions = useMemo(() => roundSelectOptions(
    (postMatchMetricsByYear[proYear] ?? []).map((row) => ({ value: row.round, label: row.round }))
  ), [postMatchMetricsByYear, proYear]);
  const selectedPlayerSeasonRows = useMemo(
    () => (playerRowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)),
    [activeYearKey, competition, internationalCompetition, playerRowsByYear]
  );
  const selectedTeamSeasonRows = useMemo(
    () => (rowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)),
    [activeYearKey, competition, internationalCompetition, rowsByYear]
  );
  const currentPlayerRows = useMemo(
    () => forSelectedRound(selectedPlayerSeasonRows, round, (row) => row.Round),
    [round, selectedPlayerSeasonRows]
  );
  const competitionPlayerFaceImages = useMemo(() => {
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
  const activePlayerFaceImages = useMemo(
    () => ({ ...playerFaceImages, ...competitionPlayerFaceImages }),
    [competitionPlayerFaceImages, playerFaceImages]
  );
  const currentTeamShareRows = useMemo(
    () => forSelectedRound(
      (teamShareRowsByYear[activeYearKey] ?? []).filter((row) => competition !== "international" || matchesInternationalCompetition(row, internationalCompetition)),
      round,
      (row) => row.Round
    ),
    [activeYearKey, competition, internationalCompetition, round, teamShareRowsByYear]
  );
  const currentPlayerPlotRows = useMemo(
    () => currentPlayerRows.filter((row) => {
      if (Number(row["Mins Played"]) < playerMinimumMinutes) return false;
      if (competition !== "cup") return true;
      const league = String(row.cup_competition ?? "").toLowerCase();
      return playerCupLeague === "All Cup" || league.includes(playerCupLeague === "NSW Cup" ? "nsw" : "qld");
    }),
    [competition, currentPlayerRows, playerCupLeague, playerMinimumMinutes]
  );
  const currentRows = useMemo(
    () => forSelectedRound(selectedTeamSeasonRows, round, (row) => row.Round),
    [round, selectedTeamSeasonRows]
  );
  const playerPlotPositions = useMemo<readonly PlayerAttackPosition[]>(
    () => playerPosition === "All positions" ? PLAYER_ATTACK_POSITIONS : [playerPosition],
    [playerPosition]
  );
  const playerPositionDisplay = playerPosition;
  const playerPositionDisplayLower = playerPositionDisplay.toLowerCase();
  const playerVsTeamPlayerOptions = useMemo(() => [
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
  const teamFilterOptions = useMemo(() => {
    const teams = [...new Set(currentRows.map((row) => row.Team).filter(Boolean))].sort((left, right) => left.localeCompare(right));
    return ["All teams", ...teams];
  }, [currentRows]);
  const currentPostMatchMetrics = useMemo(
    () => forSelectedRound(postMatchMetricsByYear[activeYearKey] ?? [], round, (row) => row.round),
    [activeYearKey, postMatchMetricsByYear, round]
  );
  const defencePoints = useMemo(() => buildDefenceRatingPoints(entity === "Teams" ? currentRows : [], mode, currentPostMatchMetrics, gameWindow), [currentPostMatchMetrics, currentRows, entity, gameWindow, mode]);
  const attackPoints = useMemo(() => buildAttackRatingPoints(entity === "Teams" ? currentRows : [], mode, gameWindow), [currentRows, entity, gameWindow, mode]);
  const concededPoints = useMemo(() => buildConcededRatingPoints(entity === "Teams" ? currentRows : [], mode, gameWindow), [currentRows, entity, gameWindow, mode]);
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
  const teamForAgainstQuadrants = useMemo(() => comparisonQuadrants(`${teamForStat} for`, `${teamAgainstStat} against`, "", teamForHigherIsBetter), [teamAgainstStat, teamForHigherIsBetter, teamForStat]);
  const teamAttackQuadrants = useMemo(() => comparisonQuadrants(teamAttackXStat, effectiveTeamAttackYStat, "", teamAttackXHigherIsBetter), [effectiveTeamAttackYStat, teamAttackXHigherIsBetter, teamAttackXStat]);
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
  const teamDefenceQuadrants = useMemo(() => comparisonQuadrants(teamDefenceXStat, teamDefenceYStat === "None" ? teamDefenceXStat : teamDefenceYStat, "", activeTeamXHigherIsBetter), [activeTeamXHigherIsBetter, teamDefenceXStat, teamDefenceYStat]);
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
  const playerComparisonQuadrants = useMemo(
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
  const teamShareSeries = useMemo(
    () => entity === "Teams" && isTeamSharePlot
      ? buildTeamShareSeries(currentTeamShareRows, teamShareMetric, gameWindow)
      : [],
    [currentTeamShareRows, entity, gameWindow, isTeamSharePlot, teamShareMetric]
  );
  const xPointsData = useMemo(
    () => entity === "Teams" && isXPoints
      ? buildXPointsPlotPoints(currentPostMatchMetrics, mode, isDefenseXPoints ? "defense" : "attack", gameWindow)
      : [],
    [currentPostMatchMetrics, entity, gameWindow, isDefenseXPoints, isXPoints, mode]
  );
  const xPointsScatterPoints = useMemo<TeamQuadrantPoint[]>(() => xPointsData.map((point) => ({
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
  const teamModelStats = useMemo(() => ({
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
  const proMetrics = useMemo(
    () => forSelectedRound(postMatchMetricsByYear[proYear] ?? [], proRound, (row) => row.round),
    [postMatchMetricsByYear, proRound, proYear]
  );
  const proModelStats = useMemo(() => ({
    attack: buildTeamPostMatchStatPoints(proMetrics, proMode, "attack", proGameWindow),
    defense: buildTeamPostMatchStatPoints(proMetrics, proMode, "defense", proGameWindow),
  }), [proGameWindow, proMetrics, proMode]);
  const proPlotPoints = useMemo<TeamQuadrantPoint[]>(() => {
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
  const playerAttackData = useMemo(
    () => entity === "Players" && playerSection === "Attack" && isPlayerEfficiency
      ? playerPlotPositions.flatMap((position) => buildPlayerAttackPoints(currentPlayerPlotRows, position, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, gameWindow, playerPlotMode, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, isPlayerEfficiency, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const playerEfficiencyStat2Data = useMemo(
    () => entity === "Players" && playerSection === "Attack" && playerEfficiencyHasStat2
      ? playerPlotPositions.flatMap((position) => buildPlayerAttackPoints(currentPlayerPlotRows, position, playerEfficiencyBaseMetric, playerEfficiencyStat2, gameWindow, playerPlotMode, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, playerEfficiencyBaseMetric, playerEfficiencyHasStat2, playerEfficiencyStat2, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const playerFormPoints = useMemo(
    () => entity === "Players" && isPlayerForm
      ? playerPlotPositions.flatMap((position) => buildPlayerFormPoints(currentPlayerPlotRows, position, playerFormStat, playerFormPerStat, formWindow, minPriorGames, year))
      : [],
    [currentPlayerPlotRows, entity, formWindow, isPlayerForm, minPriorGames, playerFormPerStat, playerFormStat, playerPlotPositions, year]
  );
  const playerVariancePoints = useMemo(
    () => entity === "Players" && isPlayerVariance
      ? playerPlotPositions.flatMap((position) => buildPlayerVariancePoints(currentPlayerPlotRows, position, playerVarianceStat, gameWindow, year, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, isPlayerVariance, playerMinimumGames, playerPlotPositions, playerVarianceStat, year]
  );
  const playerAttackComparisonData = useMemo(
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
  const playerVsTeamPoints = useMemo(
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
  const playerDefenceData = useMemo(
    () => entity === "Players" && playerSection === "Defense"
      ? playerPlotPositions.flatMap((position) => buildPlayerDefencePoints(currentPlayerPlotRows, position, gameWindow, playerPlotMode, playerMinimumGames))
      : [],
    [currentPlayerPlotRows, entity, gameWindow, playerMinimumGames, playerPlotMode, playerPlotPositions, playerSection]
  );
  const halvesPairings = useMemo(
    () => entity === "Players" && playerSection === "Other"
      ? buildHalvesPairingPoints(currentPlayerRows, halvesPairingStat, halvesPairingSort, gameWindow, playerMinimumGames)
      : [],
    [currentPlayerRows, entity, gameWindow, halvesPairingSort, halvesPairingStat, playerMinimumGames, playerSection]
  );
  const playerAttackPoints = useMemo<TeamQuadrantPoint[]>(() => {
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
  const playerAttackComparisonPoints = useMemo<TeamQuadrantPoint[]>(() => playerAttackComparisonData.map((point) => ({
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
  const playerDefencePoints = useMemo<TeamQuadrantPoint[]>(() => playerDefenceData.map((point) => ({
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
  const playerPointImages = useMemo(() => Object.fromEntries(
    [...playerAttackData, ...playerAttackComparisonData, ...playerDefenceData].flatMap((point) => {
      const image = competitionPlayerFaceImages[playerTeamImageKey(point.player, point.team)]
        ?? activePlayerFaceImages[normalisePlayerName(point.player)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, competitionPlayerFaceImages, playerAttackComparisonData, playerAttackData, playerDefenceData]);
  const playerVsTeamPointImages = useMemo(() => Object.fromEntries(
    playerVsTeamPoints.flatMap((point) => {
      const image = activePlayerFaceImages[normalisePlayerName(point.team)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, playerVsTeamPoints]);
  const playerVariancePointImages = useMemo(() => Object.fromEntries(
    playerVariancePoints.flatMap((point) => {
      const image = activePlayerFaceImages[normalisePlayerName(point.team)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, playerVariancePoints]);
  const playerFormPointImages = useMemo(() => Object.fromEntries(
    playerFormPoints.flatMap((point) => {
      const image = activePlayerFaceImages[normalisePlayerName(point.team)];
      return image ? [[point.id, image]] : [];
    })
  ), [activePlayerFaceImages, playerFormPoints]);
  const teamFormPoints = useMemo(
    () => entity === "Teams" && isTeamForm
      ? buildTeamFormPoints(currentRows, teamFormStat, teamFormPerStat, formWindow, minPriorGames, year)
      : [],
    [currentRows, entity, formWindow, isTeamForm, minPriorGames, teamFormPerStat, teamFormStat, year]
  );
  const points = useMemo<TeamQuadrantPoint[]>(() => {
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
  const teamVariancePoints = useMemo<TeamQuadrantPoint[]>(() => {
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
  const plottedTeamPoints = useMemo(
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
  const teamGameRSquared = useMemo(
    () => mode === "games" && !isTeamSingleStat ? coefficientOfDetermination(plottedTeamPoints) : null,
    [isTeamSingleStat, mode, plottedTeamPoints]
  );

  useEffect(() => {
    if (selectedTeam === "All teams" || teamFilterOptions.includes(selectedTeam)) return;
    setSelectedTeam("All teams");
  }, [selectedTeam, teamFilterOptions]);

  const loadTeamYear = async (targetYear: string, manageLoading = true, includeMetrics = false, refreshMetrics = false) => {
    const key = dataKey(targetYear);
    const canLoadMetrics = competition === "nrl" && canAccessModelPlots;
    if (rowsByYear[key] && (!includeMetrics || !canLoadMetrics || (postMatchMetricsByYear[key] && !refreshMetrics))) return;
    if (manageLoading) setLoading(true);
    try {
      const [teamResponse, metricsResponse] = await Promise.all([
        rowsByYear[key] ? null : fetch(`/api/team-stats?years=${encodeURIComponent(targetYear)}${activeCompetitionQuery}`),
        !includeMetrics || !canLoadMetrics || (postMatchMetricsByYear[key] && !refreshMetrics)
          ? null
          : fetch(`/api/post-match-team-metrics?years=${encodeURIComponent(targetYear)}`, { cache: "no-store" }),
      ]);
      if (teamResponse && !teamResponse.ok) throw new Error("Unable to load team plot data");
      if (metricsResponse && !metricsResponse.ok) throw new Error("Unable to load model plot data");
      if (teamResponse?.ok) {
        const rows = await teamResponse.json() as TeamStat[];
        setRowsByYear((current) => ({ ...current, [key]: rows }));
      }
      if (metricsResponse?.ok) {
        const metrics = await metricsResponse.json() as PostMatchTeamMetricWithRdr[];
        setPostMatchMetricsByYear((current) => ({ ...current, [key]: metrics }));
      }
    } finally {
      if (manageLoading) setLoading(false);
    }
  };

  const loadPlayerYear = async (targetYear: string, manageLoading = true) => {
    const key = dataKey(targetYear);
    if (playerRowsByYear[key]) return;
    if (manageLoading) setLoading(true);
    try {
      const response = await fetch(`/api/player-stats?years=${encodeURIComponent(targetYear)}${activeCompetitionQuery}`);
      if (!response.ok) throw new Error("Unable to load plot data");
      const rows = await response.json() as PlayerStat[];
      setPlayerRowsByYear((current) => ({ ...current, [key]: rows }));
    } finally {
      if (manageLoading) setLoading(false);
    }
  };

  const loadTeamShareYear = async (targetYear: string, manageLoading = true, targetCompetition = competition) => {
    const key = `${targetCompetition}:${targetYear}`;
    if (teamShareRowsByYear[key]) return;
    if (manageLoading) setLoading(true);
    try {
      const query = competitionQuery(targetCompetition);
      const response = await fetch(`/api/player-stats?years=${encodeURIComponent(targetYear)}&scope=team-share${query}`);
      if (!response.ok) throw new Error("Unable to load plot data");
      const rows = await response.json() as TeamShareSourceRow[];
      setTeamShareRowsByYear((current) => ({ ...current, [key]: rows }));
    } finally {
      if (manageLoading) setLoading(false);
    }
  };

  const refreshSelectedTeamModelStat = (stat: string) => {
    if (canAccessModelPlots && LOCKED_TEAM_STATS.has(stat)) {
      void loadTeamYear(year, true, true, true);
    }
  };

  const loadOtherYear = async (targetYear: string, includeMetrics = false) => {
    const key = dataKey(targetYear);
    if (playerRowsByYear[key] && rowsByYear[key] && (!includeMetrics || competition !== "nrl" || !canAccessModelPlots || postMatchMetricsByYear[key])) return;
    setLoading(true);
    try {
      await Promise.all([loadPlayerYear(targetYear, false), loadTeamYear(targetYear, false, includeMetrics)]);
    } finally {
      setLoading(false);
    }
  };

  const changeYear = async (nextYear: string) => {
    if (syncUrl) { navigateStats({ season: nextYear }); return; }
    if (nextYear !== CURRENT_GAME_WINDOW_YEAR && gameWindow !== null) {
      setGameWindow(null);
    }
    setRound("all");
    setYear(nextYear);
    if (entity === "Players" && isPlayerVsTeam) {
      await loadOtherYear(nextYear);
      return;
    }
    if (entity === "Players") {
      await loadPlayerYear(nextYear);
      return;
    }
    if (isOther) {
      if (isTeamSharePlot) {
        await loadTeamShareYear(nextYear);
        return;
      }
      await loadOtherYear(nextYear, isRuckDominancePlot);
      return;
    }
    await loadTeamYear(nextYear, true, isModelPlot || selectedModelStatLocked);
  };

  const changeCompetition = async (nextCompetition: PlotCompetition) => {
    if (nextCompetition === competition) return;
    if (nextCompetition !== "nrl" && !canAccessCup) return;
    if (syncUrl) { navigateStats({ competition: nextCompetition, season: null }); return; }
    const nextYears = nextCompetition === "cup" ? cupAvailableYears : nextCompetition === "international" ? internationalAvailableYears : nextCompetition === "origin" ? originAvailableYears : availableYears;
    const usesShortSeriesDefaults = nextCompetition === "international" || nextCompetition === "origin";
    const nextYear = nextYears[0] ?? "";
    setCompetition(nextCompetition);
    setMinimumGames(usesShortSeriesDefaults ? 1 : 4);
    setFormWindow(usesShortSeriesDefaults ? 1 : 5);
    setMinPriorGames(usesShortSeriesDefaults ? 1 : 5);
    setYear(nextYear);
    setRound("all");
    if (gameWindow !== null && nextYear !== CURRENT_GAME_WINDOW_YEAR) setGameWindow(null);
    const key = `${nextCompetition}:${nextYear}`;
    const query = competitionQuery(nextCompetition);
    setLoading(true);
    try {
      if (entity === "Players" && isPlayerVsTeam) {
        const [playersResponse, teamsResponse] = await Promise.all([
          playerRowsByYear[key] ? null : fetch(`/api/player-stats?years=${encodeURIComponent(nextYear)}${query}`),
          rowsByYear[key] ? null : fetch(`/api/team-stats?years=${encodeURIComponent(nextYear)}${query}`),
        ]);
        if (playersResponse?.ok) {
          const rows = await playersResponse.json() as PlayerStat[];
          setPlayerRowsByYear((current) => ({ ...current, [key]: rows }));
        }
        if (teamsResponse?.ok) {
          const rows = await teamsResponse.json() as TeamStat[];
          setRowsByYear((current) => ({ ...current, [key]: rows }));
        }
        return;
      }

      if (entity === "Players") {
        if (playerRowsByYear[key]) return;
        const response = await fetch(`/api/player-stats?years=${encodeURIComponent(nextYear)}${query}`);
        if (!response.ok) return;
        const rows = await response.json() as PlayerStat[];
        setPlayerRowsByYear((current) => ({ ...current, [key]: rows }));
        return;
      }

      if (isOther) {
        if (isTeamSharePlot) {
          if (teamShareRowsByYear[key]) return;
          const response = await fetch(`/api/player-stats?years=${encodeURIComponent(nextYear)}&scope=team-share${query}`);
          if (!response.ok) return;
          const rows = await response.json() as TeamShareSourceRow[];
          setTeamShareRowsByYear((current) => ({ ...current, [key]: rows }));
          return;
        }
        const [playersResponse, teamsResponse] = await Promise.all([
          playerRowsByYear[key] ? null : fetch(`/api/player-stats?years=${encodeURIComponent(nextYear)}${query}`),
          rowsByYear[key] ? null : fetch(`/api/team-stats?years=${encodeURIComponent(nextYear)}${query}`),
        ]);
        if (playersResponse?.ok) {
          const rows = await playersResponse.json() as PlayerStat[];
          setPlayerRowsByYear((current) => ({ ...current, [key]: rows }));
        }
        if (teamsResponse?.ok) {
          const rows = await teamsResponse.json() as TeamStat[];
          setRowsByYear((current) => ({ ...current, [key]: rows }));
        }
        return;
      }

      if (isTeamPositionHeatmap) {
        const [playersResponse, teamsResponse] = await Promise.all([
          playerRowsByYear[key] ? null : fetch(`/api/player-stats?years=${encodeURIComponent(nextYear)}${query}`),
          rowsByYear[key] ? null : fetch(`/api/team-stats?years=${encodeURIComponent(nextYear)}${query}`),
        ]);
        if (playersResponse?.ok) {
          const rows = await playersResponse.json() as PlayerStat[];
          setPlayerRowsByYear((current) => ({ ...current, [key]: rows }));
        }
        if (teamsResponse?.ok) {
          const rows = await teamsResponse.json() as TeamStat[];
          setRowsByYear((current) => ({ ...current, [key]: rows }));
        }
        return;
      }

      if (rowsByYear[key]) return;
      const response = await fetch(`/api/team-stats?years=${encodeURIComponent(nextYear)}${query}`);
      if (!response.ok) return;
      const rows = await response.json() as TeamStat[];
      setRowsByYear((current) => ({ ...current, [key]: rows }));
    } finally {
      setLoading(false);
    }
  };

  const loadUrlData = useEffectEvent(() => {
    return entity === "Players"
      ? isPlayerVsTeam ? loadOtherYear(year) : loadPlayerYear(year)
      : isOther ? isTeamSharePlot ? loadTeamShareYear(year) : loadOtherYear(year, isRuckDominancePlot)
      : loadTeamYear(year, true, isModelPlot || selectedModelStatLocked);
  });
  const urlDataRequest = useRef("");
  const [urlLoadFailed, setUrlLoadFailed] = useState(false);
  const [urlRetry, setUrlRetry] = useState(0);
  useEffect(() => {
    if (!syncUrl || !year) return;
    const requestKey = `${competition}:${year}:${entity}:${isPlayerVsTeam}:${isOther}:${isTeamSharePlot}:${isRuckDominancePlot}:${isModelPlot}:${selectedModelStatLocked}:${urlRetry}`;
    if (urlDataRequest.current === requestKey) return;
    urlDataRequest.current = requestKey;
    void Promise.resolve().then(() => loadUrlData()).then(() => setUrlLoadFailed(false)).catch(() => setUrlLoadFailed(true));
  }, [syncUrl, competition, year, entity, isPlayerVsTeam, isOther, isTeamSharePlot, isRuckDominancePlot, isModelPlot, selectedModelStatLocked, urlRetry]);

  const changeGameWindow = async (nextWindow: PlayerGameWindow) => {
    setGameWindow(nextWindow);
    if (nextWindow !== null && year !== CURRENT_GAME_WINDOW_YEAR) {
      await changeYear(CURRENT_GAME_WINDOW_YEAR);
    }
  };

  const changeRound = (nextRound: string) => {
    setRound(nextRound);
    if (nextRound === "all") return;
    setPlayerPlotMode("games");
    setPlayerStatsAggregation("Per game");
    setMode("games");
    setGameWindow(null);
  };

  const changeProYear = (nextYear: string) => {
    if (nextYear !== CURRENT_GAME_WINDOW_YEAR && proGameWindow !== null) setProGameWindow(null);
    setProRound("all");
    setProYear(nextYear);
  };

  const changeProGameWindow = (nextWindow: PlayerGameWindow) => {
    setProGameWindow(nextWindow);
    if (nextWindow !== null && proYear !== CURRENT_GAME_WINDOW_YEAR) setProYear(CURRENT_GAME_WINDOW_YEAR);
  };

  const changeProRound = (nextRound: string) => {
    setProRound(nextRound);
    if (nextRound === "all") return;
    setProMode("games");
    setProGameWindow(null);
  };

  const changePlotView = (value: string) => {
    const view = value as PlotViewId;
    if (view === "player_round_by_round" || view === "team_round_by_round") {
      setEntity(view === "player_round_by_round" ? "Players" : "Teams");
      if (view === "player_round_by_round") {
        setPlayerSection("Attack");
        setPlayerAttackPlot("Round by Round");
      } else {
        setTeamSection("Attack");
        setAttackPlot("Round by Round");
      }
      return;
    }

    if (view.startsWith("player_")) {
      setEntity("Players");
      setPlayerInfoOpen(false);
      setPlayerFiltersOpen(false);
      void loadPlayerYear(year);

      switch (view) {
        case "player_attack_stats":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Stats");
          break;
        case "player_attack_efficiency":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Efficiency");
          break;
        case "player_attack_share":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Team Proportion");
          break;
        case "player_attack_vs_team":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Player vs Team");
          setPlayerVsTeamPlayer("All players");
          void loadOtherYear(year);
          break;
        case "player_variance":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Variance");
          setPlayerPlotMode("players");
          setRound("all");
          break;
        case "player_form":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Form");
          break;
        case "player_defense_tackles":
          setPlayerSection("Defense");
          break;
        case "player_combinations_halves":
          setPlayerSection("Other");
          break;
      }
      return;
    }

    setEntity("Teams");
    setTeamInfoOpen(false);
    setTeamFiltersOpen(false);

    switch (view) {
      case "team_attack_stats":
        setTeamSection("Attack");
        setAttackPlot("Stats");
        void loadTeamYear(year, true, LOCKED_TEAM_STATS.has(teamAttackXStat) || (teamAttackYStat !== "None" && LOCKED_TEAM_STATS.has(teamAttackYStat)));
        break;
      case "team_attack_efficiency":
        setTeamSection("Attack");
        setAttackPlot("Efficiency");
        void loadTeamYear(year);
        break;
      case "team_variance":
        setTeamSection("Attack");
        setAttackPlot("Variance");
        setMode("season");
        setRound("all");
        void loadTeamYear(year);
        break;
      case "team_form":
        setTeamSection("Attack");
        setAttackPlot("Form");
        setMode("season");
        void loadTeamYear(year);
        break;
      case "team_attack_xpoints":
        setTeamSection("Attack");
        setAttackPlot("xPoints vs actual points");
        void loadTeamYear(year, true, true);
        break;
      case "team_attack_heatmap":
        setTeamSection("Attack");
        setAttackPlot("Attack heatmap");
        void loadOtherYear(year);
        break;
      case "team_attack_efficiency_heatmap":
        setTeamSection("Attack");
        setAttackPlot("Efficiency heatmap");
        void loadOtherYear(year);
        break;
      case "team_defense_heatmap":
        setTeamSection("Defense");
        setDefencePlot("Matchup heatmap");
        setMode("season");
        void loadOtherYear(year);
        break;
      case "team_defense_efficiency_heatmap":
        setTeamSection("Defense");
        setDefencePlot("Efficiency heatmap");
        setMode("season");
        void loadOtherYear(year);
        break;
      case "team_defense_stats":
        setTeamSection("Defense");
        setDefencePlot("Stats Conceded");
        void loadTeamYear(year, true, LOCKED_TEAM_STATS.has(teamDefenceXStat) || (teamDefenceYStat !== "None" && LOCKED_TEAM_STATS.has(teamDefenceYStat)));
        break;
      case "team_defense_efficiency":
        setTeamSection("Defense");
        setDefencePlot("Defensive Efficiency");
        void loadTeamYear(year);
        break;
      case "team_defense_contact":
        setTeamSection("Defense");
        setDefencePlot("Contact vs line defense rating");
        void loadTeamYear(year, true, true);
        break;
      case "team_defense_xpoints":
        setTeamSection("Defense");
        setDefencePlot("Actual points conceded vs xPoints conceded");
        void loadTeamYear(year, true, true);
        break;
      case "team_context_for_against":
        setTeamSection("Other");
        setTeamOtherPlot("For vs Against");
        void loadOtherYear(year);
        break;
      case "team_context_position_share":
        setTeamSection("Other");
        setTeamOtherPlot("Team Share by Position");
        void loadTeamShareYear(year);
        break;
      case "team_context_ruck":
        setTeamSection("Other");
        setTeamOtherPlot("Ruck Dominance Rating");
        void loadOtherYear(year, true);
        break;
    }
  };

  const applyGuidedView = (preset: string) => {
    if (!preset) return;

    if (preset.startsWith("player_")) {
      setEntity("Players");
      setPlayerInfoOpen(false);
      setPlayerFiltersOpen(false);
      setPlayerPlotMode("players");
      void loadPlayerYear(year);

      switch (preset) {
        case "player_metres":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Stats");
          setPlayerComparisonXStat("Run metres");
          setPlayerComparisonYStat("None");
          setPlayerPosition("Fullbacks");
          setPlayerStatsAggregation("Per game");
          break;
        case "player_efficiency":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Efficiency");
          setPlayerEfficiencyBaseMetric("Runs");
          setPlayerEfficiencyOutputMetric("Run metres");
          setPlayerEfficiencyStat2("None");
          setPlayerEfficiencyView("Volume axis");
          setPlayerPosition("Middles");
          break;
        case "player_team_role":
          setPlayerSection("Attack");
          setPlayerAttackPlot("Team Proportion");
          setPlayerTeamProportionXStat("Run metres");
          setPlayerTeamProportionYStat("None");
          setPlayerPosition("Fullbacks");
          break;
        case "player_defence":
          setPlayerSection("Defense");
          setPlayerPosition("Middles");
          break;
        case "player_halves":
          setPlayerSection("Other");
          setHalvesPairingStat("Kicking metres");
          setHalvesPairingSort("descending");
          break;
      }
      return;
    }

    setEntity("Teams");
    setTeamInfoOpen(false);
    setTeamFiltersOpen(false);
    setMode("season");

    switch (preset) {
      case "team_metres":
        setTeamSection("Attack");
        setAttackPlot("Stats");
        setTeamAttackXStat("Run metres");
        setTeamAttackYStat("None");
        void loadTeamYear(year);
        break;
      case "team_efficiency":
        setTeamSection("Attack");
        setAttackPlot("Efficiency");
        setTeamEfficiencyBaseMetric("Runs");
        setTeamEfficiencyOutputMetric("Run metres");
        setTeamEfficiencyView("Volume axis");
        void loadTeamYear(year);
        break;
      case "team_defence":
        setTeamSection("Defense");
        setDefencePlot("Stats Conceded");
        setTeamDefenceXStat("Points");
        setTeamDefenceYStat("None");
        void loadTeamYear(year);
        break;
      case "team_for_against":
        setTeamSection("Other");
        setTeamOtherPlot("For vs Against");
        setTeamForStat("Points");
        setTeamAgainstStat("Points");
        void loadOtherYear(year);
        break;
      case "team_position_share":
        setTeamSection("Other");
        setTeamOtherPlot("Team Share by Position");
        setTeamShareMetric("Runs");
        void loadTeamShareYear(year);
        break;
    }
  };

  const selectPlotSuggestion = (option: PlotDiscoveryOption) => {
    if (option.action) {
      const action = option.action;
      switch (action.kind) {
        case "player-stats":
          setEntity("Players");
          setPlayerSection("Attack");
          setPlayerAttackPlot("Stats");
          setPlayerPosition(action.position);
          setPlayerComparisonXStat(action.primary);
          setPlayerComparisonYStat(action.comparison);
          setPlayerStatsAggregation("Per game");
          setPlayerPlotMode("players");
          void loadPlayerYear(year);
          break;
        case "player-efficiency":
          setEntity("Players");
          setPlayerSection("Attack");
          setPlayerAttackPlot("Efficiency");
          setPlayerPosition(action.position);
          setPlayerEfficiencyOutputMetric(action.output);
          setPlayerEfficiencyStat2("None");
          setPlayerEfficiencyBaseMetric(action.base);
          setPlayerEfficiencyView(action.volumeAxis ? "Volume axis" : "Efficiency");
          setPlayerPlotMode("players");
          void loadPlayerYear(year);
          break;
        case "player-share":
          setEntity("Players");
          setPlayerSection("Attack");
          setPlayerAttackPlot("Team Proportion");
          setPlayerPosition(action.position);
          setPlayerTeamProportionXStat(action.primary);
          setPlayerTeamProportionYStat(action.comparison);
          setPlayerPlotMode("players");
          void loadPlayerYear(year);
          break;
        case "player-defense":
          setEntity("Players");
          setPlayerSection("Defense");
          setPlayerPosition(action.position);
          setPlayerPlotMode("players");
          void loadPlayerYear(year);
          break;
        case "player-halves":
          setEntity("Players");
          setPlayerSection("Other");
          setHalvesPairingStat(action.stat);
          void loadPlayerYear(year);
          break;
        case "team-stats":
          setEntity("Teams");
          setTeamSection(action.defensive ? "Defense" : "Attack");
          if (action.defensive) {
            setDefencePlot("Stats Conceded");
            setTeamDefenceXStat(action.primary as TeamDefenceConcededStat);
            setTeamDefenceYStat(action.comparison as OptionalTeamDefenceComparisonStat);
          } else {
            setAttackPlot("Stats");
            setTeamAttackXStat(action.primary as TeamAttackComparisonStat);
            setTeamAttackYStat(action.comparison as OptionalTeamAttackComparisonStat);
          }
          setMode("season");
          void loadTeamYear(year, true, LOCKED_TEAM_STATS.has(action.primary) || (action.comparison !== "None" && LOCKED_TEAM_STATS.has(action.comparison)));
          break;
        case "team-efficiency":
          setEntity("Teams");
          setTeamSection(action.defensive ? "Defense" : "Attack");
          if (action.defensive) {
            setDefencePlot("Defensive Efficiency");
            setTeamDefenceEfficiencyOutputMetric(action.output);
            setTeamDefenceEfficiencyBaseMetric(action.base);
            setTeamDefenceEfficiencyView(action.volumeAxis ? "Volume axis" : "Efficiency");
          } else {
            setAttackPlot("Efficiency");
            setTeamEfficiencyOutputMetric(action.output);
            setTeamEfficiencyBaseMetric(action.base);
            setTeamEfficiencyView(action.volumeAxis ? "Volume axis" : "Efficiency");
          }
          setMode("season");
          void loadTeamYear(year);
          break;
      }
    } else if (option.preset) applyGuidedView(option.preset);
    else changePlotView(option.view);
    setPlayerInfoOpen(false);
    setTeamInfoOpen(false);
    setPlayerFiltersOpen(false);
    setTeamFiltersOpen(false);
    setPlotFinderOpen(false);
    setPlotFinderQuery("");
  };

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

  return (
    <div className="space-y-4">
      {urlLoadFailed ? <DataState onRetry={() => { setUrlLoadFailed(false); setUrlRetry((count) => count + 1); }}>Plot data could not load.</DataState> : null}
      <div className="grid grid-cols-1 items-start gap-x-3 gap-y-6 sm:grid-cols-[minmax(200px,280px)_minmax(0,1fr)]">
        <div className="flex min-w-0 items-end sm:col-span-2">
          <CompetitionToggle
            value={competition}
            onChange={(value) => void changeCompetition(value)}
            canAccessCup={canAccessCup}
            showInternational
            showOrigin
            hideLabel
            fullWidth
            className="w-full"
            logoOverrides={{
              cup: ["/images/competitions/nsw-cup.png"],
              origin: ["/images/competitions/origin-transparent.png"],
              international: ["/images/competitions/international.png"],
            }}
          />
        </div>
        <div className="grid grid-cols-2 border border-nrl-border sm:col-span-2" role="tablist" aria-label="Plot sections">
          {["Players", "Teams"].map((section) => (
            <button
              key={section}
              type="button"
              role="tab"
              aria-selected={entity === section}
              onClick={() => changePlotView(section === "Players" ? "player_attack_stats" : "team_attack_stats")}
              className={`h-[34px] text-[9px] font-black uppercase tracking-[0.12em] transition-colors first:border-r first:border-nrl-border ${entity === section ? "bg-transparent text-nrl-accent shadow-[inset_0_0_0_1px_var(--color-nrl-accent)]" : "bg-nrl-panel text-nrl-muted hover:text-nrl-text"}`}
            >
              {section}
            </button>
          ))}
        </div>
        <div className="min-w-0 sm:col-start-1 sm:row-start-4">
          <Select
            label="View"
            hideLabel
            value={activePlotView === "player_defense_tackles" ? "player_attack_stats" : activePlotView === "team_defense_stats" ? "team_attack_stats" : activePlotView === "team_defense_efficiency" ? "team_attack_efficiency" : activePlotView === "team_defense_heatmap" ? "team_attack_heatmap" : activePlotView === "team_defense_efficiency_heatmap" ? "team_attack_efficiency_heatmap" : activePlotView}
            description={PLOT_VIEW_SUMMARIES[activePlotView]}
            options={[
              { label: "Player stats", options: [
                { value: "player_attack_stats", label: "Player stats" },
                { value: "player_attack_efficiency", label: "Player efficiency" },
                { value: "player_attack_share", label: "Player team share" },
                { value: "player_attack_vs_team", label: "Player vs team" },
                { value: "player_variance", label: "Player variance" },
                { value: "player_round_by_round", label: "Round by Round" },
              ] },
              { label: "Players · Form", options: [
                { value: "player_form", label: "Player form" },
              ] },
              { label: "Players · Combinations", options: [
                { value: "player_combinations_halves", label: "Halves contribution split" },
              ] },
              { label: "Team stats", options: [
                { value: "team_attack_stats", label: "Team stats" },
                { value: "team_attack_efficiency", label: "Team efficiency" },
                { value: "team_variance", label: "Team variance" },
                { value: "team_round_by_round", label: "Round by Round" },
                { value: "team_attack_heatmap", label: "Team heatmap" },
                { value: "team_attack_efficiency_heatmap", label: "Team efficiency heatmap" },
              ] },
              { label: "Teams · Form", options: [
                { value: "team_form", label: "Team form" },
              ] },
              { label: "Other", options: [
                { value: "team_context_for_against", label: "For vs against" },
                { value: "team_context_position_share", label: "Share by starting position" },
              ] },
            ].filter((group) => entity === "Players" ? group.label.startsWith("Player") : !group.label.startsWith("Player"))}
            onChange={changePlotView}
          />
        </div>
        <div ref={plotFinderRef} className="relative min-w-0 sm:col-start-2 sm:row-start-4">
          <label htmlFor="plot-finder-input" className="sr-only">Find a plot</label>
          <input
            ref={plotFinderInputRef}
            id="plot-finder-input"
            type="text"
            value={plotFinderQuery}
            onFocus={() => setPlotFinderOpen(true)}
            onChange={(event) => {
              setPlotFinderQuery(event.target.value);
              setPlotFinderOpen(true);
            }}
            placeholder="Describe the plot you want…"
            autoComplete="off"
            className="h-8 w-full rounded-xl border border-nrl-border bg-nrl-panel-2 px-3 text-[10px] text-nrl-text outline-none placeholder:text-nrl-muted/70 focus:border-nrl-accent"
          />
          {plotFinderOpen && plotFinderQuery.trim() ? (
            <div
              id="plot-finder-suggestions"
              className="absolute inset-x-0 top-[calc(100%+0.35rem)] z-50 rounded-2xl border border-nrl-border bg-nrl-panel p-3 shadow-[0_18px_48px_rgba(2,6,23,0.48)]"
            >
              <div className="space-y-1">
                {plotFinderSuggestions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => selectPlotSuggestion(option)}
                    className="block w-full rounded-xl border border-transparent px-2.5 py-2 text-left transition-colors hover:border-nrl-border hover:bg-nrl-panel-2 focus-visible:border-nrl-accent focus-visible:bg-nrl-panel-2 focus-visible:outline-none"
                  >
                    <span className="block text-[8px] font-bold uppercase tracking-[0.1em] text-nrl-muted">
                      {option.locked && !canAccessModelPlots ? "🔒 " : ""}{option.category}
                    </span>
                    <span className="mt-0.5 block text-[11px] font-semibold leading-snug text-nrl-text">{option.sentence}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {isRoundByRound ? (
        <RoundByRound
          key={entity}
          entity={entity === "Players" ? "Players" : "Teams"}
          competition={competition}
          year={year}
          years={activeAvailableYears}
          initialRows={entity === "Players" ? selectedPlayerSeasonRows : selectedTeamSeasonRows}
          onYearChange={(value) => void changeYear(value)}
        />
      ) : entity === "Players" ? (
        <section className="overflow-hidden rounded-2xl border border-nrl-border bg-nrl-panel shadow-[0_18px_42px_rgba(0,0,0,0.18)]">
          {playerSection === "Other" ? (
            <>
              <div className="flex items-end gap-3 border-b border-nrl-border px-4 py-3">
                <div className="flex min-w-0 flex-1 items-end gap-2 overflow-x-auto [scrollbar-width:thin]">
                  <div className="w-24 shrink-0 sm:w-28"><Select label="Stat" compact value={halvesPairingStat} options={[...PLAYER_ATTACK_COMPARISON_STATS]} onChange={(value) => setHalvesPairingStat(value as PlayerAttackComparisonStat)} /></div>
                  <div className="w-36 shrink-0 sm:w-44"><Select label="Sort" compact value={halvesPairingSort === "ascending" ? "Ascending · most different" : "Descending · closest to 50/50"} options={[...HALVES_PAIRING_SORT_OPTIONS]} onChange={(value) => setHalvesPairingSort((value as HalvesPairingSortLabel).startsWith("Ascending") ? "ascending" : "descending")} /></div>
                  <div className="w-18 shrink-0"><Select label="Season" compact value={year} options={activeAvailableYears} onChange={(value) => void changeYear(value)} /></div>
                  <div className="w-22 shrink-0"><Select label="Round" compact value={round} options={roundOptions} onChange={changeRound} /></div>
                </div>
              </div>
              <PlotSummary title={playerPlotDisplayTitle}>
                <InfoCircleButton open={playerInfoOpen} onClick={() => setPlayerInfoOpen((current) => !current)} controls="player-plot-info" />
                <FiltersButton open={playerFiltersOpen} onClick={() => setPlayerFiltersOpen((current) => !current)} controls="player-plot-filters" />
              </PlotSummary>
              {playerFiltersOpen ? (
                <div id="player-plot-filters" className="flex items-end gap-3 overflow-x-auto border-b border-nrl-border bg-nrl-panel-2 px-4 py-3 [scrollbar-width:thin]">
                  <GameWindowButtons value={gameWindow} onChange={(value) => void changeGameWindow(value)} disabled={round !== "all"} />
                  <MinimumGamesFilter value={minimumGames} onChange={setMinimumGames} disabled={round !== "all" || gameWindow !== null} />
                  {competition === "cup" ? <CupLeagueFilter cupLeague={playerCupLeague} onCupLeagueChange={setPlayerCupLeague} /> : null}
                  {competition === "international" ? <InternationalCompetitionFilter value={internationalCompetition} onChange={(value) => { setInternationalCompetition(value); setRound("all"); }} /> : null}
                </div>
              ) : null}
              <div className="relative">
                {loading ? (
                  <div className="absolute inset-0 z-20 grid place-items-center bg-nrl-panel">
                    <span aria-label="Loading season" role="status" className="h-10 w-10 animate-spin rounded-full border-[3px] border-nrl-accent/25 border-t-nrl-accent" />
                  </div>
                ) : null}
                <HalvesPairingBars pairings={halvesPairings} stat={halvesPairingStat} playerFaceImages={activePlayerFaceImages} minimumGames={playerMinimumGames} />
              </div>
              {playerInfoOpen ? (
                <div id="player-plot-info" className="grid gap-3 border-t border-nrl-border bg-nrl-panel-2 px-4 py-4 text-[10px] leading-relaxed text-nrl-muted md:grid-cols-3">
                  <div><span className="font-black text-nrl-text">Pairing sample</span><br />The recorded five-eighth and halfback from the same team-game, with both playing at least 60 minutes. Jersey 6 and 7 are used only when position data is unavailable. {round === "all" ? `A pairing needs at least ${playerMinimumGames} qualifying shared games in the selected season.` : `Only Round ${round} is included.`}</div>
                  <div><span className="font-black text-nrl-text">Contribution split</span><br />Each player&apos;s selected-stat total across shared games is divided by the pair&apos;s combined total. The most common halfback is blue on the left; the most common five-eighth is green on the right.</div>
                  <div><span className="font-black text-nrl-text">Sorting</span><br />Ascending puts the most uneven pairings first. Descending puts the pairings closest to a 50/50 split first.</div>
                  <div><span className="font-black text-nrl-text">Game window</span><br />{gameWindow === null ? "All qualifying shared games are included." : `L${gameWindow} uses each pairing's latest ${gameWindow} qualifying shared games from 2026 and requires that full sample.`}</div>
                </div>
              ) : null}
            </>
          ) : playerSection === "Attack" || playerSection === "Defense" ? (
            <>
              <div className="flex items-end gap-3 border-b border-nrl-border px-4 py-3">
                <div className="flex min-w-0 flex-1 items-end gap-3 overflow-x-auto [scrollbar-width:thin]">
                  {playerSection === "Attack" && isPlayerEfficiency ? <div className="w-22 shrink-0"><Select label="Per" compact value={playerEfficiencyBaseMetric} options={[...PLAYER_EFFICIENCY_BASE_METRICS]} onChange={(value) => setPlayerEfficiencyBaseMetric(value as PlayerEfficiencyBaseMetric)} /></div> : null}
                  {playerSection === "Attack" && isPlayerEfficiency ? <div className="w-32 shrink-0"><Select label="Stat 1" compact value={playerEfficiencyOutputMetric} options={[...PLAYER_EFFICIENCY_OUTPUT_METRICS]} onChange={(value) => setPlayerEfficiencyOutputMetric(value as PlayerEfficiencyOutputMetric)} /></div> : null}
                  {playerSection === "Attack" && isPlayerEfficiency ? <div className="w-32 shrink-0"><Select label="Stat 2" compact value={playerEfficiencyStat2} options={[{ value: "None", label: "Add stat 2" }, ...PLAYER_EFFICIENCY_OUTPUT_METRICS]} onChange={(value) => { setPlayerEfficiencyStat2(value as OptionalPlayerEfficiencyOutputMetric); if (value !== "None") setPlayerEfficiencyView("Efficiency"); }} /></div> : null}
                  {isPlayerForm ? <div className="w-28 shrink-0"><Select label="Stat 1" compact value={playerFormStat} options={[...PLAYER_ATTACK_STAT_COMPARISON_STATS]} onChange={(value) => setPlayerFormStat(value as PlayerAttackComparisonStat)} /></div> : null}
                  {isPlayerForm ? <div className="w-32 shrink-0"><Select label="Per stat" compact value={playerFormPerStat} options={[{ value: "None", label: "Add per stat" }, ...PLAYER_ATTACK_COMPARISON_STATS]} onChange={(value) => setPlayerFormPerStat(value as OptionalPlayerComparisonStat)} /></div> : null}
                  {isPlayerVsTeam ? <div className="w-28 shrink-0"><Select label="Player stat" compact value={playerVsTeamStat} options={[...PLAYER_ATTACK_STAT_COMPARISON_STATS]} onChange={(value) => setPlayerVsTeamStat(value as PlayerAttackComparisonStat)} /></div> : null}
                  {isPlayerVsTeam ? <div className="w-32 shrink-0"><Select label="Team stat" compact value={playerVsTeamTeamStat} options={TEAM_ATTACK_COMPARISON_STATS.filter((stat) => !LOCKED_TEAM_STATS.has(stat))} onChange={(value) => setPlayerVsTeamTeamStat(value as TeamAttackComparisonStat)} /></div> : null}
                  {isPlayerVsTeam ? <div className="w-40 shrink-0"><Select label="Player" compact value={effectivePlayerVsTeamPlayer} options={playerVsTeamPlayerOptions} onChange={setPlayerVsTeamPlayer} /></div> : null}
                  {isPlayerVariance ? <div className="w-32 shrink-0"><Select label="Variance stat" compact value={playerVarianceStat} options={[...PLAYER_ATTACK_STAT_COMPARISON_STATS]} onChange={(value) => setPlayerVarianceStat(value as PlayerAttackComparisonStat)} /></div> : null}
                  {playerSection === "Attack" && !isPlayerEfficiency && !isPlayerForm && !isPlayerVsTeam && !isPlayerVariance ? <div className="w-28 shrink-0"><Select label="Stat 1" compact value={activePlayerComparisonXStat} options={[...(isPlayerTeamProportion ? PLAYER_ATTACK_COMPARISON_STATS : PLAYER_ATTACK_STAT_COMPARISON_STATS)]} onChange={(value) => isPlayerTeamProportion ? setPlayerTeamProportionXStat(value as PlayerAttackComparisonStat) : setPlayerComparisonXStat(value as PlayerAttackComparisonStat)} /></div> : null}
                  {playerSection === "Attack" && !isPlayerEfficiency && !isPlayerForm && !isPlayerVsTeam && !isPlayerVariance ? <div className="w-32 shrink-0"><Select label="Stat 2" compact value={activePlayerComparisonYStat} options={isPlayerTeamProportion ? [{ value: "None", label: "Add stat 2" }, ...PLAYER_ATTACK_COMPARISON_STATS] : [{ value: "None", label: "Add stat 2" }, ...PLAYER_ATTACK_STAT_COMPARISON_STATS]} onChange={(value) => isPlayerTeamProportion ? setPlayerTeamProportionYStat(value as OptionalPlayerComparisonStat) : setPlayerComparisonYStat(value as OptionalPlayerComparisonStat)} /></div> : null}
                  {isPlayerForm ? <div className="shrink-0"><span className="mb-0.5 block text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Form sample</span><PillRadio options={competition === "international" || competition === "origin" ? ["L1", "L3"] : ["L3", "L5"]} value={`L${formWindow}`} onChange={(value) => setFormWindow(Number(value.slice(1)) as FormWindow)} /></div> : null}
                  <div className="w-22 shrink-0"><Select label="Position" compact value={playerPosition} options={["All positions", ...PLAYER_ATTACK_POSITIONS]} onChange={(value) => {
                    const nextPosition = value as PlayerPositionFilter;
                    setPlayerPosition(nextPosition);
                    if (isPlayerVsTeam) setPlayerVsTeamPlayer("All players");
                  }} /></div>
                  <div className="w-18 shrink-0"><Select label="Season" compact value={year} options={activeAvailableYears} onChange={(value) => void changeYear(value)} /></div>
                  <div className="w-22 shrink-0"><Select label="Round" compact value={round} options={roundOptions} onChange={changeRound} disabled={isPlayerVariance} /></div>
                </div>
              </div>
              <PlotSummary title={playerPlotDisplayTitle}>
                <InfoCircleButton open={playerInfoOpen} onClick={() => setPlayerInfoOpen((current) => !current)} controls="player-plot-info" />
                <FiltersButton open={playerFiltersOpen} onClick={() => setPlayerFiltersOpen((current) => !current)} controls="player-plot-filters" />
              </PlotSummary>
              {playerFiltersOpen ? (
                <div id="player-plot-filters" className="flex items-end gap-3 overflow-x-auto border-b border-nrl-border bg-nrl-panel-2 px-4 py-3 [scrollbar-width:thin]">
                  {!isPlayerForm && !isPlayerVsTeam && !isPlayerVariance ? <div className="w-28 shrink-0"><Select label="Plot points" compact value={isPlayerGameMode ? "Games" : "Player"} options={[{ value: "Player", label: "One per player" }, { value: "Games", label: "One per game" }]} onChange={(value) => setPlayerPlotMode(value === "Games" ? "games" : "players")} disabled={round !== "all"} /></div> : null}
                  {playerSection === "Attack" && isPlayerEfficiency ? <VolumeAxisToggle checked={playerEfficiencyShowsVolume} onChange={(checked) => { setPlayerEfficiencyView(checked ? "Volume axis" : "Efficiency"); if (checked) setPlayerEfficiencyStat2("None"); }} /> : null}
                  <label className="flex w-24 shrink-0 flex-col gap-0.5">
                    <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min mins</span>
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={playerMinimumMinutes}
                      onChange={(event) => setPlayerMinimumMinutes(Math.min(80, Math.max(0, Number(event.target.value) || 0)))}
                      className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent"
                    />
                  </label>
                  {!isPlayerForm ? <GameWindowButtons value={gameWindow} onChange={(value) => void changeGameWindow(value)} disabled={round !== "all"} /> : null}
                  {!isPlayerForm ? <MinimumGamesFilter value={minimumGames} onChange={setMinimumGames} disabled={round !== "all" || gameWindow !== null} /> : null}
                  {competition === "cup" ? <CupLeagueFilter cupLeague={playerCupLeague} onCupLeagueChange={setPlayerCupLeague} /> : null}
                  {competition === "international" ? <InternationalCompetitionFilter value={internationalCompetition} onChange={(value) => { setInternationalCompetition(value); setRound("all"); }} /> : null}
                  {isPlayerForm ? <label className="flex w-24 shrink-0 flex-col gap-0.5"><span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min prior games</span><input type="number" min={1} max={20} value={minPriorGames} onChange={(event) => setMinPriorGames(Math.min(20, Math.max(1, Number(event.target.value) || 1)))} className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent" /></label> : null}
                  {playerSection === "Attack" && playerAttackPlot === "Stats" && (!isPlayerGameMode || round !== "all") ? (
                    <div className={`flex shrink-0 flex-col gap-0.5 ${round !== "all" ? "opacity-50" : ""}`}>
                      <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Values</span>
                      <PillRadio options={["Per game", "Season total"]} value={playerStatsAggregation} onChange={(value) => setPlayerStatsAggregation(value as PlayerStatsAggregation)} disabled={round !== "all"} />
                    </div>
                  ) : null}
                </div>
              ) : null}
              <div className="relative p-2 sm:p-4">
                {loading ? (
                  <div className="absolute inset-0 z-20 grid place-items-center bg-nrl-panel">
                    <span aria-label="Loading season" role="status" className="h-10 w-10 animate-spin rounded-full border-[3px] border-nrl-accent/25 border-t-nrl-accent" />
                  </div>
                ) : null}
                <TeamQuadrantScatter
                  key={`${playerSection}-${playerAttackPlot}-${playerPlotMode}-${playerStatsAggregation}-${playerEfficiencyBaseMetric}-${playerEfficiencyOutputMetric}-${playerEfficiencyStat2}-${playerEfficiencyView}-${activePlayerComparisonXStat}-${activePlayerComparisonYStat}-${playerVsTeamStat}-${playerVsTeamTeamStat}-${playerVarianceStat}-${effectivePlayerVsTeamPlayer}-${playerPositionDisplay}-${year}`}
                  points={isPlayerVariance ? playerVariancePoints : isPlayerVsTeam ? playerVsTeamPoints : isPlayerForm ? playerFormPoints : playerSection === "Defense" ? playerDefencePoints : isPlayerEfficiency ? playerAttackPoints : playerAttackComparisonPoints}
                  teamLogos={{}}
                  useLogos={false}
                  pointImages={isPlayerVariance ? playerVariancePointImages : isPlayerVsTeam ? playerVsTeamPointImages : isPlayerForm ? playerFormPointImages : playerPointImages}
                  searchEntityLabel="players"
                  emptyMessage={isPlayerVariance ? `No ${playerPositionDisplayLower} have ${playerMinimumGames} qualifying games for a variance calculation.` : isPlayerVsTeam ? `No matched player and team games are available for ${effectivePlayerVsTeamPlayer === "All players" ? playerPositionDisplayLower : effectivePlayerVsTeamPlayer}.` : isPlayerForm ? `No ${playerPositionDisplayLower} have L${formWindow} plus ${minPriorGames} prior games this season.` : round !== "all" ? `No ${playerPositionDisplayLower} recorded a qualifying appearance in Round ${round}.` : `No ${playerPositionDisplayLower} have ${playerMinimumGames} qualifying games this season.`}
                  ariaLabel={isPlayerVariance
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
                        : `${playerPositionDisplay} ${activePlayerComparisonXStat.toLowerCase()} against ${effectivePlayerComparisonYStat.toLowerCase()} ${isPlayerTeamProportion ? "team proportion" : isPlayerStatsTotals ? "totals" : playerUsesPer80 ? "per 80 minutes" : "per qualifying game"} scatter plot`}
                  xAxisLabel={withGameWindow(isPlayerVariance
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
                        : `${activePlayerComparisonXStat.toUpperCase()} ${isPlayerTeamProportion ? "TEAM SHARE · %" : isPlayerStatsTotals ? "TOTAL" : `PER ${playerUsesPer80 ? "80 MINUTES" : "QUALIFYING GAME"}`} →`, isPlayerForm ? null : gameWindow)}
                  yAxisLabel={withGameWindow(isPlayerVariance ? "" : isPlayerVsTeam ? `PLAYER ${playerVsTeamStat.toUpperCase()} PER MATCH ↑` : isPlayerForm ? `L${formWindow} ${playerFormStat.toUpperCase()}${playerFormPerStat === "None" ? " PER GAME" : ` PER ${playerFormPerStat.toUpperCase()}`} ↑` : playerSection === "Defense" ? "TACKLE EFFICIENCY · BETTER ↑" : isPlayerSingleStat ? "" : isPlayerEfficiency ? playerEfficiencyHasStat2 ? `${playerEfficiencyStat2.toUpperCase()} PER ${playerEfficiencyUnit.toUpperCase()} · ${playerEfficiencyStat2HigherIsBetter ? "BETTER" : "WORSE"} ↑` : `${playerEfficiencyBaseMetric.toUpperCase()} PER ${playerEfficiencyUsesPer80 ? "80 MINUTES" : "QUALIFYING GAME"} · MORE ↑` : playerComparisonYIsPassRunRatio ? "PASS TO RUN RATIO · HIGHER ↑" : playerComparisonYIsPtbSpeed ? "PLAY-THE-BALL SPEED · AVERAGE SECONDS · SLOWER ↑" : playerComparisonYIsTackleEfficiency ? "TACKLE EFFICIENCY · % · BETTER ↑" : `${effectivePlayerComparisonYStat.toUpperCase()} ${isPlayerTeamProportion ? "TEAM SHARE · %" : isPlayerStatsTotals ? "TOTAL" : `PER ${playerUsesPer80 ? "80 MINUTES" : "QUALIFYING GAME"}`} ↑`, isPlayerForm ? null : gameWindow)}
                  xMetricLabel={isPlayerVariance ? `${playerVarianceStat} SD` : isPlayerVsTeam ? `Team ${playerVsTeamTeamStat}` : isPlayerForm ? "Prior" : playerSection === "Defense" ? playerUsesPer80 ? "Tackles/80" : "Tackles/game" : isPlayerEfficiency ? `${playerEfficiencyOutputMetric}/${playerEfficiencyUnit}` : playerComparisonXIsPassRunRatio ? "Pass/run" : playerComparisonXIsPtbSpeed ? "PTB speed" : `${activePlayerComparisonXStat}${isPlayerTeamProportion ? " share" : isPlayerStatsTotals ? " total" : playerUsesPer80 ? "/80" : "/game"}`}
                  yMetricLabel={isPlayerVariance ? "" : isPlayerVsTeam ? `Player ${playerVsTeamStat}` : isPlayerForm ? `L${formWindow}` : playerSection === "Defense" ? "Tackle efficiency" : isPlayerEfficiency ? playerEfficiencyHasStat2 ? `${playerEfficiencyStat2}/${playerEfficiencyUnit}` : `${playerEfficiencyBaseMetric}/${playerEfficiencyUsesPer80 ? "80" : "game"}` : isPlayerSingleStat ? "" : playerComparisonYIsPassRunRatio ? "Pass/run" : playerComparisonYIsPtbSpeed ? "PTB speed" : `${effectivePlayerComparisonYStat}${isPlayerTeamProportion ? " share" : isPlayerStatsTotals ? " total" : playerUsesPer80 ? "/80" : "/game"}`}
                  xValueSuffix={isPlayerVariance ? playerVarianceStat === "Play-the-ball speed" ? "s" : "" : isPlayerVsTeam ? playerVsTeamTeamStat === "Possession" || playerVsTeamTeamStat === "Completion rate" ? "%" : playerVsTeamTeamStat === "PTB" ? "s" : "" : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? "s" : "" : isPlayerTeamProportion || playerComparisonXIsTackleEfficiency ? "%" : playerComparisonXIsPtbSpeed ? "s" : ""}
                  yValueSuffix={isPlayerVariance ? "" : isPlayerVsTeam ? playerVsTeamStat === "Play-the-ball speed" ? "s" : "" : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? "s" : "" : playerSection === "Defense" || isPlayerTeamProportion || playerComparisonYIsTackleEfficiency ? "%" : playerComparisonYIsPtbSpeed ? "s" : ""}
                  xValueDecimals={isPlayerVariance ? playerVarianceStat === "Play-the-ball speed" ? 2 : 1 : isPlayerVsTeam ? playerVsTeamTeamStat === "PTB" || playerVsTeamTeamStat === "Pass to run ratio" ? 2 : 1 : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? 2 : playerFormPerStat === "None" ? 1 : 2 : isPlayerEfficiency ? playerEfficiencyYDecimals : playerComparisonXIsPtbSpeed || playerComparisonXIsPassRunRatio ? 2 : playerComparisonXIsTackleEfficiency ? 1 : isPlayerStatsTotals ? 0 : 1}
                  yValueDecimals={isPlayerVsTeam ? playerVsTeamStat === "Play-the-ball speed" || playerVsTeamStat === "Pass to run ratio" ? 2 : 1 : isPlayerForm ? playerFormStat === "Play-the-ball speed" && playerFormPerStat === "None" ? 2 : playerFormPerStat === "None" ? 1 : 2 : playerSection === "Defense" ? 1 : isPlayerEfficiency ? playerEfficiencyHasStat2 ? playerEfficiencyStat2Decimals : 1 : playerComparisonYIsPtbSpeed || playerComparisonYIsPassRunRatio ? 2 : playerComparisonYIsTackleEfficiency ? 1 : isPlayerStatsTotals ? 0 : 1}
                  xHigherIsBetter={isPlayerVariance ? false : isPlayerForm || playerSection !== "Attack" || (isPlayerVsTeam ? teamStatHigherIsBetter(playerVsTeamTeamStat, false) : isPlayerEfficiency ? playerEfficiencyHigherIsBetter : playerComparisonXHigherIsBetter)}
                  yHigherIsBetter={playerSection !== "Attack" || (isPlayerVsTeam ? !LOWER_IS_BETTER_STATS.has(playerVsTeamStat) : isPlayerEfficiency ? playerEfficiencyHasStat2 ? playerEfficiencyStat2HigherIsBetter : true : playerComparisonYHigherIsBetter)}
                  quadrants={isPlayerVsTeam ? comparisonQuadrants(`Team ${playerVsTeamTeamStat}`, `Player ${playerVsTeamStat}`, "", teamStatHigherIsBetter(playerVsTeamTeamStat, false)) : playerSection === "Defense" ? PLAYER_TACKLE_QUADRANTS : isPlayerEfficiency ? playerEfficiencyHasStat2 ? comparisonQuadrants(playerEfficiencyOutputMetric, playerEfficiencyStat2, " efficiency", playerEfficiencyHigherIsBetter) : PLAYER_EFFICIENCY_QUADRANTS : playerComparisonQuadrants}
                  minXPadding={isPlayerVariance ? 0.1 : isPlayerEfficiency ? playerEfficiencyMinYPadding : isPlayerTeamProportion ? 0.5 : 1}
                  minYPadding={playerSection === "Defense" ? 2 : isPlayerEfficiency && playerEfficiencyShowsVolume ? 1 : isPlayerEfficiency && playerEfficiencyHasStat2 ? playerEfficiencyStat2.includes("metres") ? 0.2 : 0.01 : isPlayerEfficiency ? playerEfficiencyMinYPadding : isPlayerTeamProportion ? 0.5 : 1}
                  singleAxis={isPlayerForm || isPlayerVsTeam ? false : isPlayerSingleStat}
                  comparisonLine={isPlayerForm}
                  comparisonHigherIsBetter={!LOWER_IS_BETTER_STATS.has(playerFormStat)}
                  uniformPointColor={isPlayerVsTeam || (!isPlayerVariance && !isPlayerForm && playerPlotMode === "games")}
                />
              </div>
              {playerInfoOpen ? (
                <div id="player-plot-info" className="grid gap-3 border-t border-nrl-border bg-nrl-panel-2 px-4 py-4 text-[10px] leading-relaxed text-nrl-muted md:grid-cols-2">
                  <div><span className="font-black text-nrl-text">Position sample</span><br />{isPlayerVsTeam ? effectivePlayerVsTeamPlayer === "All players" ? `${playerPositionDisplay} with at least ${playerMinimumGames} matched player and team games.` : `${effectivePlayerVsTeamPlayer}'s matched games while selected as ${playerPositionDisplayLower}.` : round !== "all" && !isPlayerForm ? `${playerPositionDisplay} with a qualifying appearance in Round ${round}.` : `${playerPositionDisplay} with at least ${isPlayerForm ? formWindow + minPriorGames : playerMinimumGames} qualifying games in position.`} Games below {playerMinimumMinutes} minutes are excluded. Per-80 back samples require at least 60 total minutes. Recorded positions are used, with jersey number only used when position data is unavailable.</div>
                  <div><span className="font-black text-nrl-text">{isPlayerVariance ? "Standard deviation" : isPlayerVsTeam ? "Player vs team" : isPlayerForm ? "Prior" : "Player / Games"}</span><br />{isPlayerVariance ? `Each point is one player's population standard deviation for match-level ${playerVarianceStat.toLowerCase()}. Lower values mean more consistent output.` : isPlayerVsTeam ? effectivePlayerVsTeamPlayer === "All players" ? "Each point is one player. The horizontal value is their team's average in the same matches; the vertical value is the player's average." : "Each point is one match for the selected player, comparing their result with their team's result in that match." : isPlayerForm ? `The horizontal value averages every qualifying season game before the latest ${formWindow}. At least ${minPriorGames} prior games are required.` : "Player mode combines each player's qualifying sample into one point. Games mode shows every game from that same sample as its own point."}</div>
                  <div><span className="font-black text-nrl-text">{isPlayerForm ? `L${formWindow} form` : "Game window"}</span><br />{isPlayerForm ? `The vertical value averages the latest ${formWindow} games. The diagonal is no change; point colour shows whether the selected stat improved or worsened.` : round !== "all" ? `Only qualifying appearances from Round ${round} are included.` : gameWindow === null ? isPlayerVsTeamSelected ? "All matched games for the selected player are included." : `All qualifying games are included for players with at least ${playerMinimumGames} appearances.` : `L${gameWindow} uses each player's latest ${gameWindow} qualifying games from 2026 and requires that full sample.`}</div>
                  <div><span className="font-black text-nrl-text">Minutes adjustment</span><br />{
                    isPlayerVariance
                      ? `Variance uses raw ${playerVarianceStat.toLowerCase()} from each qualifying match after the minimum-minutes filter; no per-80 adjustment is applied.`
                    : isPlayerVsTeam
                      ? `Player ${playerVsTeamStat.toLowerCase()} and team ${playerVsTeamTeamStat.toLowerCase()} use values from the same team-game; no per-80 adjustment is applied.`
                    : isPlayerGameMode
                      ? playerSection === "Defense"
                        ? "Each point shows that game's tackle efficiency, with tackles normalised per 80 minutes for backs. Forwards exclude games below 60% of the player's median minutes in that position."
                        : isPlayerEfficiency
                          ? playerEfficiencyHasStat2
                            ? `Each point compares that game's ${playerEfficiencyOutputMetric.toLowerCase()} and ${playerEfficiencyStat2.toLowerCase()}, with both divided by ${playerEfficiencyBaseMetric.toLowerCase()}.`
                            : playerEfficiencyBaseMetric === "Minutes"
                            ? `Each point shows that game's ${playerEfficiencyOutputMetric.toLowerCase()} divided by minutes played. Volume is minutes played.`
                            : `Each point shows that game's ${playerEfficiencyOutputMetric.toLowerCase()} divided by ${playerEfficiencyBaseMetric.toLowerCase()}. Volume is normalised per 80 minutes for backs and uses the game total for forwards.`
                          : isPlayerTeamProportion
                            ? "Each point shows the player's selected-stat share of their team's total in that game. Appearances below 40 minutes are excluded."
                            : "Each point shows that game's selected stats, normalised per 80 minutes for backs and using the game total for forwards."
                    : playerSection === "Defense"
                      ? "Backs are normalised to tackles per 80 minutes; tackle efficiency is averaged across qualifying games. Forwards exclude games below 60% of the player's median minutes in that position."
                      : isPlayerEfficiency
                        ? playerEfficiencyShowsVolume
                          ? playerEfficiencyBaseMetric === "Minutes"
                            ? `The volume axis shows average minutes played per qualifying game. Efficiency is total ${playerEfficiencyOutputMetric.toLowerCase()} divided by total minutes played. Forwards exclude games below 60% of the player's median minutes in that position.`
                            : `${playerEfficiencyBaseMetric} are normalised per 80 minutes for backs and per qualifying game for forwards. Efficiency is total ${playerEfficiencyOutputMetric.toLowerCase()} divided by total ${playerEfficiencyBaseMetric.toLowerCase()}. Forwards exclude games below 60% of the player's median minutes in that position.`
                          : playerEfficiencyHasStat2
                            ? `${playerEfficiencyOutputMetric} and ${playerEfficiencyStat2.toLowerCase()} are each divided by total ${playerEfficiencyBaseMetric.toLowerCase()} so their efficiencies can be compared directly. Forwards exclude games below 60% of the player's median minutes in that position.`
                            : `Efficiency is total ${playerEfficiencyOutputMetric.toLowerCase()} divided by total ${playerEfficiencyBaseMetric.toLowerCase()}. Enable Volume axis to compare it with ${playerEfficiencyBaseMetric.toLowerCase()} per ${playerEfficiencyUsesPer80 ? "80 minutes" : "qualifying game"}. Forwards exclude games below 60% of the player's median minutes in that position.`
                        : isPlayerTeamProportion
                          ? isPlayerSingleStat
                            ? `For each qualifying appearance of at least 40 minutes, the player's ${activePlayerComparisonXStat.toLowerCase()} are divided by their team's total from that same game. The game-level percentages are then averaged. Games where the team recorded zero are excluded. Forwards also exclude games below 60% of the player's median minutes in that position.`
                            : `For each qualifying appearance of at least 40 minutes, the player's ${activePlayerComparisonXStat.toLowerCase()} and ${activePlayerComparisonYStat.toLowerCase()} are divided by their team's totals from that same game. The game-level percentages are then averaged. Games where the team recorded zero for a selected stat are excluded from that stat's average. Forwards also exclude games below 60% of the player's median minutes in that position.`
                          : isPlayerStatsTotals
                            ? "Each selected stat is summed across the qualifying sample. Forwards exclude games below 60% of the player's median minutes in that position."
                            : `Each selected stat is normalised per 80 minutes for backs and per qualifying game for forwards. Forwards exclude games below 60% of the player's median minutes in that position.`
                  }</div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="grid min-h-80 place-items-center p-6 text-center text-sm font-black text-nrl-muted">{playerSection} player plots are next.</div>
          )}
        </section>
      ) : (
        <section className="overflow-hidden rounded-2xl border border-nrl-border bg-nrl-panel shadow-[0_18px_42px_rgba(0,0,0,0.18)]">
          {entity === "Teams" ? (
            <div className="flex items-end gap-3 border-b border-nrl-border px-4 py-3">
              <div className="flex min-w-0 flex-1 items-end gap-2 overflow-x-auto [scrollbar-width:thin]">
                {isTeamStatsComparison || isTeamEfficiency ? (
                  <div className="w-24 shrink-0">
                    <Select label="Stats" compact value={isDefense ? "Against" : "For"} options={["For", "Against"]} onChange={(value) => {
                      setTeamSection(value === "Against" ? "Defense" : "Attack");
                      if (value === "Against") setDefencePlot(isTeamEfficiencyHeatmap ? "Efficiency heatmap" : isTeamPositionHeatmap ? "Matchup heatmap" : isTeamEfficiency ? "Defensive Efficiency" : "Stats Conceded");
                      else setAttackPlot(isTeamEfficiencyHeatmap ? "Efficiency heatmap" : isTeamPositionHeatmap ? "Attack heatmap" : isTeamEfficiency ? "Efficiency" : "Stats");
                    }} />
                  </div>
                ) : null}
                {isTeamStatsComparison ? <div className="w-32 shrink-0"><Select label="Stat 1" compact value={activeTeamXStat} options={teamStatSelectOptions(isTeamDefenceStatsConceded ? TEAM_DEFENCE_CONCEDED_STATS : TEAM_ATTACK_COMPARISON_STATS, canAccessModelPlots)} onChange={(value) => { if (isTeamDefenceStatsConceded) setTeamDefenceXStat(value as TeamDefenceConcededStat); else setTeamAttackXStat(value as TeamAttackComparisonStat); refreshSelectedTeamModelStat(value); }} /></div> : null}
                {isTeamStatsComparison ? <div className="w-36 shrink-0"><Select label="Stat 2" compact value={activeTeamYStat} options={[{ value: "None", label: "Add stat 2" }, ...teamStatSelectOptions(isTeamDefenceStatsConceded ? TEAM_DEFENCE_CONCEDED_STATS : TEAM_ATTACK_COMPARISON_STATS, canAccessModelPlots)]} onChange={(value) => { if (isTeamDefenceStatsConceded) setTeamDefenceYStat(value as OptionalTeamDefenceComparisonStat); else setTeamAttackYStat(value as OptionalTeamAttackComparisonStat); refreshSelectedTeamModelStat(value); }} /></div> : null}
                {isTeamVariance ? <div className="w-32 shrink-0"><Select label="Variance stat" compact value={teamVarianceStat} options={TEAM_ATTACK_COMPARISON_STATS.filter((stat) => !LOCKED_TEAM_STATS.has(stat))} onChange={(value) => setTeamVarianceStat(value as TeamAttackComparisonStat)} /></div> : null}
                {isTeamForm ? <div className="w-28 shrink-0"><Select label="Stat 1" compact value={teamFormStat} options={[...PLAYER_ATTACK_COMPARISON_STATS]} onChange={(value) => setTeamFormStat(value as PlayerAttackComparisonStat)} /></div> : null}
                {isTeamForm ? <div className="w-32 shrink-0"><Select label="Per stat" compact value={teamFormPerStat} options={[{ value: "None", label: "Add per stat" }, ...PLAYER_ATTACK_COMPARISON_STATS]} onChange={(value) => setTeamFormPerStat(value as OptionalPlayerComparisonStat)} /></div> : null}
                {isTeamForm ? <div className="shrink-0"><span className="mb-0.5 block text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Form sample</span><PillRadio options={competition === "international" || competition === "origin" ? ["L1", "L3"] : ["L3", "L5"]} value={`L${formWindow}`} onChange={(value) => setFormWindow(Number(value.slice(1)) as FormWindow)} /></div> : null}
                {isTeamEfficiency ? <div className="w-22 shrink-0"><Select label="Per" compact value={activeTeamEfficiencyBaseMetric} options={[...TEAM_ATTACK_EFFICIENCY_BASE_STATS]} onChange={(value) => isTeamDefenceEfficiency ? setTeamDefenceEfficiencyBaseMetric(value as TeamAttackEfficiencyBaseStat) : setTeamEfficiencyBaseMetric(value as TeamAttackEfficiencyBaseStat)} /></div> : null}
                {isTeamEfficiency ? <div className="w-28 shrink-0"><Select label="Output stat" compact value={activeTeamEfficiencyOutputMetric} options={[...TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS]} onChange={(value) => isTeamDefenceEfficiency ? setTeamDefenceEfficiencyOutputMetric(value as TeamAttackEfficiencyOutputStat) : setTeamEfficiencyOutputMetric(value as TeamAttackEfficiencyOutputStat)} /></div> : null}
                {isForVsAgainstPlot ? <div className="w-32 shrink-0"><Select label="For stat" compact value={teamForStat} options={[...TEAM_FOR_AGAINST_STATS]} onChange={(value) => setTeamForStat(value as TeamAttackComparisonStat)} /></div> : null}
                {isForVsAgainstPlot ? <div className="w-32 shrink-0"><Select label="Against stat" compact value={teamAgainstStat} options={[...TEAM_FOR_AGAINST_STATS]} onChange={(value) => setTeamAgainstStat(value as TeamAttackComparisonStat)} /></div> : null}
                {isTeamSharePlot ? <div className="w-24 shrink-0"><Select label="Stat" compact value={teamShareMetric} options={[...TEAM_SHARE_METRICS]} onChange={(value) => setTeamShareMetric(value as TeamShareMetric)} /></div> : null}
                <div className="w-18 shrink-0"><Select label="Season" compact value={year} options={activeAvailableYears} onChange={(value) => void changeYear(value)} /></div>
                {!isTeamPositionHeatmap ? <div className="w-22 shrink-0"><Select label="Round" compact value={round} options={roundOptions} onChange={changeRound} disabled={isTeamVariance} /></div> : null}
              </div>
            </div>
          ) : null}

          <PlotSummary title={teamPlotDisplayTitle}>
            <InfoCircleButton open={teamInfoOpen} onClick={() => setTeamInfoOpen((current) => !current)} controls="team-plot-info" />
            <FiltersButton open={teamFiltersOpen} onClick={() => setTeamFiltersOpen((current) => !current)} controls="team-plot-filters" />
          </PlotSummary>
          {teamFiltersOpen ? (
            <div id="team-plot-filters" className="flex items-end gap-3 overflow-x-auto border-b border-nrl-border bg-nrl-panel-2 px-4 py-3 [scrollbar-width:thin]">
              {!isTeamPositionHeatmap && (!isOther || isRuckDominancePlot || isForVsAgainstPlot) && !isTeamForm && !isTeamVariance ? <div className="w-28 shrink-0"><Select label="Plot points" compact value={mode === "season" ? "Team" : "Games"} options={[{ value: "Team", label: "One per team" }, { value: "Games", label: "One per game" }]} onChange={(value) => setMode(value === "Team" ? "season" : "games")} disabled={round !== "all"} /></div> : null}
              {!isTeamPositionHeatmap && mode === "games" && !isTeamForm && !isTeamVariance ? <div className="w-28 shrink-0"><Select label="Team" compact value={selectedTeam} options={teamFilterOptions} onChange={setSelectedTeam} /></div> : null}
              {isTeamAttackEfficiency ? <VolumeAxisToggle checked={teamEfficiencyShowsVolume} onChange={(checked) => setTeamEfficiencyView(checked ? "Volume axis" : "Efficiency")} /> : null}
              {isTeamDefenceEfficiency ? <VolumeAxisToggle checked={teamDefenceEfficiencyShowsVolume} onChange={(checked) => setTeamDefenceEfficiencyView(checked ? "Volume axis" : "Efficiency")} /> : null}
              {!isTeamForm ? <GameWindowButtons value={gameWindow} onChange={(value) => void changeGameWindow(value)} disabled={round !== "all"} /> : null}
              {isTeamForm ? <label className="flex w-24 shrink-0 flex-col gap-0.5"><span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min prior games</span><input type="number" min={1} max={20} value={minPriorGames} onChange={(event) => setMinPriorGames(Math.min(20, Math.max(1, Number(event.target.value) || 1)))} className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent" /></label> : null}
              {competition === "international" ? <InternationalCompetitionFilter value={internationalCompetition} onChange={(value) => { setInternationalCompetition(value); setRound("all"); }} /> : null}
            </div>
          ) : null}

          <div className="relative p-2 sm:p-4">
            {loading ? (
              <div className="absolute inset-0 z-20 grid place-items-center bg-nrl-panel">
                <span aria-label="Loading season" role="status" className="h-10 w-10 animate-spin rounded-full border-[3px] border-nrl-accent/25 border-t-nrl-accent" />
              </div>
            ) : null}
            {isTeamPositionHeatmap ? (
              <MatchupHeatmap teamLogos={teamLogos} year={year} competition={competition} round={round} roundOptions={roundOptions} gameWindow={gameWindow} initialRows={selectedPlayerSeasonRows} direction={isAttackHeatmap || isTeamAttackEfficiencyHeatmap ? "attack" : "defense"} efficiency={isTeamEfficiencyHeatmap} onRoundChange={changeRound} onDirectionChange={(direction) => {
                if (direction === "attack") {
                  setTeamSection("Attack");
                  setAttackPlot(isTeamEfficiencyHeatmap ? "Efficiency heatmap" : "Attack heatmap");
                } else {
                  setTeamSection("Defense");
                  setDefencePlot(isTeamEfficiencyHeatmap ? "Efficiency heatmap" : "Matchup heatmap");
                }
              }} />
            ) : modelPlotLocked ? (
              <ModelPlotLock plotName={isXPoints ? "xPoints" : isRuckDominancePlot ? "Ruck Dominance Rating" : selectedModelStatName || "contact and line defense rating"} />
            ) : isTeamSharePlot ? (
              <ReceiptShareLines series={teamShareSeries} metric={teamShareMetric} loading={loading} />
            ) : (
              <TeamQuadrantScatter
                points={plottedTeamPoints}
                teamLogos={teamLogos}
                ariaLabel={teamScatterAriaLabel}
                xAxisLabel={withGameWindow(teamXAxisLabel, isTeamForm ? null : gameWindow)}
                yAxisLabel={withGameWindow(teamYAxisLabel, isTeamForm ? null : gameWindow)}
                xMetricLabel={teamXMetricLabel}
                yMetricLabel={teamYMetricLabel}
                xValueSuffix={isTeamVariance && (teamVarianceStat === "Possession" || teamVarianceStat === "Completion rate") ? "%" : teamXValueSuffix}
                yValueSuffix={teamYValueSuffix}
                xValueDecimals={isTeamVariance ? teamVarianceStat === "PTB" || teamVarianceStat === "Pass to run ratio" ? 2 : 1 : isTeamForm ? teamFormPerStat === "None" ? 1 : 2 : isTeamEfficiency ? teamEfficiencyYDecimals : isForVsAgainstPlot && teamForStat === "PTB" ? 2 : isTeamStatsComparison && activeTeamXStat === "PTB" ? 2 : 1}
                yValueDecimals={isTeamForm ? teamFormPerStat === "None" ? 1 : 2 : isForVsAgainstPlot && teamAgainstStat === "PTB" ? 2 : isTeamStatsComparison && effectiveTeamYStat === "PTB" ? 2 : 1}
                comparisonLine={isXPoints || isTeamForm}
                comparisonHigherIsBetter={!LOWER_IS_BETTER_STATS.has(teamFormStat)}
                rSquared={teamGameRSquared}
                colorByQuadrant={isAttack || isTeamDefenceStatsConceded || isTeamDefenceEfficiency || isForVsAgainstPlot}
                uniformPointColor={!isTeamVariance && !isTeamForm && mode === "games"}
                xHigherIsBetter={isTeamVariance ? false : isTeamForm || isXPoints || isRuckDominancePlot || isTeamAttackEfficiency || (isForVsAgainstPlot && teamForHigherIsBetter) || (isTeamStatsComparison && activeTeamXHigherIsBetter)}
                yHigherIsBetter={isForVsAgainstPlot ? teamAgainstHigherIsBetter : isTeamStatsComparison ? activeTeamYHigherIsBetter : true}
                quadrants={isXPoints ? XPOINTS_QUADRANTS : isForVsAgainstPlot ? teamForAgainstQuadrants : isTeamDefenceEfficiency ? DEFENSIVE_EFFICIENCY_QUADRANTS : isTeamAttackEfficiency ? PLAYER_EFFICIENCY_QUADRANTS : isTeamDefenceStatsConceded ? teamDefenceQuadrants : isAttack ? teamAttackQuadrants : DEFENCE_QUADRANTS}
                minXPadding={isTeamVariance ? 0.1 : isXPoints ? 2 : isForVsAgainstPlot ? teamForMeta.minPadding : isTeamEfficiency ? activeTeamEfficiencyOutputMetric.includes("metres") ? 0.2 : 0.01 : isTeamStatsComparison ? activeTeamXMeta.minPadding : 2}
                minYPadding={isXPoints ? 2 : isForVsAgainstPlot ? teamAgainstMeta.minPadding : isTeamEfficiency && activeTeamEfficiencyShowsVolume ? 1 : isTeamEfficiency ? activeTeamEfficiencyOutputMetric.includes("metres") ? 0.2 : 0.01 : isTeamStatsComparison ? activeTeamYMeta.minPadding : 3}
                singleAxis={isTeamForm ? false : isTeamSingleStat}
              />
            )}
          </div>

          {teamInfoOpen ? <div id="team-plot-info" className="grid gap-3 border-t border-nrl-border bg-nrl-panel-2 px-4 py-4 text-[10px] leading-relaxed text-nrl-muted md:grid-cols-2">
            <div><span className="font-black text-nrl-text">{isTeamForm ? "Prior" : "Game window"}</span><br />{isTeamForm ? `The horizontal value averages every season game before the latest ${formWindow}. Teams need at least ${minPriorGames} prior games.` : gameWindow === null ? "All team games in the selected season are included." : `L${gameWindow} uses each team's latest ${gameWindow} games from 2026. Season mode aggregates that sample; Team Games mode shows those individual games.`}</div>
            {isTeamPositionHeatmap ? (
              <div><span className="font-black text-nrl-text">{isTeamEfficiencyHeatmap ? "Team efficiency" : isAttackHeatmap ? "Team output" : "Opposition output"}</span><br />{isTeamEfficiencyHeatmap ? "Output is divided by the selected per stat for each position group. Green means better and red means worse, scaled independently within each position." : "Raw average combined output per position group per game. Green means less and red means more, scaled independently within each position."}</div>
            ) : isTeamSharePlot ? (
              <>
                <div><span className="font-black text-nrl-text">Starter groups</span><br />Recorded starting positions are used. Each position group&apos;s share of team {teamShareMetric.toLowerCase()}. Fullback, Wingers, Centres, Halves, Edges and Middles are included; Hooker and interchange are excluded.</div>
                <div><span className="font-black text-nrl-text">Average {teamShareMetric.toLowerCase()} share</span><br />Position-group starter {teamShareMetric.toLowerCase()} ÷ all team {teamShareMetric.toLowerCase()} × 100 for each game, averaged across the season.</div>
                <div><span className="font-black text-nrl-text">Interaction</span><br />Hover or focus a team to isolate its {teamShareMetric.toLowerCase()} profile.</div>
              </>
            ) : isForVsAgainstPlot ? (
              <>
                <div><span className="font-black text-nrl-text">For stat</span><br />The horizontal axis shows each team&apos;s average {teamForStat.toLowerCase()} produced per game.</div>
                <div><span className="font-black text-nrl-text">Against stat</span><br />The vertical axis shows average opponent {teamAgainstStat.toLowerCase()} produced against that team per game.</div>
                <div><span className="font-black text-nrl-text">Aggregation</span><br />Team mode averages the selected sample for each team. Games mode shows each individual matchup.</div>
              </>
            ) : isRuckDominancePlot ? (
              <>
                <div><span className="font-black text-nrl-text">Ruck Dominance Rating</span><br />A 50/50 blend of the attacking and defensive ratings, showing a team&apos;s overall control of the ruck. The baseline average is 50 and every 10 points represents one standard deviation. Higher is better.</div>
              </>
            ) : isXPoints ? (
              <>
                <div><span className="font-black text-nrl-text">{isDefenseXPoints ? "Defensive expectation" : "xPoints"}</span><br />{isDefenseXPoints ? "The horizontal axis is actual points conceded; the vertical axis is opponent xPoints. This mirror keeps defensive outperformance above the equality line." : "Expected points scored from the post-match model. Season mode shows each team's average per game."}</div>
                <div><span className="font-black text-nrl-text">Performance</span><br />{isDefenseXPoints ? "Green means fewer points were conceded than expected; red means more were conceded than expected." : "Green means actual points exceeded xPoints; red means actual points finished below xPoints."}</div>
                <div><span className="font-black text-nrl-text">Equality line</span><br />Points on the diagonal matched model expectation exactly.</div>
              </>
            ) : isTeamForm ? (
              <>
                <div><span className="font-black text-nrl-text">L{formWindow} form</span><br />The vertical value averages the latest {formWindow} games. The diagonal represents no change.</div>
                <div><span className="font-black text-nrl-text">Colour</span><br />Green indicates improvement and red indicates decline. For errors, penalties and missed tackles, a lower recent value is treated as improvement.</div>
              </>
            ) : isTeamVariance ? (
              <>
                <div><span className="font-black text-nrl-text">Standard deviation</span><br />Each point is one team&apos;s population standard deviation for match-level {teamVarianceStat.toLowerCase()}. Lower values mean more consistent output.</div>
                <div><span className="font-black text-nrl-text">Minimum sample</span><br />Teams need at least {gameWindow ?? 4} matches. The selected game window uses each team&apos;s latest matches.</div>
              </>
            ) : isAttack ? (
              isTeamAttackEfficiency ? (
                teamEfficiencyShowsVolume ? (
                  <>
                    <div><span className="font-black text-nrl-text">Efficiency</span><br />The horizontal axis is total {teamEfficiencyOutputMetric.toLowerCase()} divided by total {teamEfficiencyBaseMetric.toLowerCase()} in the selected sample.</div>
                    <div><span className="font-black text-nrl-text">Volume</span><br />The vertical axis is average team {teamEfficiencyBaseMetric.toLowerCase()} per game.</div>
                    <div><span className="font-black text-nrl-text">Profiles</span><br />League averages split teams by attacking volume and efficiency.</div>
                  </>
                ) : (
                  <div><span className="font-black text-nrl-text">Efficiency</span><br />Total {teamEfficiencyOutputMetric.toLowerCase()} divided by total {teamEfficiencyBaseMetric.toLowerCase()} in the selected sample. Enable Volume axis to compare efficiency with team volume per game.</div>
                )
              ) : isTeamSingleStat ? (
                <>
                  <div><span className="font-black text-nrl-text">{activeTeamXStat}{isTeamDefenceStatsConceded ? " conceded" : ""}</span><br />{isTeamDefenceStatsConceded ? activeTeamXMeta.description.replace("Average", "Average opponent") : activeTeamXMeta.description} {isTeamDefenceStatsConceded || !teamAttackXHigherIsBetter ? "Lower" : "Higher"} is better.</div>
                </>
              ) : (
                <>
                  <div><span className="font-black text-nrl-text">{teamAttackXStat}</span><br />{teamAttackXMeta.description} {teamAttackXHigherIsBetter ? "Higher" : "Lower"} is better.</div>
                  <div><span className="font-black text-nrl-text">{effectiveTeamAttackYStat}</span><br />{teamAttackYMeta.description} {teamAttackYHigherIsBetter ? "Higher" : "Lower"} is better.</div>
                  <div><span className="font-black text-nrl-text">Profiles</span><br />Choose either metric for each axis. League averages split the four attacking profiles.</div>
                </>
              )
            ) : isTeamDefenceEfficiency ? (
              teamDefenceEfficiencyShowsVolume ? (
                <>
                  <div><span className="font-black text-nrl-text">Defensive efficiency</span><br />The horizontal axis is total opponent {activeTeamEfficiencyOutputMetric.toLowerCase()} divided by total opponent {activeTeamEfficiencyBaseMetric.toLowerCase()} in the selected sample. Lower is better.</div>
                  <div><span className="font-black text-nrl-text">Volume faced</span><br />The vertical axis is average opponent {activeTeamEfficiencyBaseMetric.toLowerCase()} per game against each defense.</div>
                  <div><span className="font-black text-nrl-text">Profiles</span><br />League averages split teams by opponent volume and defensive efficiency.</div>
                </>
              ) : (
                <div><span className="font-black text-nrl-text">Defensive efficiency</span><br />Total opponent {activeTeamEfficiencyOutputMetric.toLowerCase()} divided by total opponent {activeTeamEfficiencyBaseMetric.toLowerCase()} in the selected sample. Lower is better. Enable Volume axis to compare efficiency with opponent volume per game.</div>
              )
            ) : isTeamDefenceStatsConceded && isTeamSingleStat ? (
              <>
                <div><span className="font-black text-nrl-text">{activeTeamXDisplayName}</span><br />{DEFENSIVE_RATING_STATS.has(activeTeamXStat) ? activeTeamXMeta.description : activeTeamXMeta.description.replace("Average", "Average opponent")} {activeTeamXHigherIsBetter ? "Higher" : "Lower"} is better.</div>
              </>
            ) : isTeamDefenceStatsConceded ? (
              <>
                <div><span className="font-black text-nrl-text">{activeTeamXDisplayName}</span><br />{DEFENSIVE_RATING_STATS.has(activeTeamXStat) ? activeTeamXMeta.description : activeTeamXMeta.description.replace("Average", "Average opponent")} {activeTeamXHigherIsBetter ? "Higher" : "Lower"} is better.</div>
                <div><span className="font-black text-nrl-text">{activeTeamYDisplayName}</span><br />{DEFENSIVE_RATING_STATS.has(effectiveTeamYStat) ? activeTeamYMeta.description : activeTeamYMeta.description.replace("Average", "Average opponent")} {activeTeamYHigherIsBetter ? "Higher" : "Lower"} is better.</div>
                <div><span className="font-black text-nrl-text">Profiles</span><br />Opponent match stats are attributed to the defending team. League averages split the four defensive profiles.</div>
              </>
            ) : (
              <>
                <div><span className="font-black text-nrl-text">Contact rating</span><br />(Opponent tackle breaks + opponent offloads) ÷ opponent runs × 100. Lower is better.</div>
                <div><span className="font-black text-nrl-text">Line Defense Rating</span><br />Context-adjusted line-break prevention, centred on 50. Higher is better.</div>
                <div><span className="font-black text-nrl-text">Profiles</span><br />League averages split the four defensive profiles. Contact improves right; line defense improves up.</div>
              </>
            )}
          </div> : null}
        </section>
      )}

      <section className="overflow-hidden rounded-2xl border border-nrl-border bg-nrl-panel shadow-[0_18px_42px_rgba(0,0,0,0.18)]">
        <div className="flex items-end justify-between gap-3 border-b border-nrl-border px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1 sm:max-w-80">
            <Select
              label="Pro model plot"
              value={proPlot}
              options={["Attack", "Defense", "Team context"].map((category) => ({
                label: category,
                options: PRO_MODEL_PLOTS.filter((plot) => plot.category === category).map((plot) => ({ value: plot.id, label: plot.title })),
              }))}
              onChange={(value) => {
                setProPlot(value as ProModelPlotId);
                setProInfoOpen(false);
              }}
            />
          </div>
          <div className="w-22 shrink-0"><Select label="Round" compact value={proRound} options={proRoundOptions} onChange={changeProRound} /></div>
          <span className="mb-1 shrink-0 rounded-full border border-violet-300/35 bg-violet-400/10 px-2.5 py-1 text-[8px] font-black uppercase tracking-[0.14em] text-violet-200">Pro</span>
        </div>

        <PlotSummary title={proPlotDisplayTitle}>
          <InfoCircleButton open={proInfoOpen} onClick={() => setProInfoOpen((current) => !current)} controls="pro-plot-info" />
          <FiltersButton open={proFiltersOpen} onClick={() => setProFiltersOpen((current) => !current)} controls="pro-plot-filters" />
        </PlotSummary>

        {proFiltersOpen ? (
          <div id="pro-plot-filters" className="flex items-end gap-3 overflow-x-auto border-b border-nrl-border bg-nrl-panel-2 px-4 py-3 [scrollbar-width:thin]">
            <div className="w-28 shrink-0"><Select label="Plot points" compact value={proMode === "season" ? "Team" : "Games"} options={[{ value: "Team", label: "One per team" }, { value: "Games", label: "One per game" }]} onChange={(value) => setProMode(value === "Team" ? "season" : "games")} disabled={proRound !== "all"} /></div>
            <GameWindowButtons value={proGameWindow} onChange={changeProGameWindow} disabled={proRound !== "all"} />
            <div className="w-18 shrink-0"><Select label="Season" compact value={proYear} options={availableYears} onChange={changeProYear} /></div>
          </div>
        ) : null}

        <div className="relative p-2 sm:p-4">
          {proLoading ? (
            <div className="absolute inset-0 z-20 grid place-items-center bg-nrl-panel">
              <span aria-label="Loading Pro model plot" role="status" className="h-10 w-10 animate-spin rounded-full border-[3px] border-violet-300/25 border-t-violet-300" />
            </div>
          ) : null}
          {!canAccessModelPlots ? (
            <ModelPlotLock plotName={activeProPlot.title} />
          ) : (
            <TeamQuadrantScatter
              key={`${proPlot}-${proMode}-${proYear}-${proGameWindow ?? "all"}`}
              points={proPlotPoints}
              teamLogos={teamLogos}
              emptyMessage="No model data is available for this selection."
              ariaLabel={`${activeProPlot.title} ${proIsSingleAxis ? "dot" : "scatter"} plot`}
              xAxisLabel={withGameWindow(proXAxisLabel, proGameWindow)}
              yAxisLabel={withGameWindow(proYAxisLabel, proGameWindow)}
              xMetricLabel={proIsXPoints ? proIsConceded ? "Actual points conceded" : "xPoints" : proIsContactDefense ? "Contact disruptions allowed" : proMetricName}
              yMetricLabel={proIsXPoints ? proIsConceded ? "xPoints conceded" : "Actual points" : proIsContactDefense ? "Line Defense Rating" : ""}
              xValueDecimals={1}
              yValueDecimals={1}
              comparisonLine={proIsXPoints}
              colorByQuadrant={proIsXPoints || proIsContactDefense}
              uniformPointColor={proMode === "games"}
              xHigherIsBetter={!proIsConceded && !proIsContactDefense && proPlot !== "ptb-rating"}
              yHigherIsBetter={!proIsConceded}
              quadrants={proIsConceded ? XPOINTS_CONCEDED_QUADRANTS : proIsXPoints ? XPOINTS_QUADRANTS : proIsContactDefense ? DEFENCE_QUADRANTS : comparisonQuadrants(proMetricName, proMetricName)}
              minXPadding={proIsXPoints || proIsContactDefense ? 2 : 1}
              minYPadding={proIsXPoints || proIsContactDefense ? 2 : 1}
              singleAxis={proIsSingleAxis}
            />
          )}
        </div>

        {proInfoOpen ? (
          <div id="pro-plot-info" className="grid gap-3 border-t border-nrl-border bg-nrl-panel-2 px-4 py-4 text-[10px] leading-relaxed text-nrl-muted md:grid-cols-2">
            <div><span className="font-black text-nrl-text">{activeProPlot.title}</span><br />{activeProPlot.description}</div>
            <div><span className="font-black text-nrl-text">Aggregation</span><br />Team mode averages the selected sample for each team. Games mode plots every individual matchup.</div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
