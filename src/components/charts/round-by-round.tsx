"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/ui/select";
import { buildRoundByRound, ROUND_BY_ROUND_FRAME, roundByRoundSlots, roundByRoundWidth, roundsInRows, ROUND_BY_ROUND_STATS, type RoundRow, type RoundStat } from "@/lib/data/round-by-round";
import { BAR_OPACITY, buildBarChartLayout } from "@/lib/charts/bar-chart-layout";
import type { PlayerStat } from "@/lib/data/types";

const rowsCache = new Map<string, RoundRow[]>();

export function RoundByRound({ entity, competition, year, years, initialRows, onYearChange }: {
  entity: "Players" | "Teams"; competition: "nrl" | "cup" | "international" | "origin"; year: string; years: string[]; initialRows?: RoundRow[]; onYearChange: (year: string) => void;
}) {
  const [stat, setStat] = useState<RoundStat>("Run metres");
  const [selected, setSelected] = useState("");
  const [direction, setDirection] = useState("For");
  const [attempt, setAttempt] = useState(0);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const [source, setSource] = useState<{ key: string; rows: RoundRow[] } | null>(null);
  const chartScrollRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const key = `${entity}:${competition}:${year}:${attempt}`;
  const dataKey = `${entity}:${competition}:${year}`;
  const cachedRows = rowsCache.get(dataKey);
  const immediateRows = initialRows?.length ? initialRows : cachedRows;
  useEffect(() => {
    if (immediateRows) return;
    const controller = new AbortController();
    const endpoint = entity === "Players" ? "player-stats" : "team-stats";
    fetch(`/api/${endpoint}?years=${encodeURIComponent(year)}&competition=${competition}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load rounds");
        const rows = await response.json() as RoundRow[];
        if (!controller.signal.aborted) { rowsCache.set(dataKey, rows); setSource({ key, rows }); setError(null); }
      }).catch(() => { if (!controller.signal.aborted) setError(key); });
    return () => controller.abort();
  }, [entity, competition, year, key, dataKey, immediateRows]);
  const rows = useMemo(() => immediateRows ?? (source?.key === key ? source.rows : []), [immediateRows, source, key]);
  const hasRowsSource = Boolean(immediateRows) || source?.key === key;
  const options = useMemo(() => [...new Set(rows.map((row) => entity === "Players" ? (row as PlayerStat).Name : row.Team))].filter(Boolean).sort(), [rows, entity]);
  const effectiveSelected = options.includes(selected) ? selected : options[0] ?? "";
  const selectedInputValue = selected || effectiveSelected;
  const effectiveDirection = entity === "Teams" ? direction : "For";
  const points = useMemo(() => buildRoundByRound(rows, entity, effectiveSelected, stat, effectiveDirection === "Against"), [rows, entity, effectiveSelected, stat, effectiveDirection]);
  const selectedPoint = points.find((point) => point.round === selectedRound);
  const rounds = useMemo(() => roundsInRows(rows), [rows]);
  const width = roundByRoundWidth(rounds.length), height = ROUND_BY_ROUND_FRAME.height;
  const layout = useMemo(() => buildBarChartLayout(
    roundByRoundSlots(points, rounds),
    { ...ROUND_BY_ROUND_FRAME, width },
  ), [points, rounds, width]);
  useEffect(() => {
    const container = chartScrollRef.current;
    if (container) container.scrollLeft = container.scrollWidth;
  }, [effectiveSelected, stat, direction, points.length, year]);

  return <section className="space-y-4 rounded-2xl border border-nrl-border bg-nrl-panel p-4">
    <div className="flex flex-nowrap items-end gap-3 overflow-x-auto [scrollbar-width:thin]">
      {entity === "Players" ? (
        <label className="flex w-40 shrink-0 flex-col gap-0.5">
          <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Player</span>
          <input list="round-by-round-players" value={selectedInputValue} placeholder="Search player" onChange={(event) => setSelected(event.target.value)} className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent" />
          <datalist id="round-by-round-players">{options.map((option) => <option key={option} value={option} />)}</datalist>
        </label>
      ) : <div className="w-40 shrink-0"><Select label="Team" compact value={effectiveSelected} options={options} onChange={setSelected} /></div>}
      {entity === "Teams" ? <div className="w-28"><Select label="For / Against" compact value={direction} options={["For", "Against"]} onChange={setDirection} /></div> : null}
      <div className="w-32"><Select label="Stat" compact value={stat} options={Object.keys(ROUND_BY_ROUND_STATS)} onChange={(value) => setStat(value as RoundStat)} /></div>
      <div className="w-20"><Select label="Season" compact value={year} options={years} onChange={onYearChange} /></div>
    </div>
    <h2 className="text-sm font-bold">Round by Round · {effectiveSelected} · {stat} {effectiveDirection.toLowerCase()} {year}</h2>
    {selectedPoint ? (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-nrl-border bg-nrl-panel-2 px-3 py-2 text-[11px] text-nrl-muted">
        <span className="font-black text-nrl-text">{selectedPoint.label}</span>
        <span>vs {selectedPoint.opponent ?? "Unknown"}</span>
        <span className="font-black text-nrl-accent">{selectedPoint.value == null ? "No data" : selectedPoint.value.toFixed(1)}</span>
      </div>
    ) : null}
    {error === key ? <div role="alert">Unable to load rounds. <button className="text-nrl-accent underline" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
      : !hasRowsSource ? <p role="status" className="py-12 text-center text-nrl-muted">Loading rounds…</p>
      : !points.length ? <p className="py-12 text-center text-nrl-muted">No games available for this selection.</p>
      : <div ref={chartScrollRef} className="overflow-x-auto"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${effectiveSelected}: ${stat} ${effectiveDirection.toLowerCase()} by round`} className="h-auto w-full" style={{ minWidth: width }}>
        {layout.ticks.map((tick) => <g key={tick.y}><line x1={layout.plotLeft} x2={layout.plotRight} y1={tick.y} y2={tick.y} stroke="var(--color-nrl-border)" /><text x={layout.plotLeft - 8} y={tick.y + 4} textAnchor="end" fill="var(--color-nrl-muted)" fontSize={10}>{tick.label}</text></g>)}
        {layout.bars.map((bar) => {
          const round = Number(bar.key);
          return <g key={round} tabIndex={0} role="button" onClick={() => setSelectedRound(round)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedRound(round); } }} aria-pressed={selectedRound === round} aria-label={bar.title}>
            <title>{bar.title}</title>
            {bar.value != null ? <rect x={bar.x} y={bar.y} width={bar.barWidth} height={bar.barHeight} rx={3} fill="var(--color-nrl-accent)" opacity={selectedRound === round ? 1 : BAR_OPACITY} stroke={selectedRound === round ? "var(--color-nrl-text)" : "none"} strokeWidth={2} /> : <text x={bar.cx} y={layout.plotBottom - 5} textAnchor="middle" fill="var(--color-nrl-muted)" fontSize={10}>—</text>}
            <text x={bar.cx} y={layout.plotBottom + 18} textAnchor="middle" fill="var(--color-nrl-muted)" fontSize={10}>{bar.label}</text>
          </g>;
        })}
      </svg></div>}
  </section>;
}
