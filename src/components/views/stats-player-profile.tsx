"use client";

import { useMemo, useState } from "react";
import type { PlayerStat, TeammateLookupRow } from "@/lib/data/types";
import { filterByTeammate } from "@/lib/data/transform";
import { profileGameKey, type ProfileGame } from "@/lib/data/profile-game";
import { StatsFilterBar } from "@/components/filters/stats-filter-bar";
import { PlayerProfileForm } from "@/components/views/player-profile-form";
import "./stats-player-profile.css";

export type ProfileRow = PlayerStat;
type GameInfo = (row: PlayerStat) => ProfileGame;

const EMPTY_GAME: ProfileGame = { date: null, result: null, opponentLogo: null };



const COLUMNS: Array<[stat: string, label: string]> = [
  ["Mins Played", "MIN"],
  ["Fantasy", "FAN"],
  ["Points", "PTS"],
  ["Tries", "T"],
  ["Try Assists", "TA"],
  ["Line Breaks", "LB"],
  ["Line Break Assists", "LBA"],
  ["Tackle Breaks", "TB"],
  ["All Runs", "RUNS"],
  ["All Run Metres", "RM"],
  ["Post Contact Metres", "PCM"],
  ["Kick Return Metres", "KRM"],
  ["Hit Ups", "HU"],
  ["Offloads", "OFF"],
  ["Tackles Made", "TCK"],
  ["Missed Tackles", "MT"],
  ["Tackle Efficiency", "TCK%"],
  ["Kicking Metres", "KM"],
  ["Errors", "ERR"],
];

const SUMMARY: Array<[stat: string, label: string]> = [
  ["Mins Played", "Minutes"],
  ["Fantasy", "Fantasy"],
  ["Points", "Points"],
  ["Tries", "Tries"],
  ["Try Assists", "Try assists"],
  ["Line Breaks", "Line breaks"],
  ["Tackle Breaks", "Tackle breaks"],
  ["All Run Metres", "Run metres"],
  ["Post Contact Metres", "Post contact metres"],
  ["Tackles Made", "Tackles"],
  ["Missed Tackles", "Missed tackles"],
  ["Offloads", "Offloads"],
  ["Kicking Metres", "Kicking metres"],
  ["Errors", "Errors"],
];

type Mode = "log" | "form" | "plots";
type PlotView = "games" | "seasons" | "opponents";

function numeric(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function format(value: number | null, stat?: string): string {
  if (value == null) return "—";
  if (stat === "Tackle Efficiency") return `${value.toFixed(1)}%`;
  if (Math.abs(value) >= 100) return Math.round(value).toString();
  return value.toFixed(1);
}

function average(rows: PlayerStat[], stat: string): number | null {
  const values = rows.map((row) => numeric(row[stat])).filter((value): value is number => value != null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function venueOf(row: PlayerStat): "Home" | "Away" | null {
  return row["Home Team"] === row.Team ? "Home" : row["Away Team"] === row.Team ? "Away" : null;
}

function formatDate(date: string | null, short = false): string | null {
  if (!date) return null;
  const parsed = new Date(`${date.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat("en-AU", short ? { day: "numeric", month: "short" } : { day: "numeric", month: "short", year: "numeric" }).format(parsed);
}

function sortTime(row: ProfileRow, info: GameInfo): number {
  const game = info(row);
  const date = game.date ? Date.parse(game.date) : NaN;
  return Number.isFinite(date) ? date : Number(row.Year) * 1000 + row.Round;
}

export function StatsPlayerProfile({
  rows,
  games,
  playerName,
  teammateRows,
}: {
  rows: ProfileRow[];
  games: Record<string, ProfileGame>;
  playerName: string;
  teammateRows: TeammateLookupRow[];
}) {
  const info = useMemo<GameInfo>(() => (row) => games[profileGameKey(row)] ?? EMPTY_GAME, [games]);
  const columns = useMemo(() => COLUMNS.filter(([stat]) => rows.some((row) => numeric(row[stat]) != null)), [rows]);
  const years = useMemo(() => Array.from(new Set(rows.map((row) => row.Year))).sort((a, b) => b.localeCompare(a)), [rows]);
  const opponents = useMemo(() => Array.from(new Set(rows.map((row) => row.Opponent).filter((value): value is string => Boolean(value)))).sort(), [rows]);
  const positions = useMemo(() => Array.from(new Set(rows.map((row) => row.Position).filter((value): value is string => Boolean(value)))).sort(), [rows]);
  const teammateOptions = useMemo(() => {
    const teams = new Set(rows.map((row) => row.Team));
    return Array.from(new Set(teammateRows.filter((row) => teams.has(row.Team) && row.Name !== playerName).map((row) => row.Name))).sort();
  }, [playerName, rows, teammateRows]);

  const [mode, setMode] = useState<Mode>("log");
  const [formOpened, setFormOpened] = useState(false);
  const [plotView, setPlotView] = useState<PlotView>("games");
  const [logSeasons, setLogSeasons] = useState<string[]>(() => years.slice(0, 1));
  const [plotSeasons, setPlotSeasons] = useState<string[]>(years);
  const [opponent, setOpponent] = useState("");
  const [position, setPosition] = useState("");
  const [venue, setVenue] = useState("");
  const [teammate, setTeammate] = useState("");
  const [teammateMode, setTeammateMode] = useState<"with" | "without">("with");
  const [minMinutes, setMinMinutes] = useState("");
  const [maxMinutes, setMaxMinutes] = useState("");
  const [gameCount, setGameCount] = useState("30");
  const [plotStat, setPlotStat] = useState("Fantasy");
  const [sort, setSort] = useState<{ key: string; direction: "asc" | "desc" }>({ key: "date", direction: "desc" });

  // Plots look across every season by default; the game log starts on the latest one.
  const seasons = mode === "plots" ? plotSeasons : logSeasons;
  const setSeasons = mode === "plots" ? setPlotSeasons : setLogSeasons;
  const activeSeasons = mode === "plots" && plotView === "games" ? years : seasons;

  const filteredRows = useMemo(() => {
    const base = rows.filter((row) => {
      if (!activeSeasons.includes(row.Year)) return false;
      if (opponent && row.Opponent !== opponent) return false;
      if (position && row.Position !== position) return false;
      if (venue && venueOf(row) !== venue) return false;
      const minutes = numeric(row["Mins Played"]);
      if (minMinutes && (minutes == null || minutes < Number(minMinutes))) return false;
      if (maxMinutes && (minutes == null || minutes > Number(maxMinutes))) return false;
      return true;
    });
    const withTeammate = teammate ? (filterByTeammate(base, teammate, teammateMode === "with", teammateRows)) : base;
    const direction = sort.direction === "asc" ? 1 : -1;
    return [...withTeammate].sort((a, b) => {
      if (sort.key === "date") return (sortTime(a, info) - sortTime(b, info)) * direction;
      return ((numeric(a[sort.key]) ?? -Infinity) - (numeric(b[sort.key]) ?? -Infinity)) * direction;
    });
  }, [activeSeasons, info, maxMinutes, minMinutes, opponent, position, rows, sort, teammate, teammateMode, teammateRows, venue]);

  const plotStats = columns.filter(([stat]) => stat !== "Mins Played");
  const plotLabel = plotStats.find(([stat]) => stat === plotStat)?.[0] ?? "Fantasy";

  function toggleSeason(year: string) {
    setSeasons((current) => {
      if (current.includes(year)) return current.length === 1 ? current : current.filter((value) => value !== year);
      return [...current, year].sort((a, b) => b.localeCompare(a));
    });
  }

  function reset() {
    setLogSeasons(years.slice(0, 1));
    setPlotSeasons(years);
    setOpponent("");
    setVenue("");
    setPosition("");
    setTeammate("");
    setTeammateMode("with");
    setMinMinutes("");
    setMaxMinutes("");
    setGameCount("30");
  }

  function sortBy(key: string) {
    setSort((current) => ({ key, direction: current.key === key && current.direction === "desc" ? "asc" : "desc" }));
  }

  const seasonSummary = seasons.length === years.length && years.length > 1 ? "All seasons" : seasons.length > 2 ? `${seasons.length} seasons` : seasons.join(", ");

  return (
    <section className="player-profile-performance" aria-label="Player performance">
      <div className="player-profile-tabs" role="group" aria-label="Performance view">
        {([["log", "Game log"], ["form", "Form"], ["plots", "Plots"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={mode === key} onClick={() => { if (key === "form") setFormOpened(true); setMode(key); }}>{label}</button>
        ))}
      </div>

      {formOpened ? <div hidden={mode !== "form"}><PlayerProfileForm rows={rows} playerName={playerName} /></div> : null}

      <div hidden={mode === "form"}>
        {mode === "plots" ? (
          <div className="player-profile-plot-toggle" role="group" aria-label="Plot view">
            {([["games", "By game"], ["seasons", "By season"], ["opponents", "By opponent"]] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={plotView === key} onClick={() => setPlotView(key)}>{label}</button>
            ))}
          </div>
        ) : null}

        <div className="player-profile-filters">
          <StatsFilterBar
            onReset={reset}
            primary={<>
              {mode === "plots" && plotView === "games" ? (
                <label><span>Games</span><input type="number" inputMode="numeric" min={1} step={1} value={gameCount} onChange={(event) => setGameCount(event.target.value)} onBlur={() => setGameCount(String(Math.max(1, Math.floor(Number(gameCount) || 30))))} /></label>
              ) : (
                <div className="player-profile-years">
                  <span>Year range</span>
                  <details>
                    <summary>{seasonSummary}</summary>
                    <div>
                      {years.length > 1 ? <label className="player-profile-years-all"><input type="checkbox" checked={seasons.length === years.length} onChange={(event) => setSeasons(event.target.checked ? years : years.slice(0, 1))} /><span>All</span></label> : null}
                      {years.map((year) => (
                        <label key={year}><input type="checkbox" checked={seasons.includes(year)} onChange={() => toggleSeason(year)} /><span>{year}</span></label>
                      ))}
                    </div>
                  </details>
                </div>
              )}
              <label><span>Opponent</span><select value={opponent} onChange={(event) => setOpponent(event.target.value)}><option value="">All opponents</option>{opponents.map((name) => <option key={name}>{name}</option>)}</select></label>
              <label><span>Venue</span><select value={venue} onChange={(event) => setVenue(event.target.value)}><option value="">Home + away</option><option>Home</option><option>Away</option></select></label>
              <label><span>Position</span><select value={position} onChange={(event) => setPosition(event.target.value)}><option value="">All positions</option>{positions.map((name) => <option key={name}>{name}</option>)}</select></label>
            </>}
          >
            <label><span>Teammate</span><select value={teammate} onChange={(event) => setTeammate(event.target.value)}><option value="">All teammates</option>{teammateOptions.map((name) => <option key={name}>{name}</option>)}</select></label>
            <label><span>Teammate games</span><select value={teammateMode} disabled={!teammate} onChange={(event) => setTeammateMode(event.target.value as "with" | "without")}><option value="with">Played with</option><option value="without">Played without</option></select></label>
            <label><span>Min mins</span><input type="number" inputMode="numeric" placeholder="Any" value={minMinutes} onChange={(event) => setMinMinutes(event.target.value)} /></label>
            <label><span>Max mins</span><input type="number" inputMode="numeric" placeholder="Any" value={maxMinutes} onChange={(event) => setMaxMinutes(event.target.value)} /></label>
          </StatsFilterBar>
        </div>

        {mode === "plots" ? (
          <>
            <div className="player-profile-plot-heading">
              <h2>{plotView === "games" ? plotLabel : `Average ${plotLabel.toLowerCase()}`} by {plotView === "games" ? "game" : plotView === "seasons" ? "season" : "opponent"}</h2>
              <label><span>Stat</span><select value={plotStat} onChange={(event) => setPlotStat(event.target.value)}>{plotStats.map(([stat]) => <option key={stat} value={stat}>{stat}</option>)}</select></label>
            </div>
            {plotView === "games" ? <GameTrend info={info} rows={filteredRows} stat={plotStat} count={Math.max(1, Math.floor(Number(gameCount) || 30))} /> : null}
            {plotView === "seasons" ? <SeasonTrend rows={filteredRows} stat={plotStat} seasons={seasons} /> : null}
            {plotView === "opponents" ? <OpponentTrend info={info} rows={filteredRows} stat={plotStat} /> : null}
          </>
        ) : (
          <>
            <div className="player-profile-summary" aria-label="Filtered player averages" aria-live="polite">
              <div><span>Games</span><strong>{filteredRows.length}</strong></div>
              {SUMMARY.filter(([stat]) => columns.some(([column]) => column === stat)).map(([stat, label]) => (
                <div key={stat}><span>{label}</span><strong>{format(average(filteredRows, stat), stat)}</strong></div>
              ))}
            </div>
            <div className="player-profile-table" tabIndex={0} role="region" aria-label="Player game log, scroll for more statistics">
              <table>
                <thead>
                  <tr>
                    {[["date", "Date"], ["round", "Round"], ["opponent", "Opp"], ["result", "Result"], ["position", "Position"], ...columns.map(([stat, label]) => [stat, label])].map(([key, label]) => {
                      const sortable = key === "date" || columns.some(([stat]) => stat === key);
                      return (
                        <th key={key} scope="col" aria-sort={sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : "none"} title={sortable && key !== "date" ? key : undefined}>
                          {sortable ? <button type="button" onClick={() => sortBy(key)}>{label}{sort.key === key ? <span aria-hidden="true">{sort.direction === "asc" ? " ↑" : " ↓"}</span> : null}</button> : label}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const venueLabel = venueOf(row) === "Away" ? "@" : "vs";
                    return (
                      <tr key={`${row.Year}-${row.Round}-${row.Team}`}>
                        <td>{formatDate(info(row).date) ?? row.Year}</td>
                        <td>{row.Round_Label || `R${row.Round}`}</td>
                        <td className="player-profile-opponent-cell" title={`${venueLabel} ${row.Opponent ?? ""}`.trim()}>
                          {info(row).opponentLogo ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={info(row).opponentLogo ?? undefined} alt={`${venueLabel} ${row.Opponent ?? ""}`.trim()} />
                          ) : (
                            row.Opponent ?? "—"
                          )}
                        </td>
                        <td>{info(row).result ?? "—"}</td>
                        <td>{row.Position || "—"}</td>
                        {columns.map(([stat]) => <td key={stat}>{format(numeric(row[stat]), stat)}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredRows.length === 0 ? <p className="player-profile-empty">No games match those filters.</p> : null}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function niceCeiling(value: number): number {
  return value <= 0 ? 1 : value * 1.15;
}

function GameTrend({ rows, stat, count, info }: { rows: ProfileRow[]; stat: string; count: number; info: GameInfo }) {
  const games = [...rows]
    .filter((row) => numeric(row[stat]) != null)
    .sort((a, b) => sortTime(a, info) - sortTime(b, info))
    .slice(-count);
  if (!games.length) return <p className="player-profile-empty">No played games match those filters.</p>;
  const values = games.map((row) => numeric(row[stat]) as number);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const ceiling = niceCeiling(Math.max(high, 0));
  const width = 900;
  const height = 360;
  const left = 64;
  const right = 24;
  const top = 20;
  const bottom = 44;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const slot = plotWidth / games.length;
  const barWidth = Math.max(2, slot * 0.72);
  const y = (value: number) => top + plotHeight - (Math.max(0, value) / ceiling) * plotHeight;
  const tickEvery = Math.max(1, Math.ceil(games.length / 6));
  return (
    <div className="player-profile-chart">
      <div className="player-profile-legend" aria-hidden="true"><span>Low</span><i /><span>High</span></div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${stat} by game, oldest to newest. ${games.length} games.`}>
        {[0, 1, 2, 3, 4].map((tick) => {
          const value = (ceiling * tick) / 4;
          return <g key={tick}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} className="player-profile-grid" /><text x={left - 10} y={y(value) + 4} textAnchor="end" className="player-profile-axis">{format(value)}</text></g>;
        })}
        {games.map((row, index) => {
          const value = values[index];
          const share = high === low ? 0.5 : (value - low) / (high - low);
          const x = left + index * slot + (slot - barWidth) / 2;
          return (
            <rect key={`${row.Year}-${row.Round}`} x={x} y={y(value)} width={barWidth} height={Math.max(0, top + plotHeight - y(value))} rx={2} fill={`hsl(${Math.round(share * 140)} 55% 58%)`}>
              <title>{`${formatDate(info(row).date) ?? `${row.Year} ${row.Round_Label}`} ${row.Opponent ?? ""}: ${format(value, stat)}`}</title>
            </rect>
          );
        })}
        {games.map((row, index) => (index % tickEvery === 0 || index === games.length - 1) && !(index !== games.length - 1 && games.length - 1 - index < tickEvery / 2) ? (
          <text key={`tick-${row.Year}-${row.Round}`} x={left + index * slot + slot / 2} y={height - 14} textAnchor="middle" className="player-profile-axis">
            {formatDate(info(row).date, true) ?? `${row.Round_Label || `R${row.Round}`} ${row.Year.slice(2)}`}
          </text>
        ) : null)}
      </svg>
    </div>
  );
}

function SeasonTrend({ rows, stat, seasons }: { rows: ProfileRow[]; stat: string; seasons: string[] }) {
  const series = [...seasons].sort().map((year) => {
    const seasonRows = rows.filter((row) => row.Year === year);
    return { year, games: seasonRows.length, value: average(seasonRows, stat) };
  });
  const values = series.map((season) => season.value).filter((value): value is number => value != null);
  if (!values.length) return <p className="player-profile-empty">No played games match those filters.</p>;
  const ceiling = niceCeiling(Math.max(...values));
  const x = (index: number) => (series.length === 1 ? 330 : 64 + (index * 532) / (series.length - 1));
  const y = (value: number) => 244 - (value / ceiling) * 200;
  const points = series.flatMap((season, index) => (season.value == null ? [] : [`${x(index)},${y(season.value)}`]));
  return (
    <div className="player-profile-chart">
      <svg viewBox="0 0 640 300" role="img" aria-label={`Average ${stat} by season. ${series.map((season) => `${season.year}: ${format(season.value, stat)}`).join("; ")}`}>
        {[0, 1, 2, 3, 4].map((tick) => {
          const value = (ceiling * tick) / 4;
          return <g key={tick}><line x1="64" x2="596" y1={y(value)} y2={y(value)} className="player-profile-grid" /><text x="50" y={y(value) + 4} textAnchor="end" className="player-profile-axis">{format(value)}</text></g>;
        })}
        <polyline points={points.join(" ")} fill="none" stroke="var(--color-nrl-accent)" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {series.map((season, index) => (
          <g key={season.year}>
            <text x={x(index)} y="278" textAnchor="middle" className="player-profile-axis">{season.year}</text>
            {season.value != null ? <circle cx={x(index)} cy={y(season.value)} r="5" fill="var(--color-nrl-accent)"><title>{`${season.year}: ${format(season.value, stat)} · ${season.games} games`}</title></circle> : null}
          </g>
        ))}
      </svg>
      <dl className="player-profile-season-values">
        {series.map((season) => (
          <div key={season.year}><dt>{season.year}</dt><dd><strong>{format(season.value, stat)}</strong><span>{season.games} {season.games === 1 ? "game" : "games"}</span></dd></div>
        ))}
      </dl>
      {values.length === 1 ? <p className="player-profile-note">One season selected — add more years to compare.</p> : null}
    </div>
  );
}

function OpponentTrend({ rows, stat, info }: { rows: ProfileRow[]; stat: string; info: GameInfo }) {
  const series = Array.from(
    rows.reduce((groups, row) => {
      if (!row.Opponent) return groups;
      groups.set(row.Opponent, [...(groups.get(row.Opponent) ?? []), row]);
      return groups;
    }, new Map<string, ProfileRow[]>())
  )
    .map(([opponent, games]) => ({ opponent, games: games.length, logo: info(games[0]).opponentLogo, value: average(games, stat) }))
    .filter((entry): entry is { opponent: string; games: number; logo: string | null; value: number } => entry.value != null)
    .sort((a, b) => b.value - a.value);
  if (!series.length) return <p className="player-profile-empty">No opponent averages for those filters.</p>;
  const highest = series[0].value;
  const lowest = series[series.length - 1].value;
  return (
    <div className="player-profile-chart">
      <div className="player-profile-legend" aria-hidden="true"><span>Lower</span><i /><span>Higher</span></div>
      <ol className="player-profile-opponents" aria-label={`Average ${stat} by opponent, highest first`}>
        {series.map((entry) => {
          const share = highest === lowest ? 0.5 : (entry.value - lowest) / (highest - lowest);
          return (
            <li key={entry.opponent}>
              <div className="player-profile-opponent">
                {entry.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={entry.logo} alt="" />
                ) : null}
                <span><strong>{entry.opponent}</strong><small>{entry.games} {entry.games === 1 ? "game" : "games"}</small></span>
              </div>
              <div className="player-profile-track" aria-hidden="true"><span style={{ width: `${highest > 0 ? (entry.value / highest) * 100 : 0}%`, backgroundColor: `hsl(${Math.round(share * 140)} 55% 58%)` }} /></div>
              <strong className="player-profile-value">{format(entry.value, stat)}</strong>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
