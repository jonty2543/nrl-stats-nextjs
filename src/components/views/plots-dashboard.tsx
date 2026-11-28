"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { TEAM_ATTACK_COMPARISON_STATS, TEAM_ATTACK_EFFICIENCY_BASE_STATS, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS, TEAM_DEFENCE_CONCEDED_STATS, type TeamAttackComparisonStat, type TeamAttackEfficiencyBaseStat, type TeamAttackEfficiencyOutputStat, type TeamDefenceConcededStat } from "@/lib/data/attack-ratings";
import { type DefencePlotMode } from "@/lib/data/defence-ratings";
import { selectTeamShareSourceRows, TEAM_SHARE_METRICS, type TeamShareMetric, type TeamShareSourceRow } from "@/lib/data/receipt-share";
import { PLAYER_ATTACK_COMPARISON_STATS, PLAYER_ATTACK_POSITIONS, PLAYER_ATTACK_STAT_COMPARISON_STATS, PLAYER_EFFICIENCY_BASE_METRICS, PLAYER_EFFICIENCY_OUTPUT_METRICS, type HalvesPairingSort, type PlayerAttackComparisonStat, type PlayerEfficiencyBaseMetric, type PlayerEfficiencyOutputMetric, type PlayerGameWindow, type PlayerPlotMode } from "@/lib/data/player-attack";
import { type PostMatchTeamMetricWithRdr } from "@/lib/data/post-match-team-metrics";
import { MatchupHeatmap } from "@/components/charts/matchup-heatmap";
import { RoundByRound } from "@/components/charts/round-by-round";
import { HalvesPairingBars } from "@/components/charts/halves-pairing-bars";
import { BillingPageLink } from "@/components/billing/billing-page-link";
import { CompetitionToggle } from "@/components/ui/competition-toggle";
import { PillRadio } from "@/components/ui/pill-radio";
import { Select } from "@/components/ui/select";
import { buildPlotsModel, PLOT_STATE_DEFAULTS, INTERNATIONAL_COMPETITIONS, competitionQuery, comparisonQuadrants, withGameWindow, LOWER_IS_BETTER_STATS, LOCKED_TEAM_STATS, DEFENSIVE_RATING_STATS, TEAM_FOR_AGAINST_STATS, CURRENT_GAME_WINDOW_YEAR, teamStatSelectOptions, teamStatHigherIsBetter, DEFENCE_QUADRANTS, XPOINTS_QUADRANTS, XPOINTS_CONCEDED_QUADRANTS, PLAYER_EFFICIENCY_QUADRANTS, DEFENSIVE_EFFICIENCY_QUADRANTS, PLAYER_TACKLE_QUADRANTS, PLOT_VIEW_SUMMARIES, HALVES_PAIRING_SORT_OPTIONS, PLOT_DISCOVERY_OPTIONS, POPULAR_PLOT_DISCOVERY_IDS, PRO_MODEL_PLOTS, plotSuggestionScore, buildPlotRequestSuggestions, type PlotCompetition, type PlayerPositionFilter, type PlayerStatsAggregation, type TeamSection, type AttackPlot, type DefencePlot, type EfficiencyView, type TeamOtherPlot, type PlayerAttackPlot, type PlayerSection, type OptionalPlayerComparisonStat, type OptionalPlayerEfficiencyOutputMetric, type OptionalTeamAttackComparisonStat, type OptionalTeamDefenceComparisonStat, type FormWindow, type PlotViewId, type HalvesPairingSortLabel, type PlotDiscoveryOption, type ProModelPlotId } from "@/lib/plots/plots-model";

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
            className={`rounded px-2 py-1 text-[9px] font-black uppercase tracking-wide transition-colors disabled:cursor-not-allowed ${value === option.value ? "bg-nrl-accent text-[#07111f]" : "text-nrl-muted hover:text-nrl-text"}`}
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

interface PlotsDashboardProps {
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

export function PlotsDashboard({ initialPlayerData, availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, initialYear, teamLogos, playerFaceImages, canAccessModelPlots, canAccessCup }: PlotsDashboardProps) {
  const [competition, setCompetition] = useState<PlotCompetition>(PLOT_STATE_DEFAULTS.competition);
  const [entity, setEntity] = useState(PLOT_STATE_DEFAULTS.entity);
  const [teamSection, setTeamSection] = useState<TeamSection>(PLOT_STATE_DEFAULTS.teamSection);
  const [playerSection, setPlayerSection] = useState<PlayerSection>(PLOT_STATE_DEFAULTS.playerSection);
  const [playerAttackPlot, setPlayerAttackPlot] = useState<PlayerAttackPlot>(PLOT_STATE_DEFAULTS.playerAttackPlot);
  const [playerEfficiencyBaseMetric, setPlayerEfficiencyBaseMetric] = useState<PlayerEfficiencyBaseMetric>(PLOT_STATE_DEFAULTS.playerEfficiencyBaseMetric);
  const [playerEfficiencyOutputMetric, setPlayerEfficiencyOutputMetric] = useState<PlayerEfficiencyOutputMetric>(PLOT_STATE_DEFAULTS.playerEfficiencyOutputMetric);
  const [playerEfficiencyStat2, setPlayerEfficiencyStat2] = useState<OptionalPlayerEfficiencyOutputMetric>(PLOT_STATE_DEFAULTS.playerEfficiencyStat2);
  const [playerEfficiencyView, setPlayerEfficiencyView] = useState<EfficiencyView>(PLOT_STATE_DEFAULTS.playerEfficiencyView);
  const [playerComparisonXStat, setPlayerComparisonXStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.playerComparisonXStat);
  const [playerComparisonYStat, setPlayerComparisonYStat] = useState<OptionalPlayerComparisonStat>(PLOT_STATE_DEFAULTS.playerComparisonYStat);
  const [playerFormStat, setPlayerFormStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.playerFormStat);
  const [playerFormPerStat, setPlayerFormPerStat] = useState<OptionalPlayerComparisonStat>(PLOT_STATE_DEFAULTS.playerFormPerStat);
  const [playerStatsAggregation, setPlayerStatsAggregation] = useState<PlayerStatsAggregation>(PLOT_STATE_DEFAULTS.playerStatsAggregation);
  const [playerTeamProportionXStat, setPlayerTeamProportionXStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.playerTeamProportionXStat);
  const [playerTeamProportionYStat, setPlayerTeamProportionYStat] = useState<OptionalPlayerComparisonStat>(PLOT_STATE_DEFAULTS.playerTeamProportionYStat);
  const [playerVsTeamStat, setPlayerVsTeamStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.playerVsTeamStat);
  const [playerVsTeamTeamStat, setPlayerVsTeamTeamStat] = useState<TeamAttackComparisonStat>(PLOT_STATE_DEFAULTS.playerVsTeamTeamStat);
  const [playerVsTeamPlayer, setPlayerVsTeamPlayer] = useState(PLOT_STATE_DEFAULTS.playerVsTeamPlayer);
  const [playerVarianceStat, setPlayerVarianceStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.playerVarianceStat);
  const [halvesPairingStat, setHalvesPairingStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.halvesPairingStat);
  const [halvesPairingSort, setHalvesPairingSort] = useState<HalvesPairingSort>(PLOT_STATE_DEFAULTS.halvesPairingSort);
  const [playerPosition, setPlayerPosition] = useState<PlayerPositionFilter>(PLOT_STATE_DEFAULTS.playerPosition);
  const [playerPlotMode, setPlayerPlotMode] = useState<PlayerPlotMode>(PLOT_STATE_DEFAULTS.playerPlotMode);
  const [playerMinimumMinutes, setPlayerMinimumMinutes] = useState(PLOT_STATE_DEFAULTS.playerMinimumMinutes);
  const [minimumGames, setMinimumGames] = useState(PLOT_STATE_DEFAULTS.minimumGames);
  const [playerCupLeague, setPlayerCupLeague] = useState(PLOT_STATE_DEFAULTS.playerCupLeague);
  const [internationalCompetition, setInternationalCompetition] = useState(PLOT_STATE_DEFAULTS.internationalCompetition);
  const [gameWindow, setGameWindow] = useState<PlayerGameWindow>(PLOT_STATE_DEFAULTS.gameWindow);
  const [playerInfoOpen, setPlayerInfoOpen] = useState(false);
  const [teamInfoOpen, setTeamInfoOpen] = useState(false);
  const [playerFiltersOpen, setPlayerFiltersOpen] = useState(false);
  const [teamFiltersOpen, setTeamFiltersOpen] = useState(false);
  const [plotFinderOpen, setPlotFinderOpen] = useState(false);
  const [plotFinderQuery, setPlotFinderQuery] = useState("");
  const plotFinderRef = useRef<HTMLDivElement>(null);
  const plotFinderInputRef = useRef<HTMLInputElement>(null);
  const [attackPlot, setAttackPlot] = useState<AttackPlot>(PLOT_STATE_DEFAULTS.attackPlot);
  const [teamFormStat, setTeamFormStat] = useState<PlayerAttackComparisonStat>(PLOT_STATE_DEFAULTS.teamFormStat);
  const [teamFormPerStat, setTeamFormPerStat] = useState<OptionalPlayerComparisonStat>(PLOT_STATE_DEFAULTS.teamFormPerStat);
  const [formWindow, setFormWindow] = useState<FormWindow>(PLOT_STATE_DEFAULTS.formWindow);
  const [minPriorGames, setMinPriorGames] = useState(PLOT_STATE_DEFAULTS.minPriorGames);
  const [teamAttackXStat, setTeamAttackXStat] = useState<TeamAttackComparisonStat>(PLOT_STATE_DEFAULTS.teamAttackXStat);
  const [teamAttackYStat, setTeamAttackYStat] = useState<OptionalTeamAttackComparisonStat>(PLOT_STATE_DEFAULTS.teamAttackYStat);
  const [teamVarianceStat, setTeamVarianceStat] = useState<TeamAttackComparisonStat>(PLOT_STATE_DEFAULTS.teamVarianceStat);
  const [teamEfficiencyBaseMetric, setTeamEfficiencyBaseMetric] = useState<TeamAttackEfficiencyBaseStat>(PLOT_STATE_DEFAULTS.teamEfficiencyBaseMetric);
  const [teamEfficiencyOutputMetric, setTeamEfficiencyOutputMetric] = useState<TeamAttackEfficiencyOutputStat>(PLOT_STATE_DEFAULTS.teamEfficiencyOutputMetric);
  const [teamEfficiencyView, setTeamEfficiencyView] = useState<EfficiencyView>(PLOT_STATE_DEFAULTS.teamEfficiencyView);
  const [teamDefenceXStat, setTeamDefenceXStat] = useState<TeamDefenceConcededStat>(PLOT_STATE_DEFAULTS.teamDefenceXStat);
  const [teamDefenceYStat, setTeamDefenceYStat] = useState<OptionalTeamDefenceComparisonStat>(PLOT_STATE_DEFAULTS.teamDefenceYStat);
  const [teamDefenceEfficiencyBaseMetric, setTeamDefenceEfficiencyBaseMetric] = useState<TeamAttackEfficiencyBaseStat>(PLOT_STATE_DEFAULTS.teamDefenceEfficiencyBaseMetric);
  const [teamDefenceEfficiencyOutputMetric, setTeamDefenceEfficiencyOutputMetric] = useState<TeamAttackEfficiencyOutputStat>(PLOT_STATE_DEFAULTS.teamDefenceEfficiencyOutputMetric);
  const [teamDefenceEfficiencyView, setTeamDefenceEfficiencyView] = useState<EfficiencyView>(PLOT_STATE_DEFAULTS.teamDefenceEfficiencyView);
  const [defencePlot, setDefencePlot] = useState<DefencePlot>(PLOT_STATE_DEFAULTS.defencePlot);
  const [teamOtherPlot, setTeamOtherPlot] = useState<TeamOtherPlot>(PLOT_STATE_DEFAULTS.teamOtherPlot);
  const [teamForStat, setTeamForStat] = useState<TeamAttackComparisonStat>(PLOT_STATE_DEFAULTS.teamForStat);
  const [teamAgainstStat, setTeamAgainstStat] = useState<TeamAttackComparisonStat>(PLOT_STATE_DEFAULTS.teamAgainstStat);
  const [teamShareMetric, setTeamShareMetric] = useState<TeamShareMetric>(PLOT_STATE_DEFAULTS.teamShareMetric);
  const [mode, setMode] = useState<DefencePlotMode>(PLOT_STATE_DEFAULTS.mode);
  const [selectedTeam, setSelectedTeam] = useState(PLOT_STATE_DEFAULTS.selectedTeam);
  const [year, setYear] = useState(initialYear);
  const [round, setRound] = useState(PLOT_STATE_DEFAULTS.round);
  const [proPlot, setProPlot] = useState<ProModelPlotId>(PLOT_STATE_DEFAULTS.proPlot);
  const [proMode, setProMode] = useState<DefencePlotMode>(PLOT_STATE_DEFAULTS.proMode);
  const [proYear, setProYear] = useState(initialYear);
  const [proRound, setProRound] = useState(PLOT_STATE_DEFAULTS.proRound);
  const [proGameWindow, setProGameWindow] = useState<PlayerGameWindow>(PLOT_STATE_DEFAULTS.proGameWindow);
  const [proInfoOpen, setProInfoOpen] = useState(false);
  const [proFiltersOpen, setProFiltersOpen] = useState(false);
  const [proLoading, setProLoading] = useState(false);
  const [rowsByYear, setRowsByYear] = useState<Record<string, TeamStat[]>>({});
  const [postMatchMetricsByYear, setPostMatchMetricsByYear] = useState<Record<string, PostMatchTeamMetricWithRdr[]>>({});
  const [playerRowsByYear, setPlayerRowsByYear] = useState<Record<string, PlayerStat[]>>({ [`nrl:${initialYear}`]: initialPlayerData });
  const [teamShareRowsByYear, setTeamShareRowsByYear] = useState<Record<string, TeamShareSourceRow[]>>({
    [`nrl:${initialYear}`]: selectTeamShareSourceRows(initialPlayerData),
  });
  const [loading, setLoading] = useState(false);
  const plotsModel = useMemo(() => buildPlotsModel({ competition, entity, teamSection, playerSection, playerAttackPlot, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, playerEfficiencyStat2, playerEfficiencyView, playerComparisonXStat, playerComparisonYStat, playerFormStat, playerFormPerStat, playerStatsAggregation, playerTeamProportionXStat, playerTeamProportionYStat, playerVsTeamStat, playerVsTeamTeamStat, playerVsTeamPlayer, playerVarianceStat, halvesPairingStat, halvesPairingSort, playerPosition, playerPlotMode, playerMinimumMinutes, minimumGames, playerCupLeague, internationalCompetition, gameWindow, attackPlot, teamFormStat, teamFormPerStat, formWindow, minPriorGames, teamAttackXStat, teamAttackYStat, teamVarianceStat, teamEfficiencyBaseMetric, teamEfficiencyOutputMetric, teamEfficiencyView, teamDefenceXStat, teamDefenceYStat, teamDefenceEfficiencyBaseMetric, teamDefenceEfficiencyOutputMetric, teamDefenceEfficiencyView, defencePlot, teamOtherPlot, teamForStat, teamAgainstStat, teamShareMetric, mode, selectedTeam, year, round, proPlot, proMode, proYear, proRound, proGameWindow, rowsByYear, postMatchMetricsByYear, playerRowsByYear, teamShareRowsByYear, availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, playerFaceImages, canAccessModelPlots }), [competition, entity, teamSection, playerSection, playerAttackPlot, playerEfficiencyBaseMetric, playerEfficiencyOutputMetric, playerEfficiencyStat2, playerEfficiencyView, playerComparisonXStat, playerComparisonYStat, playerFormStat, playerFormPerStat, playerStatsAggregation, playerTeamProportionXStat, playerTeamProportionYStat, playerVsTeamStat, playerVsTeamTeamStat, playerVsTeamPlayer, playerVarianceStat, halvesPairingStat, halvesPairingSort, playerPosition, playerPlotMode, playerMinimumMinutes, minimumGames, playerCupLeague, internationalCompetition, gameWindow, attackPlot, teamFormStat, teamFormPerStat, formWindow, minPriorGames, teamAttackXStat, teamAttackYStat, teamVarianceStat, teamEfficiencyBaseMetric, teamEfficiencyOutputMetric, teamEfficiencyView, teamDefenceXStat, teamDefenceYStat, teamDefenceEfficiencyBaseMetric, teamDefenceEfficiencyOutputMetric, teamDefenceEfficiencyView, defencePlot, teamOtherPlot, teamForStat, teamAgainstStat, teamShareMetric, mode, selectedTeam, year, round, proPlot, proMode, proYear, proRound, proGameWindow, rowsByYear, postMatchMetricsByYear, playerRowsByYear, teamShareRowsByYear, availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, playerFaceImages, canAccessModelPlots]);
  const { activeAvailableYears, activeCompetitionQuery, dataKey, roundOptions, proRoundOptions, selectedPlayerSeasonRows, selectedTeamSeasonRows, activePlayerFaceImages, playerPositionDisplay, playerPositionDisplayLower, playerVsTeamPlayerOptions, effectivePlayerVsTeamPlayer, teamFilterOptions, isAttack, isDefense, isOther, isTeamForm, isTeamAttackEfficiency, isTeamVariance, teamEfficiencyShowsVolume, isAttackHeatmap, isTeamAttackEfficiencyHeatmap, isTeamEfficiencyHeatmap, isTeamPositionHeatmap, isTeamDefenceStatsConceded, isTeamDefenceEfficiency, teamDefenceEfficiencyShowsVolume, isRuckDominancePlot, isForVsAgainstPlot, isTeamSharePlot, isRoundByRound, activePlotView, isTeamStatsComparison, isTeamEfficiency, isDefenseXPoints, isXPoints, isModelPlot, teamAttackXMeta, effectiveTeamAttackYStat, teamAttackYMeta, teamAttackXHigherIsBetter, teamAttackYHigherIsBetter, teamForMeta, teamAgainstMeta, teamForHigherIsBetter, teamAgainstHigherIsBetter, teamForAgainstQuadrants, teamAttackQuadrants, activeTeamXStat, activeTeamYStat, isTeamSingleStat, effectiveTeamYStat, teamXValueSuffix, teamYValueSuffix, activeTeamXMeta, activeTeamYMeta, activeTeamXHigherIsBetter, activeTeamYHigherIsBetter, selectedModelStatLocked, modelPlotLocked, selectedModelStatName, activeTeamXDisplayName, activeTeamYDisplayName, activeTeamEfficiencyBaseMetric, activeTeamEfficiencyOutputMetric, activeTeamEfficiencyShowsVolume, teamDefenceQuadrants, teamEfficiencyYDecimals, playerUsesPer80, isPlayerEfficiency, isPlayerVariance, isPlayerForm, playerEfficiencyShowsVolume, playerEfficiencyHasStat2, playerEfficiencyUsesPer80, isPlayerTeamProportion, isPlayerVsTeam, isPlayerVsTeamSelected, isPlayerGameMode, playerMinimumGames, isPlayerStatsTotals, activePlayerComparisonXStat, activePlayerComparisonYStat, isPlayerSingleStat, effectivePlayerComparisonYStat, playerEfficiencyHigherIsBetter, playerEfficiencyStat2HigherIsBetter, playerComparisonXHigherIsBetter, playerComparisonYHigherIsBetter, playerComparisonXIsPtbSpeed, playerComparisonYIsPtbSpeed, playerComparisonXIsTackleEfficiency, playerComparisonYIsTackleEfficiency, playerComparisonXIsPassRunRatio, playerComparisonYIsPassRunRatio, playerComparisonQuadrants, playerEfficiencyUnit, playerEfficiencyMinYPadding, playerEfficiencyYDecimals, playerEfficiencyStat2Decimals, teamShareSeries, activeProPlot, proPlotPoints, proIsXPoints, proIsConceded, proIsContactDefense, proIsSingleAxis, proMetricName, proXAxisLabel, proYAxisLabel, playerFormPoints, playerVariancePoints, playerVsTeamPoints, halvesPairings, playerAttackPoints, playerAttackComparisonPoints, playerDefencePoints, playerPointImages, playerVsTeamPointImages, playerVariancePointImages, playerFormPointImages, plottedTeamPoints, teamScatterAriaLabel, teamXAxisLabel, teamYAxisLabel, teamXMetricLabel, teamYMetricLabel, teamGameRSquared, playerPlotDisplayTitle, teamPlotDisplayTitle, proPlotDisplayTitle } = plotsModel;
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
      if (!response.ok) return;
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
      if (!response.ok) return;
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
    const nextYears = nextCompetition === "cup" ? cupAvailableYears : nextCompetition === "international" ? internationalAvailableYears : nextCompetition === "origin" ? originAvailableYears : availableYears;
    const usesShortSeriesDefaults = nextCompetition === "international" || nextCompetition === "origin";
    const nextYear = nextCompetition === "international" && nextYears.includes("2025")
      ? "2025"
      : nextCompetition === "origin"
        ? nextYears[0] ?? year
      : nextYears.includes(year) ? year : nextYears[0] ?? year;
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


  return (
    <div className="space-y-4">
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
        <div className="min-w-0 sm:col-start-1 sm:row-start-2">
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
            ]}
            onChange={changePlotView}
          />
        </div>
        <div ref={plotFinderRef} className="relative min-w-0 sm:col-start-2 sm:row-start-2">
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
