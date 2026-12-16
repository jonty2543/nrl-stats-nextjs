import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { positionFromRow } from "@/lib/data/player-attack";
import { canonicalTeamKey, normaliseNameKey } from "./team-key";
import type { BettingMarket } from "./types";

/** One played game in a pick's recent form chart. */
export interface PickContextGame {
  key: string;
  label: string;
  opponent: string | null;
  value: number;
}

/**
 * The recent games behind a pick. A game "hits" when its value is above
 * `threshold` (or below it when `higherIsGood` is false).
 */
export interface PickContextSeries {
  title: string;
  games: PickContextGame[];
  threshold: number | null;
  lineLabel: string | null;
  higherIsGood: boolean;
}

/** A league rank (1 = most) and how much it favours the pick, from 0 (against) to 1 (for). */
export interface PickContextRank {
  label: string;
  rank: number;
  of: number;
  favour: number;
}

export interface PickContext {
  series: PickContextSeries[];
  ranks: PickContextRank[];
}

export interface PickContextRequest {
  market: BettingMarket;
  match: string;
  selection: string;
  lineValue: number | null;
}

const RECENT_GAMES = 20;
/** Below this many games in the newest season, ranks fall back to the season before. */
const MIN_RANK_GAMES = 3;

export function parsePickMatch(match: string): { home: string; away: string } | null {
  const parts = match.split(/\s+v(?:s|\.)?\s+/i).map((part) => part.trim()).filter(Boolean);
  return parts.length >= 2 ? { home: parts[0], away: parts.slice(1).join(" v ") } : null;
}

function byGameOrder(a: { Year: string; Round: number }, b: { Year: string; Round: number }): number {
  return Number(a.Year) - Number(b.Year) || Number(a.Round) - Number(b.Round);
}

function roundLabel(row: { Year: string; Round: number; Round_Label: string }): string {
  const label = row.Round_Label?.trim() || String(row.Round);
  return `${/^\d+$/.test(label) ? `Round ${label}` : label}, ${row.Year}`;
}

function formatThreshold(value: number): string {
  return `${value > 0 ? "+" : ""}${Number.isInteger(value) ? value : value.toFixed(1)}`;
}

/** The newest season with enough games to rank, else every season given. */
function rankingSeason<T extends { Year: string }>(rows: T[], gamesPerTeam: (rows: T[]) => number): T[] {
  const years = [...new Set(rows.map((row) => row.Year))].sort((a, b) => Number(b) - Number(a));
  for (const year of years) {
    const seasonRows = rows.filter((row) => row.Year === year);
    if (gamesPerTeam(seasonRows) >= MIN_RANK_GAMES) return seasonRows;
  }
  return rows;
}

/** Rank teams by an average, 1 = highest. Returns null when the team has no games. */
function rankTeams(
  rows: TeamStat[],
  teamKey: string,
  value: (row: TeamStat) => number,
): { rank: number; of: number } | null {
  const totals = new Map<string, { sum: number; games: number }>();
  for (const row of rows) {
    const key = canonicalTeamKey(row.Team);
    const current = totals.get(key) ?? { sum: 0, games: 0 };
    current.sum += value(row);
    current.games += 1;
    totals.set(key, current);
  }
  const averages = [...totals].map(([key, { sum, games }]) => ({ key, average: sum / games }))
    .sort((a, b) => b.average - a.average);
  const index = averages.findIndex((entry) => entry.key === teamKey);
  return index < 0 ? null : { rank: index + 1, of: averages.length };
}

function teamGamesPerTeam(rows: TeamStat[]): number {
  const teams = new Set(rows.map((row) => canonicalTeamKey(row.Team)));
  return teams.size ? rows.length / teams.size : 0;
}

function lastTeamGames(rows: TeamStat[], teamKey: string): TeamStat[] {
  return rows.filter((row) => canonicalTeamKey(row.Team) === teamKey).sort(byGameOrder).slice(-RECENT_GAMES);
}

function stripLineSuffix(selection: string): string {
  return selection.replace(/\s*\(?[+-]?\d+(\.\d+)?\)?\s*$/, "").replace(/\s+(1\s*[-–]\s*12|13\s*\+)\s*$/i, "").trim();
}

function teamSeries(rows: TeamStat[], teamKey: string, title: string, value: (row: TeamStat) => number, threshold: number | null, higherIsGood: boolean): PickContextSeries {
  return {
    title,
    games: lastTeamGames(rows, teamKey).map((row) => ({
      key: `${row.Year}-${row.Round}`,
      label: roundLabel(row),
      opponent: row.Opponent,
      value: value(row),
    })),
    threshold,
    lineLabel: threshold == null ? null : formatThreshold(threshold),
    higherIsGood,
  };
}

function rank(label: string, ranked: { rank: number; of: number } | null, highIsGood: boolean): PickContextRank[] {
  if (!ranked) return [];
  const position = ranked.of > 1 ? (ranked.rank - 1) / (ranked.of - 1) : 0.5;
  return [{ label, ...ranked, favour: highIsGood ? 1 - position : position }];
}

function findPlayerRows(rows: PlayerStat[], name: string, teamKeys: string[]): PlayerStat[] {
  const target = normaliseNameKey(name);
  const inMatch = rows.filter((row) => teamKeys.includes(canonicalTeamKey(row.Team)));
  const exact = inMatch.filter((row) => normaliseNameKey(row.Name) === target);
  if (exact.length) return exact;
  const parts = target.split(" ");
  const first = parts[0] ?? "";
  const last = parts.at(-1) ?? "";
  return inMatch.filter((row) => {
    const candidate = normaliseNameKey(row.Name).split(" ");
    return candidate.at(-1) === last && (candidate[0]?.[0] ?? "") === first[0];
  });
}

/**
 * What the "Why this rating" panel shows besides prices: the selection's recent
 * games against the line, and league ranks for the matchup.
 */
export function buildPickContext(request: PickContextRequest, teamRows: TeamStat[], playerRows: PlayerStat[] = []): PickContext {
  const teams = parsePickMatch(request.match);
  if (!teams) return { series: [], ranks: [] };
  const homeKey = canonicalTeamKey(teams.home);
  const awayKey = canonicalTeamKey(teams.away);
  const rankRows = rankingSeason(teamRows, teamGamesPerTeam);
  const shortName = (key: string) => key.replace(/\b\w/g, (letter) => letter.toUpperCase());

  if (request.market === "Tryscorer") {
    const games = findPlayerRows(playerRows, request.selection, [homeKey, awayKey]).sort(byGameOrder);
    const latest = games.at(-1);
    if (!latest) return { series: [], ranks: [] };
    const playerTeam = canonicalTeamKey(latest.Team);
    const opponentKey = playerTeam === homeKey ? awayKey : homeKey;
    const needed = Math.max(1, Math.round(request.lineValue ?? 1));
    const position = positionFromRow(latest);
    const ranks = rank(`${shortName(opponentKey)} tries conceded`, rankTeams(rankRows, opponentKey, (row) => {
      const against = rankRows.find((other) => other.Year === row.Year && other.Round === row.Round
        && canonicalTeamKey(other.Team) === canonicalTeamKey(row.Opponent ?? ""));
      return against?.Tries ?? 0;
    }), true);
    if (position && position !== "Interchange") {
      const seasonPlayers = playerRows.filter((row) => rankRows.some((team) => team.Year === row.Year));
      const conceded = new Map<string, { tries: number; games: Set<string> }>();
      for (const row of seasonPlayers) {
        if (positionFromRow(row) !== position || !row.Opponent) continue;
        const key = canonicalTeamKey(row.Opponent);
        const current = conceded.get(key) ?? { tries: 0, games: new Set<string>() };
        current.tries += row.Tries ?? 0;
        current.games.add(`${row.Year}-${row.Round}`);
        conceded.set(key, current);
      }
      const ordered = [...conceded].map(([key, { tries, games }]) => ({ key, average: tries / games.size }))
        .sort((a, b) => b.average - a.average);
      const index = ordered.findIndex((entry) => entry.key === opponentKey);
      ranks.push(...rank(`Tries conceded to ${position.toLowerCase()}`, index < 0 ? null : { rank: index + 1, of: ordered.length }, true));
    }
    return {
      series: [{
        title: "Tries",
        games: games.slice(-RECENT_GAMES).map((row) => ({ key: `${row.Year}-${row.Round}`, label: roundLabel(row), opponent: row.Opponent, value: row.Tries ?? 0 })),
        threshold: needed - 0.5,
        lineLabel: `${needed}+`,
        higherIsGood: true,
      }],
      ranks,
    };
  }

  if (request.market === "Total") {
    const isOver = /over/i.test(request.selection);
    const line = request.lineValue;
    const total = (row: TeamStat) => (row.Points ?? 0) + (row["Opponent Points"] ?? 0);
    return {
      series: [homeKey, awayKey].map((key) => teamSeries(teamRows, key, `${shortName(key)} match points`, total, line, isOver)),
      ranks: [homeKey, awayKey].flatMap((key) => rank(`${shortName(key)} match points`, rankTeams(rankRows, key, total), isOver)),
    };
  }

  const selectedKey = canonicalTeamKey(stripLineSuffix(request.selection));
  const teamKey = selectedKey === awayKey ? awayKey : homeKey;
  const opponentKey = teamKey === homeKey ? awayKey : homeKey;
  // A line of -6.5 needs a winning margin above 6.5; +6.5 holds unless the team loses by 7+.
  const threshold = request.market === "Line" && request.lineValue != null
    ? -request.lineValue
    : request.market === "H2H" ? 0 : null;
  return {
    series: [teamSeries(teamRows, teamKey, `${shortName(teamKey)} margin`, (row) => row["Point Differential"] ?? ((row.Points ?? 0) - (row["Opponent Points"] ?? 0)), threshold, true)],
    ranks: [
      ...rank(`${shortName(teamKey)} points scored`, rankTeams(rankRows, teamKey, (row) => row.Points ?? 0), true),
      ...rank(`${shortName(teamKey)} points conceded`, rankTeams(rankRows, teamKey, (row) => row["Opponent Points"] ?? 0), false),
      ...rank(`${shortName(opponentKey)} points scored`, rankTeams(rankRows, opponentKey, (row) => row.Points ?? 0), false),
      ...rank(`${shortName(opponentKey)} points conceded`, rankTeams(rankRows, opponentKey, (row) => row["Opponent Points"] ?? 0), true),
    ],
  };
}
