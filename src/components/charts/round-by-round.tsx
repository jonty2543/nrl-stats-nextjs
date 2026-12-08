"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "@/components/ui/select";
import { SeasonSelect } from "@/components/filters/season-select";
import { StatsFilterBar } from "@/components/filters/stats-filter-bar";
import { buildRoundByRound, gameTrend, ROUND_BY_ROUND_STATS, type RoundRow, type RoundStat } from "@/lib/data/round-by-round";
import { playerSlug } from "@/lib/data/player-slug";
import type { PlayerStat } from "@/lib/data/types";
import "./round-by-round.css";

const rowsCache = new Map<string, RoundRow[]>();
type Game = ReturnType<typeof buildRoundByRound>[number];
const format = (value: number) => value.toFixed(1);

function GameChart({ name, points, stat, window, entity, width }: { name: string; points: Game[]; stat: RoundStat; window: number; entity: "Players" | "Teams"; width: number }) {
  const [selected, setSelected] = useState<number | null>(null);
  const trend = gameTrend(points, window);
  const values = points.flatMap((point) => point.value === null ? [] : [point.value]);
  const smallest = Math.min(...values), largest = Math.max(...values);
  const low = Math.min(0, ...values);
  const high = Math.max(1, ...values) * 1.12;
  const compact = width < 600;
  const height = compact ? 270 : 340;
  const left = compact ? 52 : 70, right = width - 12, top = 40, bottom = height - 60;
  let slots = 0;
  const positions: number[] = [];
  for (let index = 0; index < points.length; index++) {
    if (index && points[index].year !== points[index - 1].year) slots += 2;
    positions.push(slots++);
  }
  const step = (right - left) / Math.max(1, slots);
  const x = (index: number) => left + (positions[index] + .5) * step;
  const y = (value: number) => bottom - (value - low) / (high - low) * (bottom - top);
  const seasons = points.flatMap((point, index) => !index || point.year !== points[index - 1].year ? [{ year: point.year, index }] : []);
  const ticks = new Set((compact ? [0, .5, 1] : [0, .25, .5, .75, 1]).map((ratio) => Math.floor((points.length - 1) * ratio)));
  const lines: string[] = [];
  let path = "";
  for (let index = 0; index < trend.rolling.length; index++) {
    const value = trend.rolling[index];
    if (value === null || (index && points[index].year !== points[index - 1].year)) {
      if (path) lines.push(path);
      path = "";
    }
    if (value !== null) path += `${path ? " L" : "M"}${x(index)},${y(value)}`;
  }
  if (path) lines.push(path);
  const point = selected === null ? null : points[selected];
  return <article className="game-by-game-card">
    <div className="game-by-game-card-heading">
      <h3>{name} · {stat} <span>{points.at(-1)?.team}</span></h3>
      {entity === "Players" ? <Link href={`/stats/player/${playerSlug(name)}`} aria-label={`View ${name}'s profile`}>↗</Link> : null}
    </div>
    <p className="game-by-game-summary">Average {format(trend.average)} · Volatility {trend.volatility === null ? "—" : `${format(trend.volatility)}%`} · {trend.games} games</p>
    {point ? <p className="game-by-game-detail" aria-live="polite">{point.year} · {point.label} · vs {point.opponent ?? "Unknown"} · {point.value === null ? "No data" : `${format(point.value)} ${stat.toLowerCase()}`}</p> : null}
    <div className="game-by-game-scroll">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${name}: ${stat} by game, with ${window}-game rolling and overall averages`}>
        {[0, .25, .5, .75, 1].map((ratio) => {
          const value = low + (high - low) * ratio;
          return <g key={ratio}><line x1={left} x2={right} y1={y(value)} y2={y(value)} className="game-by-game-grid" /><text x={left - 14} y={y(value) + 5} textAnchor="end">{format(value)}</text></g>;
        })}
        {seasons.map((season) => <g key={season.year}><text x={Math.min(x(season.index), right - 34)} y={top - 14} className="game-by-game-season">{season.year}</text><line x1={x(season.index)} x2={x(season.index)} y1={top} y2={top + 13} stroke="var(--accent)" /></g>)}
        {points.map((game, index) => {
          const value = game.value;
          const ratio = value === null ? 0 : (value - smallest) / Math.max(1, largest - smallest);
          return <g key={`${game.year}:${game.round}:${index}`} tabIndex={0} role="button" aria-pressed={selected === index} aria-label={`${game.year}, ${game.label}, vs ${game.opponent ?? "Unknown"}: ${value === null ? "No data" : format(value)}`} onClick={() => setSelected(index)} onFocus={() => setSelected(index)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelected(index); } }}>
            <title>{game.year} · {game.label} · vs {game.opponent ?? "Unknown"}: {value === null ? "No data" : format(value)}</title>
            {value === null ? null : <rect x={x(index) - step * .38} y={Math.min(y(value), y(0))} width={step * .76} height={Math.max(1, Math.abs(y(value) - y(0)))} fill={`hsl(${8 + ratio * 130} 56% 60%)`} stroke={selected === index ? "var(--foreground)" : "none"} />}
          </g>;
        })}
        <line x1={left} x2={right} y1={y(trend.average)} y2={y(trend.average)} className="game-by-game-average" />
        {lines.map((line, index) => <path key={index} d={line} className="game-by-game-rolling" />)}
        {[...ticks].filter((index) => points[index]).map((index) => <text key={index} x={x(index)} y={bottom + 27} textAnchor="middle">R{points[index].round}</text>)}
        <text x={compact ? 12 : 20} y={(top + bottom) / 2} textAnchor="middle" transform={`rotate(-90 ${compact ? 12 : 20} ${(top + bottom) / 2})`}>{stat}</text>
        <text x={(left + right) / 2} y={height - 8} textAnchor="middle">Oldest → newest</text>
      </svg>
    </div>
  </article>;
}

export function RoundByRound({ entity, competition, year, years, initialRows, onYearChange }: {
  entity: "Players" | "Teams"; competition: "nrl" | "cup" | "international" | "origin"; year: string; years: string[]; initialRows?: RoundRow[]; onYearChange: (year: string) => void;
}) {
  const container = useRef<HTMLElement>(null);
  const [chartWidth, setChartWidth] = useState(960);
  useEffect(() => {
    if (!container.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setChartWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const [stat, setStat] = useState<RoundStat>("Run metres");
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("All teams");
  const [direction, setDirection] = useState("For");
  const [minGames, setMinGames] = useState(4);
  const [minMinutes, setMinMinutes] = useState(10);
  const [window, setWindow] = useState(5);
  const [order, setOrder] = useState("Game average");
  const [sortDirection, setSortDirection] = useState("Desc");
  const [limit, setLimit] = useState(20);
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<{ key: string; rows: RoundRow[] } | null>(null);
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
        if (!response.ok) throw new Error("Unable to load games");
        const rows = await response.json() as RoundRow[];
        if (!controller.signal.aborted) { rowsCache.set(dataKey, rows); setSource({ key, rows }); setError(null); }
      }).catch(() => { if (!controller.signal.aborted) setError(key); });
    return () => controller.abort();
  }, [entity, competition, year, key, dataKey, immediateRows]);
  const rows = useMemo(() => immediateRows ?? (source?.key === key ? source.rows : []), [immediateRows, source, key]);
  const hasRowsSource = Boolean(immediateRows) || source?.key === key;
  const teams = useMemo(() => ["All teams", ...new Set(rows.map((row) => row.Team).filter(Boolean).sort())], [rows]);
  const activeTeam = teams.includes(team) ? team : "All teams";
  const series = useMemo(() => {
    const groups = new Map<string, RoundRow[]>();
    for (const row of rows) {
      if (activeTeam !== "All teams" && row.Team !== activeTeam) continue;
      if (entity === "Players" && (row as PlayerStat)["Mins Played"] < minMinutes) continue;
      const name = entity === "Players" ? (row as PlayerStat).Name : row.Team;
      if (!name || !name.toLowerCase().includes(search.trim().toLowerCase())) continue;
      const group = groups.get(name) ?? [];
      group.push(row); groups.set(name, group);
    }
    return [...groups].map(([name, group]) => {
      const points = buildRoundByRound(entity === "Teams" && direction === "Against" ? rows : group, entity, name, stat, entity === "Teams" && direction === "Against");
      return { name, points, ...gameTrend(points, window) };
    }).filter((item) => item.games >= minGames && item.games > 0)
      .sort((a, b) => {
        const difference = order === "Name" ? a.name.localeCompare(b.name) : order === "Games" ? a.games - b.games : order === "Volatility" ? (a.volatility ?? 0) - (b.volatility ?? 0) : a.average - b.average;
        return (sortDirection === "Desc" ? -difference : difference) || a.name.localeCompare(b.name);
      });
  }, [rows, entity, activeTeam, search, minMinutes, stat, direction, minGames, window, order, sortDirection]);

  return <section ref={container} className="game-by-game" aria-label="Game by game">
    <StatsFilterBar primary={<>
      <label><span>Search {entity === "Players" ? "player" : "team"}</span><input type="search" value={search} placeholder={entity === "Players" ? "Find a player…" : "Find a team…"} onChange={(event) => setSearch(event.target.value)} /></label>
      <Select label="Team" value={activeTeam} options={teams} onChange={setTeam} />
      <Select label="Stat" value={stat} options={Object.keys(ROUND_BY_ROUND_STATS)} onChange={(value) => setStat(value as RoundStat)} />
    </>} summary={[year.split(",").join(" + "), minGames !== 4 && `${minGames}+ games`, entity === "Players" && minMinutes !== 10 && `${minMinutes}+ min`, window !== 5 && `${window}-game average`, entity === "Teams" && direction === "Against" && "Against"]} onReset={() => { setSearch(""); setTeam("All teams"); setStat("Run metres"); setMinGames(4); setMinMinutes(10); setWindow(5); setDirection("For"); setOrder("Game average"); setSortDirection("Desc"); setLimit(20); }}>
      <SeasonSelect value={year.split(",")} options={years} onChange={(values) => onYearChange(values.join(","))} />
      <label><span>Min games</span><input type="number" min={1} value={minGames} onChange={(event) => setMinGames(Math.max(1, Number(event.target.value) || 1))} /></label>
      {entity === "Players" ? <label><span>Min minutes / game</span><input type="number" min={0} max={100} value={minMinutes} onChange={(event) => setMinMinutes(Math.min(100, Math.max(0, Number(event.target.value) || 0)))} /></label> : <Select label="For / Against" value={direction} options={["For", "Against"]} onChange={setDirection} />}
      <Select label="Rolling average" value={String(window)} options={[3, 5, 10].map((value) => ({ value: String(value), label: `${value} games` }))} onChange={(value) => setWindow(Number(value))} />
      <Select label="Order by" value={order} options={["Game average", "Volatility", "Games", "Name"]} onChange={setOrder} />
      <Select label="Direction" value={sortDirection} options={["Desc", "Asc"]} onChange={setSortDirection} />
    </StatsFilterBar>
    <div className="game-by-game-legend"><span><i className="game-by-game-rolling-dot" />{window}-game average</span><span><i className="game-by-game-overall-dot" />Overall average</span><span>Low <i className="game-by-game-scale" /> High</span></div>
    {error === key ? <div role="alert">Unable to load games. <button className="text-nrl-accent underline" onClick={() => setAttempt((value) => value + 1)}>Retry</button></div>
      : !hasRowsSource ? <p role="status" className="game-by-game-empty">Loading games…</p>
      : !series.length ? <p className="game-by-game-empty">No {entity.toLowerCase()} match these filters. Try fewer minimum games or another season.</p>
      : <>{series.slice(0, limit).map((item) => <GameChart key={`${dataKey}:${entity}:${item.name}:${stat}:${direction}`} name={item.name} points={item.points} stat={stat} window={window} entity={entity} width={chartWidth} />)}
        {series.length > limit ? <button type="button" className="game-by-game-more" onClick={() => setLimit((value) => value + 20)}>Show more ({series.length - limit} remaining)</button> : null}</>}
  </section>;
}
