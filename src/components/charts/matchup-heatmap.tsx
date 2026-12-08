"use client";

import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { PlayerStat } from "@/lib/data/types";
import { PLAYER_ATTACK_POSITIONS } from "@/lib/data/player-attack";
import { GROUPED_MATCHUP_POSITIONS, MATCHUP_METRICS, type MatchupPosition, type MatchupDirection, type MatchupMetric, type MatchupValueMode } from "@/lib/data/matchup-heatmap";
import { TEAM_ATTACK_EFFICIENCY_BASE_STATS, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS, type TeamAttackEfficiencyBaseStat } from "@/lib/data/attack-ratings";
import { Select } from "@/components/ui/select";
import { singleAxisHeatColor } from "@/lib/data/heat-colors";
import { buildHeatmapTable, heatmapCellRatio, heatmapLogoFor as logoFor, heatmapRoundNumber, isRabbitohs } from "@/lib/charts/heatmap-layout";

const playerRowsCache = new Map<string, PlayerStat[]>();


function maxRoundFromRows(rows: PlayerStat[] | undefined): number {
  return Math.max(0, ...(rows ?? []).map((row) => heatmapRoundNumber(row.Round_Label) ?? heatmapRoundNumber(row.Round) ?? 0));
}

function maxRoundFromOptions(options: { value: string; label: string }[]): number {
  return Math.max(0, ...options.map((option) => heatmapRoundNumber(option.label) ?? heatmapRoundNumber(option.value) ?? 0));
}

export function MatchupHeatmap({ year, competition, round, roundOptions, gameWindow, teamLogos, initialRows, direction = "defense", efficiency = false, onRoundChange, onDirectionChange, controlsContainer, extraControlsContainer }: {
  teamLogos: Record<string, string>; year: string; competition: "nrl" | "cup" | "international" | "origin"; round: string; roundOptions: { value: string; label: string }[]; gameWindow: number | null; initialRows?: PlayerStat[]; direction?: MatchupDirection; efficiency?: boolean; onRoundChange: (round: string) => void; onDirectionChange: (direction: MatchupDirection) => void;
  /** When given, the controls render into the page's filter bar (main row and More options) instead of above the table. */
  controlsContainer?: HTMLElement | null;
  extraControlsContainer?: HTMLElement | null;
}) {
  const [metric, setMetric] = useState<MatchupMetric>("Run metres");
  const [efficiencyBaseMetric, setEfficiencyBaseMetric] = useState<TeamAttackEfficiencyBaseStat>("Runs");
  const [valueMode, setValueMode] = useState<MatchupValueMode>("Average");
  const [sortPosition, setSortPosition] = useState<MatchupPosition | "Team">("Team");
  const [groupOutsideBacks, setGroupOutsideBacks] = useState(false);
  const positions: readonly MatchupPosition[] = groupOutsideBacks ? GROUPED_MATCHUP_POSITIONS : PLAYER_ATTACK_POSITIONS;
  const [sortAscending, setSortAscending] = useState(false);
  const [source, setSource] = useState<{ key: string; rows: PlayerStat[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadedLogos, setLoadedLogos] = useState<Record<string, string> | null>(null);
  const logos = useMemo(() => ({ ...teamLogos, ...loadedLogos }), [teamLogos, loadedLogos]);
  const key = `${competition}:${year}:${attempt}`;
  const dataKey = `${competition}:${year}`;
  const cachedRows = playerRowsCache.get(dataKey);
  const immediateRows = initialRows ?? cachedRows;
  const sourceRows = source?.key === key ? source.rows : null;
  const activeRows = sourceRows ?? immediateRows;
  const shouldFetchRows = !sourceRows && (!immediateRows || maxRoundFromRows(immediateRows) < maxRoundFromOptions(roundOptions));
  const metricOptions = useMemo(() => (
    efficiency
      ? TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS.filter((option) => option in MATCHUP_METRICS) as MatchupMetric[]
      : Object.keys(MATCHUP_METRICS) as MatchupMetric[]
  ), [efficiency]);
  const effectiveMetric = efficiency && !metricOptions.includes(metric) ? "Run metres" : metric;
  useEffect(() => {
    if (!shouldFetchRows) return;
    const controller = new AbortController();
    const fresh = immediateRows ? "&fresh=1" : "";
    fetch(`/api/player-stats?years=${encodeURIComponent(year)}${competition === "nrl" ? "" : `&competition=${competition}`}${fresh}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load matchup data.");
        const rows = await response.json() as PlayerStat[];
        if (!controller.signal.aborted) { playerRowsCache.set(dataKey, rows); setSource({ key, rows }); setError(null); }
      })
      .catch(() => { if (!controller.signal.aborted) setError(key); });
    return () => controller.abort();
  }, [competition, year, key, dataKey, immediateRows, shouldFetchRows]);
  const table = useMemo(() => buildHeatmapTable(activeRows ?? [], {
    metric: effectiveMetric, round, gameWindow, valueMode, direction, groupOutsideBacks,
    efficiencyBaseMetric: efficiency ? efficiencyBaseMetric : null, sortPosition, sortAscending,
  }), [activeRows, effectiveMetric, round, gameWindow, valueMode, direction, groupOutsideBacks, efficiency, efficiencyBaseMetric, sortPosition, sortAscending]);
  const { teams, sortedTeams, columnRanges, summaryCells, summaryScopeLabel, decimals, valueSuffix, higherIsGood } = table;
  const hasRowsSource = Boolean(activeRows);
  const missingLogos = teams.some((team) => !logoFor(team.team, logos));
  useEffect(() => {
    if (!missingLogos || loadedLogos !== null) return;
    const controller = new AbortController();
    fetch("/api/team-logos", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load team logos");
        const result = await response.json() as Record<string, string>;
        if (!controller.signal.aborted) setLoadedLogos(result);
      })
      .catch(() => { if (!controller.signal.aborted) setLoadedLogos({}); });
    return () => controller.abort();
  }, [missingLogos, loadedLogos]);

  const controls = <>
      <div><Select label="For / Against" compact value={direction === "defense" ? "Against" : "For"} options={["For", "Against"]} onChange={(value) => onDirectionChange(value === "Against" ? "defense" : "attack")} /></div>
      <div><Select label="Stat" compact value={effectiveMetric} options={metricOptions} onChange={(value) => setMetric(value as MatchupMetric)} /></div>
      {efficiency ? <div><Select label="Per" compact value={efficiencyBaseMetric} options={[...TEAM_ATTACK_EFFICIENCY_BASE_STATS]} onChange={(value) => setEfficiencyBaseMetric(value as TeamAttackEfficiencyBaseStat)} /></div> : null}
      {!efficiency ? <div><Select label="Display" compact value={valueMode} options={["Average", "Total", "Percentage"]} onChange={(value) => setValueMode(value as MatchupValueMode)} /></div> : null}
  </>;
  const extraControls = <>
      <div><Select label="Round" compact value={round} options={roundOptions} onChange={onRoundChange} /></div>
      <button type="button" aria-pressed={groupOutsideBacks} style={{ fontSize: 9 }} className={`h-[26px] w-full min-w-0 self-end truncate whitespace-nowrap rounded-md border px-2 font-semibold focus-visible:outline-2 focus-visible:outline-nrl-accent ${groupOutsideBacks ? "border-nrl-accent bg-nrl-accent/15 text-nrl-accent" : "border-nrl-border bg-nrl-panel-2 text-nrl-text"}`} onClick={() => {
        setGroupOutsideBacks(!groupOutsideBacks);
        if (!groupOutsideBacks && ["Fullbacks", "Wingers", "Centres"].includes(sortPosition)) setSortPosition("Outside Backs");
        else if (groupOutsideBacks && sortPosition === "Outside Backs") setSortPosition("Fullbacks");
      }}>Group outside backs</button>
  </>;

  return <div className="space-y-3">
    {controlsContainer && extraControlsContainer
      ? <>{createPortal(controls, controlsContainer)}{createPortal(extraControls, extraControlsContainer)}</>
      : <div className="stats-filter-bar"><div className="stats-filter-primary">{controls}{extraControls}</div></div>}
    {error === key ? <div role="alert">Unable to load matchup data. <button className="text-nrl-accent underline" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
      : !hasRowsSource ? <div role="status" className="p-8 text-center text-nrl-muted">Loading matchup data…</div>
      : !teams.length ? <div className="p-8 text-center text-nrl-muted">No matchup data for this selection.</div>
      : <>
        <div className="overflow-x-auto">
          <table className="matchup-heatmap-table w-full min-w-[560px] border-separate border-spacing-1">
            <caption className="sr-only">Team {effectiveMetric.toLowerCase()} {efficiency ? `per ${efficiencyBaseMetric.toLowerCase()}` : valueMode.toLowerCase()} by position</caption>
            <thead><tr><th scope="col" className="sticky left-0 z-20 w-14 min-w-14 bg-nrl-panel px-2 shadow-[8px_0_0_var(--color-nrl-panel)]"><button type="button" onClick={() => setSortPosition("Team")} title="Restore team order" className="rounded py-2 focus-visible:outline-2 focus-visible:outline-nrl-accent">Team</button></th>{positions.map((position) => <th scope="col" key={position} aria-sort={sortPosition === position ? sortAscending ? "ascending" : "descending" : "none"} className="px-1.5 py-2">
              <button type="button" className={`w-full whitespace-nowrap rounded py-1 focus-visible:outline-2 focus-visible:outline-nrl-accent ${sortPosition === position ? "text-nrl-accent" : "hover:text-nrl-accent"}`} onClick={() => {
                setSortAscending(sortPosition === position ? !sortAscending : false);
                setSortPosition(position);
              }} title={`Sort ${position} ${sortPosition === position && !sortAscending ? "lowest" : "highest"} first`}>
                {position}
              </button>
            </th>)}</tr></thead>
            <tbody>{sortedTeams.map((team) => <tr key={team.team}>
              <th scope="row" className="sticky left-0 z-10 w-14 min-w-14 bg-nrl-panel px-2 shadow-[8px_0_0_var(--color-nrl-panel)]" title={`${team.team} · ${team.games} games`}>
                {logoFor(team.team, logos) ? <Image src={logoFor(team.team, logos)!} alt={team.team} width={28} height={28} unoptimized data-team-logo={isRabbitohs(team.team) ? "rabbitohs" : undefined} className={`mx-auto h-5 w-5 object-contain ${isRabbitohs(team.team) ? "team-logo-rabbitohs" : ""}`} /> : <span aria-label={team.team} className="text-nrl-muted">{team.team.slice(0, 3).toUpperCase()}</span>}
              </th>
              {team.cells.map((cell, index) => {
                const ratio = heatmapCellRatio(cell.value, columnRanges[index], higherIsGood);
                return <td key={cell.position} className={`rounded px-1 py-1 text-center font-semibold tabular-nums ${cell.value === null ? "text-nrl-muted" : "text-nrl-bg"}`} style={ratio === null ? undefined : { backgroundColor: `color-mix(in srgb, ${singleAxisHeatColor(ratio)} 70%, var(--color-nrl-panel))`, fontSize: 10 }} title={`${team.team} vs ${cell.position}: ${cell.value?.toFixed(decimals) ?? "No data"}${valueSuffix}${effectiveMetric === "Tackle efficiency" ? " tackle efficiency" : efficiency ? ` ${effectiveMetric.toLowerCase()} per ${efficiencyBaseMetric.toLowerCase()}` : valueMode === "Percentage" ? " share" : valueMode === "Total" ? ` total ${effectiveMetric.toLowerCase()}` : ` ${effectiveMetric.toLowerCase()} per game`} (${cell.games} games)`}>{cell.value?.toFixed(decimals) ?? "—"}{cell.value == null ? "" : valueSuffix}</td>;
              })}
            </tr>)}</tbody>
            <tfoot>{[
              { label: "AVG", key: "avg" as const, title: `Average across ${summaryScopeLabel}` },
              { label: "MIN", key: "min" as const, title: `Minimum across ${summaryScopeLabel}` },
              { label: "MAX", key: "max" as const, title: `Maximum across ${summaryScopeLabel}` },
            ].map((row) => (
              <tr key={row.key}>
                <th scope="row" className="sticky left-0 z-10 bg-nrl-panel px-2 py-2 text-center font-black text-nrl-accent shadow-[8px_0_0_var(--color-nrl-panel)]" title={row.title}>{row.label}</th>
                {summaryCells.map((cell) => {
                  const value = cell[row.key];
                  return <td key={`${row.key}-${cell.position}`} className="rounded bg-nrl-panel-2 px-1 py-1 text-center font-semibold tabular-nums text-nrl-accent" style={{ fontSize: 10 }} title={`${cell.position} ${row.title.toLowerCase()}`}>{value == null ? "—" : `${value.toFixed(decimals)}${valueSuffix}`}</td>;
                })}
              </tr>
            ))}</tfoot>
          </table>
        </div>
      </>}
  </div>;
}
