import type { PlayerStat } from "./types";
import type { PlayerImageRecord } from "@/lib/supabase/queries";
import { PLAYER_STATS } from "./constants";
import { matchesInternationalCompetition } from "./rankings";
import {
  buildFantasyRank,
  computePercentileRanks,
  filterByFinals,
  filterByTeammate,
  filterByYear,
  getTeammateOptions,
  type PercentileResult,
} from "./transform";

// The Compare view's league-wide maths (player lists, teammates, percentiles), worked out on the
// server so the browser only receives game rows for the players it shows.

export type CompareCompetition = "nrl" | "cup" | "international" | "origin";
export type TeammateMode = "both" | "with" | "without";
export type PercentileScope = "Position" | "All Players";

export interface CompareSlot {
  player: string;
  position: string;
  teammate: string;
  teammatePosition: string;
  teammateMode: TeammateMode;
}

export interface CompareRequest {
  competition: CompareCompetition;
  years: string[];
  international: string;
  finals: "Yes" | "No";
  minutesOver: string;
  minutesUnder: string;
  scope: PercentileScope;
  p1: CompareSlot;
  p2: CompareSlot;
}

export interface CompareResult {
  rows: PlayerStat[];
  positions: string[];
  statList: string[];
  p1Options: string[];
  p2Options: string[];
  tm1Options: string[];
  tm2Options: string[];
  /** Percentiles for every stat in statList, for the primary and second player. */
  p1Percentiles: PercentileResult[];
  p2Percentiles: PercentileResult[];
  resolved: { player1: string; player2: string };
  /** Image records that could match the players shown (same first initial and surname), so the page needn't embed them all. */
  images: PlayerImageRecord[];
}

export const DEFAULT_PLAYER_1_CANDIDATES = ["Nathan Cleary"];
export const DEFAULT_PLAYER_2_CANDIDATES = ["Nicholas Hynes", "Nicho Hynes"];
const MAX_YEARS = 12;
const TEAMMATE_MODES: TeammateMode[] = ["both", "with", "without"];

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const cleaned = value.trim().replace(/,/g, "").replace(/%$/, "").replace(/s$/, "");
  if (!cleaned || cleaned === "-") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseMinutesFilterOption(value: string): number {
  if (!value || value === "Any") return 0;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : 0;
}

export function findPreferredPlayer(options: string[], candidates: string[], exclude?: string): string {
  for (const candidate of candidates) {
    const exact = options.find((name) => name !== exclude && name.toLowerCase() === candidate.toLowerCase());
    if (exact) return exact;
  }
  for (const candidate of candidates) {
    const partial = options.find((name) => name !== exclude && name.toLowerCase().includes(candidate.toLowerCase()));
    if (partial) return partial;
  }
  return options.find((name) => name !== exclude) ?? "";
}

const SLOT_KEYS = ["", "pos", "tm", "tmPos", "tmMode"] as const;

export function compareQuery(request: CompareRequest): string {
  const params = new URLSearchParams({ competition: request.competition, years: request.years.join(",") });
  if (request.competition === "international") params.set("international", request.international);
  params.set("finals", request.finals);
  params.set("minOver", request.minutesOver);
  params.set("minUnder", request.minutesUnder);
  params.set("scope", request.scope);
  for (const [prefix, slot] of [["p1", request.p1], ["p2", request.p2]] as const) {
    const values = [slot.player, slot.position, slot.teammate, slot.teammatePosition, slot.teammateMode];
    SLOT_KEYS.forEach((key, index) => params.set(`${prefix}${key ? `_${key}` : ""}`, values[index]));
  }
  return params.toString();
}

export function parseCompareQuery(params: URLSearchParams): Omit<CompareRequest, "competition"> | null {
  const years = (params.get("years") ?? "").split(",").filter((year) => /^\d{4}$/.test(year));
  if (years.length === 0 || years.length > MAX_YEARS) return null;
  const finals = params.get("finals");
  const scope = params.get("scope");
  if (finals !== "Yes" && finals !== "No") return null;
  if (scope !== "Position" && scope !== "All Players") return null;
  const slot = (prefix: string): CompareSlot | null => {
    const read = (key: string, fallback: string) => (params.get(`${prefix}${key ? `_${key}` : ""}`) ?? fallback).slice(0, 80);
    const teammateMode = read("tmMode", "both") as TeammateMode;
    if (!TEAMMATE_MODES.includes(teammateMode)) return null;
    return {
      player: read("", ""),
      position: read("pos", "All"),
      teammate: read("tm", "None"),
      teammatePosition: read("tmPos", "All"),
      teammateMode,
    };
  };
  const p1 = slot("p1");
  const p2 = slot("p2");
  if (!p1 || !p2) return null;
  return {
    years,
    international: (params.get("international") ?? "All Internationals").slice(0, 60),
    finals,
    minutesOver: (params.get("minOver") ?? "Any").slice(0, 20),
    minutesUnder: (params.get("minUnder") ?? "Any").slice(0, 20),
    scope,
    p1,
    p2,
  };
}

function primaryPosition(rows: PlayerStat[]): string | null {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.Position, (counts.get(row.Position) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** First initial plus surname: the loosest match the view's image resolver accepts. */
function imageNameKey(value: string): string {
  const parts = value.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(" ").filter(Boolean);
  return parts.length === 0 ? "" : `${parts[0][0]} ${parts[parts.length - 1]}`;
}

export function imagesForPlayers(images: PlayerImageRecord[], names: Iterable<string>): PlayerImageRecord[] {
  const keys = new Set([...names].map(imageNameKey).filter(Boolean));
  return images.filter((image) => keys.has(imageNameKey(image.player ?? "")));
}

/** Mirrors the Compare view's client pipeline, from season rows to the values it shows. */
export function buildCompareResult(seasonRows: PlayerStat[], request: CompareRequest, images: PlayerImageRecord[] = []): CompareResult {
  const competitionData = request.competition === "international"
    ? seasonRows.filter((row) => matchesInternationalCompetition(row, request.international))
    : seasonRows;
  const dfYear = filterByYear(competitionData, request.years);
  const dfYearFinals = filterByFinals(dfYear, request.finals);
  const over = parseMinutesFilterOption(request.minutesOver);
  const under = parseMinutesFilterOption(request.minutesUnder);
  const df = dfYearFinals.filter((row) => {
    const mins = toFiniteNumber(row["Mins Played"]) ?? 0;
    if (over > 0 && mins < over) return false;
    if (under > 0 && mins > under) return false;
    return true;
  });

  const positions = [...new Set(dfYearFinals.map((row) => row.Position))].filter(Boolean).sort();
  const fantasyRank = buildFantasyRank(competitionData);
  const statList = (PLAYER_STATS as unknown as string[]).filter((stat) => df.some((row) => row[stat] !== undefined));
  const sortByRank = (names: string[]) => [...names].sort((a, b) => {
    const ra = -(fantasyRank.get(a) ?? -Infinity);
    const rb = -(fantasyRank.get(b) ?? -Infinity);
    return ra !== rb ? ra - rb : a.localeCompare(b);
  });
  const optionsFor = (position: string) =>
    sortByRank([...new Set((position === "All" ? df : df.filter((row) => row.Position === position)).map((row) => row.Name))]);
  const p1Options = optionsFor(request.p1.position);
  const p2Options = optionsFor(request.p2.position);

  // Same defaults the view applies once options are known.
  const player1 = p1Options.includes(request.p1.player)
    ? request.p1.player
    : findPreferredPlayer(p1Options, DEFAULT_PLAYER_1_CANDIDATES);
  const player2 = request.p2.player === "None"
    ? "None"
    : p2Options.includes(request.p2.player)
      ? request.p2.player
      : (findPreferredPlayer(p2Options, DEFAULT_PLAYER_2_CANDIDATES, player1) || "None");

  const hasPlayer1 = player1 !== "" && player1 !== "None";
  const hasPlayer2 = player2 !== "None";
  const hasTwoPlayers = hasPlayer1 && hasPlayer2;
  const usePlayer2AsPrimary = !hasPlayer1 && hasPlayer2;
  const primary: CompareSlot = usePlayer2AsPrimary
    ? request.p2
    : { ...request.p1, player: hasPlayer1 ? player1 : p1Options[0] || "" };
  const primaryName = usePlayer2AsPrimary ? player2 : primary.player;

  const tm1Options = hasPlayer1 ? getTeammateOptions(player1, dfYearFinals, fantasyRank) : [];
  const tm2Options = hasPlayer2 ? getTeammateOptions(player2, dfYearFinals, fantasyRank) : [];

  const slotRows = (name: string, slot: CompareSlot) => {
    const all = df.filter((row) => row.Name === name && (slot.position === "All" || row.Position === slot.position));
    const filtered = slot.teammate === "None" || slot.teammateMode === "both"
      ? all
      : filterByTeammate(all, slot.teammate, slot.teammateMode === "with", dfYearFinals, slot.teammatePosition);
    return { all, filtered };
  };
  const pool = (allRows: PlayerStat[]) => {
    if (request.scope === "All Players") return df;
    const position = primaryPosition(allRows);
    return position ? df.filter((row) => row.Position === position) : df;
  };
  const p1 = slotRows(primaryName, primary);
  const p1Percentiles = computePercentileRanks(primaryName, p1.filtered, pool(p1.all), statList);
  let p2Percentiles: PercentileResult[] = [];
  if (hasTwoPlayers) {
    const p2 = slotRows(player2, request.p2);
    p2Percentiles = computePercentileRanks(player2, p2.filtered, pool(p2.all), statList);
  }

  const names = new Set([primaryName, player2, primary.teammate, request.p1.teammate, request.p2.teammate].filter((name) => name && name !== "None"));
  return {
    rows: dfYear.filter((row) => names.has(row.Name)),
    positions,
    statList,
    p1Options,
    p2Options,
    tm1Options,
    tm2Options,
    p1Percentiles,
    p2Percentiles,
    resolved: { player1, player2 },
    images: imagesForPlayers(images, names),
  };
}
