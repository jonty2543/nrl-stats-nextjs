"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useUser } from "@clerk/nextjs";
import { StatsFilterBar } from "@/components/filters/stats-filter-bar";
import { DataState } from "@/components/site/ui";
import { useStatsNavigation } from "@/components/site/use-stats-navigation";
import { CompetitionToggle } from "@/components/ui/competition-toggle";
import { Select } from "@/components/ui/select";
import { SeasonSelect } from "@/components/filters/season-select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { playerSlug } from "@/lib/data/player-slug";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { hasProPlotAccess } from "@/lib/access/pro-access";
import type { PlayerStatsTableAggregateRow as Player, StatsTableApiResponse } from "@/lib/data/stats-table-cache-types";
import type { Competition } from "@/lib/site/stats-url";
import { buildPositionBenchmarks, DEFAULT_PLAYSTYLE_STATS, percentile, PLAYSTYLE_STATS, playstyleSimilarity, rawPlaystyleProfile, playstyleAxisMaximum } from "@/lib/data/playstyle";
import "./playstyle-page.css";

const COLORS = ["#a78bfa", "#5eead4", "#60a5fa", "#fbbf24", "#fb7185", "#e879f9"];
const EMPTY: Player[] = [];
const MAX_COMPARE = 3;
const displayName = (row: Player) => `${row.name} · ${row.team ?? "Unknown team"}`;
const format = (value: number | null | undefined) => value == null ? "—" : value.toLocaleString("en-AU", { maximumFractionDigits: Math.abs(value) < 10 ? 2 : 1 });

function Radar({ labels, series, maxima, mini = false }: { labels: string[]; series: { values: number[]; color: string; dashed?: boolean }[]; maxima: number[]; mini?: boolean }) {
  const point = (index: number, value: number, radius = 132) => {
    const angle = index * Math.PI * 2 / labels.length - Math.PI / 2;
    return [190 + Math.cos(angle) * radius * value / 100, 190 + Math.sin(angle) * radius * value / 100];
  };
  const polygon = (values: number[]) => values.map((value, index) => point(index, Math.min(100, Math.max(0, value / maxima[index] * 100))).join(",")).join(" ");
  return <svg viewBox="0 0 380 380" className={mini ? "playstyle-mini" : "playstyle-radar"} role={mini ? undefined : "img"} aria-hidden={mini || undefined} aria-label={mini ? undefined : `Raw per-game averages: ${labels.map((label, index) => `${label} ${format(series[0]?.values[index])}`).join(", ")}`}>
    {[20, 40, 60, 80, 100].map((level) => <polygon key={level} points={labels.map((_, index) => point(index, level).join(",")).join(" ")} fill="none" stroke="var(--line)" strokeWidth={mini ? 3 : 1} />)}
    {labels.map((label, index) => {
      const end = point(index, 100);
      const text = point(index, 100, 164);
      return <g key={label}><line x1={190} y1={190} x2={end[0]} y2={end[1]} stroke="var(--line)" />{!mini ? <text x={text[0]} y={text[1]} textAnchor="middle" dominantBaseline="middle" fill="var(--foreground)" fontSize={12}>{label}</text> : null}</g>;
    })}
    {series.map((item, index) => <polygon key={index} points={polygon(item.values)} fill={item.dashed ? "none" : item.color} fillOpacity={mini ? .22 : .08} stroke={item.color} strokeWidth={mini ? 6 : 2.5} strokeDasharray={item.dashed ? "6 5" : undefined} />)}
  </svg>;
}

export function PlaystyleDashboard({ years, initialSeason, competition, embedded = false, onSeasonChange }: { years: string[]; initialSeason: string | null; competition: Competition; embedded?: boolean; onSeasonChange?: (year: string) => void }) {
  const { user } = useUser();
  const navigateStats = useStatsNavigation();
  const availableYears = years.filter((year) => isAccessibleSeason(year, Boolean(user), "stats", hasProPlotAccess(user?.id, user?.publicMetadata)));
  const defaultYear = Boolean(initialSeason && initialSeason.split(",").every((value) => availableYears.includes(value))) ? initialSeason! : availableYears[0] ?? "";
  const [year, setYear] = useState(defaultYear);
  const activeYear = embedded ? defaultYear : year.split(",").every((value) => availableYears.includes(value)) ? year : defaultYear;
  const [team, setTeam] = useState("All teams");
  const [position, setPosition] = useState("All positions");
  const [minGames, setMinGames] = useState(3);
  const [minMinutes, setMinMinutes] = useState(10);
  const [selectedKey, setSelectedKey] = useState("");
  const [stats, setStats] = useState(DEFAULT_PLAYSTYLE_STATS);
  const [compared, setCompared] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [compareSearchKey, setCompareSearchKey] = useState(0);
  const query = `${competition}:${activeYear}:${attempt}`;
  const [result, setResult] = useState<{ key: string; rows: Player[]; error?: boolean } | null>(null);
  useEffect(() => {
    if (!activeYear) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ dataset: "player", years: activeYear, competition, groupBy: "Player", minGames: "1" });
    fetch(`/api/stats-table?${params}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Unable to load playstyle data");
        const data = await response.json() as StatsTableApiResponse<Player>;
        if (!controller.signal.aborted) setResult({ key: query, rows: data.rows });
      })
      .catch(() => { if (!controller.signal.aborted) setResult({ key: query, rows: [], error: true }); });
    return () => controller.abort();
  }, [activeYear, competition, query]);
  const rows = result?.key === query ? result.rows : EMPTY;
  const loading = Boolean(activeYear) && result?.key !== query;
  const qualified = useMemo(() => rows.filter((row) => row.games >= minGames && (row.averages["Mins Played"] ?? 0) >= minMinutes), [rows, minGames, minMinutes]);
  const pool = useMemo(() => qualified.filter((row) => (team === "All teams" || row.team === team) && (position === "All positions" || row.position === position)), [qualified, team, position]);
  const selected = pool.find((row) => row.key === selectedKey) ?? pool.find((row) => row.name === "Nathan Cleary") ?? pool[0];
  const rawProfiles = useMemo(() => new Map(qualified.map((row) => [row.key, rawPlaystyleProfile(row, stats)])), [qualified, stats]);
  const maxima = useMemo(() => stats.map((stat) => playstyleAxisMaximum(rows, stat)), [rows, stats]);
  const profiles = useMemo(() => new Map([...rawProfiles].map(([key, values]) => [key, values.map((value, index) => value / maxima[index] * 100)])), [rawProfiles, maxima]);
  const selectedProfile = selected ? profiles.get(selected.key)! : [];
  const peers = selected ? qualified.filter((row) => row.position === selected.position) : [];
  const comparisons = compared.flatMap((key) => { const row = qualified.find((item) => item.key === key); return row && row.key !== selected?.key ? [row] : []; }).slice(0, MAX_COMPARE);
  const compareOptions = qualified.filter((row) => row.key !== selected?.key && !compared.includes(row.key)).map(displayName).sort();
  const benchmarks = buildPositionBenchmarks(qualified, selected ? [selected.position, ...comparisons.map((row) => row.position)] : [], stats).map((benchmark, index) => ({
    ...benchmark,
    color: index === 0 ? "#b8c0d4" : COLORS[comparisons.findIndex((row) => row.position === benchmark.position) + 1],
  }));
  const typicalRaw = benchmarks[0]?.values ?? stats.map(() => 0);
  const typical = typicalRaw.map((value, index) => value / maxima[index] * 100);
  const similar = selected ? pool.filter((row) => row.key !== selected.key)
    .map((row) => ({ row, similarity: playstyleSimilarity(selectedProfile, profiles.get(row.key)!) }))
    .sort((a, b) => b.similarity - a.similarity || a.row.name.localeCompare(b.row.name)).slice(0, 5) : [];
  const positionProfiles = peers.map((row) => profiles.get(row.key)!);
  const distances = positionProfiles.map((profile) => 100 - playstyleSimilarity(profile, typical));
  const uniqueness = selected ? percentile(100 - playstyleSimilarity(selectedProfile, typical), distances) : 0;
  const axes = stats.map((key) => PLAYSTYLE_STATS.find((stat) => stat.key === key)!);
  const toggleCompare = (key: string) => setCompared((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key].slice(-MAX_COMPARE));
  const addCompare = (value: string) => { const row = qualified.find((item) => displayName(item) === value); if (row) toggleCompare(row.key); setCompareSearchKey((current) => current + 1); };
  const reset = () => { setYear(defaultYear); setTeam("All teams"); setPosition("All positions"); setMinGames(3); setMinMinutes(10); setStats(DEFAULT_PLAYSTYLE_STATS); setCompared([]); setSelectedKey(""); };

  const changeSeason = (value: string) => { setYear(value); onSeasonChange?.(value); };

  return <div className="playstyle-page">
    {!embedded ? <CompetitionToggle value={competition} onChange={(value) => navigateStats({ competition: value, season: null })} canAccessCup={hasProPlotAccess(user?.id, user?.publicMetadata)} showInternational showOrigin hideLabel className="stats-competition" logoOverrides={{ cup: ["/images/competitions/nsw-cup.png"], origin: ["/images/competitions/origin-transparent.png"], international: ["/images/competitions/international.png"] }} /> : null}
    <StatsFilterBar primary={<><SeasonSelect value={activeYear.split(",")} options={availableYears} onChange={(values) => changeSeason(values.join(","))} />
<Select label="Team" value={team} options={["All teams", ...[...new Set(rows.flatMap((row) => row.team ? [row.team] : []))].sort()]} onChange={setTeam} />
<Select label="Position" value={position} options={["All positions", ...[...new Set(rows.flatMap((row) => row.position ? [row.position] : []))].sort()]} onChange={setPosition} /></>} onReset={reset} summary={[minGames !== 3 && `${minGames}+ games`, minMinutes !== 10 && `${minMinutes}+ min`]}><label><span>Min games</span><input type="number" min={1} max={100} value={minGames} onChange={(event) => setMinGames(Math.min(100, Math.max(1, Number(event.target.value) || 1)))} /></label>
<label><span>Min minutes</span><input type="number" min={0} max={100} value={minMinutes} onChange={(event) => setMinMinutes(Math.min(100, Math.max(0, Number(event.target.value) || 0)))} /></label></StatsFilterBar>
    <div className="playstyle-player-filter">
      <SearchableSelect label="Selected player" value={selected ? displayName(selected) : ""} options={pool.map(displayName).sort()} onChange={(value) => { const row = pool.find((item) => displayName(item) === value); if (row) setSelectedKey(row.key); }} placeholder="Search players…" inputClassName="playstyle-player-input" />
      <SearchableSelect key={compareSearchKey} label={`Compare players (${comparisons.length}/${MAX_COMPARE})`} value="" options={compareOptions} onChange={addCompare} placeholder={comparisons.length >= MAX_COMPARE ? "Remove one to add another" : "Add a player…"} disabled={!selected || comparisons.length >= MAX_COMPARE} inputClassName="playstyle-player-input" />
    </div>
    {result?.key === query && result.error ? <DataState onRetry={() => setAttempt((value) => value + 1)}>Playstyle data could not load.</DataState> : loading ? <DataState loading>Loading player playstyles…</DataState> : !selected ? <DataState>No players match these filters. Try reducing the minimum games or minutes.</DataState> : (
      <section className="playstyle-panel">
        <div className="playstyle-heading"><h2>Player playstyle</h2><details className="playstyle-stat-picker"><summary>Selected stats <span>{stats.length}/10</span></summary><div className="playstyle-stat-options">{PLAYSTYLE_STATS.map((stat) => <label key={stat.key}><input type="checkbox" checked={stats.includes(stat.key)} disabled={stats.includes(stat.key) ? stats.length <= 3 : stats.length >= 10} onChange={() => setStats((current) => current.includes(stat.key) ? current.filter((key) => key !== stat.key) : [...current, stat.key])} /><span>{stat.label} · {stat.key}</span></label>)}</div></details></div>
        <div className="playstyle-main">
          <div className="playstyle-chart">
            <div className="playstyle-legend"><span><i style={{ background: COLORS[0] }} />{selected.name}</span>{benchmarks.map((benchmark) => <span key={benchmark.position ?? "player"}><i className="playstyle-dashed" style={{ borderColor: benchmark.color }} />Typical {benchmark.position ?? "player"}</span>)}{comparisons.map((row, index) => <button key={row.key} onClick={() => toggleCompare(row.key)} title="Remove comparison"><i style={{ background: COLORS[index + 1] }} />{row.name} ×</button>)}</div>
            <Radar labels={axes.map((stat) => stat.label)} maxima={maxima} series={[{ values: rawProfiles.get(selected.key)!, color: COLORS[0] }, ...benchmarks.map((benchmark) => ({ values: benchmark.values, color: benchmark.color, dashed: true })), ...comparisons.map((row, index) => ({ values: rawProfiles.get(row.key)!, color: COLORS[index + 1] }))]} />
            <div className="playstyle-uniqueness"><div><span>Uniqueness rating</span><strong>{Math.round(uniqueness)}/100</strong></div><div className="playstyle-meter"><i style={{ left: `${Math.min(99, Math.max(1, uniqueness))}%` }} /></div><div><span>Common</span><span>Distinctive</span></div></div>
          </div>
          <div className="playstyle-similar"><div className="playstyle-heading"><h3>{selected.name} · Similar shapes</h3><button className="playstyle-button" disabled={!similar.length} onClick={() => setCompared(similar.slice(0, MAX_COMPARE).map((item) => item.row.key))}>Compare all</button></div>
            {!similar.length ? <p className="text-sm text-nrl-muted">No other players match these filters.</p> : similar.map(({ row, similarity }) => <div key={row.key} className="playstyle-similar-row">
              <Radar mini labels={axes.map((stat) => stat.label)} maxima={maxima} series={[{ values: rawProfiles.get(row.key)!, color: "#7dd3fc" }]} />
              <span className="playstyle-avatar" aria-hidden="true">{row.name.split(" ").map((word) => word[0]).slice(0, 2).join("")}</span>
              <div className="playstyle-similar-name"><Link href={`/stats/player/${playerSlug(row.name)}`}>{row.name}</Link><small>{row.team} · {row.position} · {row.games} GP · {format(row.averages["Mins Played"])} min</small></div>
              <strong>{similarity.toFixed(1)}%</strong><button className="playstyle-button" aria-pressed={compared.includes(row.key)} onClick={() => toggleCompare(row.key)}>{compared.includes(row.key) ? "Remove" : "Compare"}</button>
            </div>)}
          </div>
        </div>
        <div className="playstyle-table-scroll"><table><thead><tr><th>Player</th>{axes.map((stat) => <th key={stat.key} title={stat.key}>{stat.label}</th>)}</tr></thead><tbody>{[selected, ...comparisons].map((row, index) => <tr key={row.key}><th style={{ borderLeft: `3px solid ${COLORS[index]}` }}>{row.name}</th>{stats.map((stat) => <td key={stat}>{format(row.averages[stat])}</td>)}</tr>)}{benchmarks.map((benchmark) => <tr key={benchmark.position ?? "player"}><th style={{ borderLeft: `3px dashed ${benchmark.color}` }}>Typical {benchmark.position ?? "player"}</th>{benchmark.values.map((value, index) => <td key={stats[index]}>{format(value)}</td>)}</tr>)}</tbody></table></div>
      </section>
    )}
  </div>;
}
