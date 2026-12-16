import { createServerSupabaseClient } from "./client";
import { unstable_cache } from "next/cache";
import { cacheDevelopmentQuery } from "@/lib/data/development-query-cache";
import { cachedLargeData } from "@/lib/data/large-data-cache";
import { readStatsSnapshot, readStatsSnapshotMetadata, readPlayerStatsSnapshot, readTeammateSnapshot, readStatsAssetsSnapshot, snapshotCoversYears } from "@/lib/data/stats-snapshot";
import { request as httpsRequest } from "node:https";
import {
  COLUMN_RENAME_MAP,
  FINALS_MAP,
  FINALS_LABEL_MAP,
} from "@/lib/data/constants";
import type { PlayerStat, Match, TeamStat, TeammateLookupRow } from "@/lib/data/types";
import type {
  PostMatchRdrMetric,
  PostMatchTeamMetric,
  PostMatchTeamMetricWithRdr,
} from "@/lib/data/post-match-team-metrics";
import type { PlayerTryHistory } from "@/lib/lineups/matchup-insights";
import type {
  LineupCasualtyOut,
  LineupMatch,
  LineupMatchPrediction,
  LineupMatchStats,
  LineupRoundOption,
  LineupSportsbetOdds,
  LineupTryscorerOdds,
} from "@/lib/lineups/nrl-lineups";
import {
  filterPlayerStatsRowsByYears,
  readPlayerStatsServerCache,
  readPlayerStatsServerCacheMetadata,
} from "@/lib/data/player-stats-server-cache";
import {
  BETTING_BOOKIE_COLUMNS,
  type BettingBookie,
  type BettingMarket,
  type BettingOddsRow,
  type BettingOddsSnapshot,
  type BettingOddsTable,
} from "@/lib/betting/types";
import {
  applyDiscreteProbabilityToRow,
  buildDiscreteProbabilityLookup,
  summarizeUnmatchedDiscreteRows,
  type DiscreteMarketProbabilityRow,
} from "@/lib/betting/discrete-market-probabilities";

const PAGE_SIZE = 1000;
const DAILY_REVALIDATE_SECONDS = 86400;
const LIVE_SEASON_STATS_REVALIDATE_SECONDS = 300;

/** Cache a large stats dataset one season at a time (see large-data-cache.ts). */
async function cachedBySeason<T>(
  name: string,
  competition: StatsCompetition,
  years: string[] | undefined,
  load: (years?: string[]) => Promise<T[]>,
): Promise<T[]> {
  // Origin rows take player photos from the newest selected season, so a season
  // can't be built on its own. Origin is small enough to cache per selection.
  if (isOriginCompetition(competition)) {
    return cachedLargeData([name, competition, years?.length ? [...new Set(years)].sort().join(",") : "all"], () => load(years), {
      revalidate: includesCurrentBrisbaneYear(years) ? LIVE_SEASON_STATS_REVALIDATE_SECONDS : DAILY_REVALIDATE_SECONDS,
    });
  }
  if (!years?.length) {
    return cachedLargeData([name, competition, "all"], () => load(undefined), { revalidate: LIVE_SEASON_STATS_REVALIDATE_SECONDS });
  }
  const seasons = await Promise.all([...new Set(years)].map((year) => cachedLargeData(
    [name, competition, year],
    () => load([year]),
    { revalidate: includesCurrentBrisbaneYear([year]) ? LIVE_SEASON_STATS_REVALIDATE_SECONDS : DAILY_REVALIDATE_SECONDS },
  )));
  return seasons.flat();
}
const DIRECT_PLAYER_STATS_TIMEOUT_MS = 2000;
const DIRECT_CUP_PLAYER_STATS_TIMEOUT_MS = 8000;
const FALLBACK_CUP_AVAILABLE_YEARS = ["2026", "2025", "2024", "2023"];
const FALLBACK_INTERNATIONAL_AVAILABLE_YEARS: string[] = [];
const FALLBACK_ORIGIN_AVAILABLE_YEARS = ["2026"];
const SUPABASE_FETCH_RETRY_DELAYS_MS = [500, 1500];
const BETTING_SUMMARY_SNAPSHOT_REQUEST_TIMEOUT_MS = 20_000;
const BETTING_MODEL_ENRICHMENT_TIMEOUT_MS = 2000;
const FALLBACK_LINE_MARGIN_SIGMA = 16.85;
const FALLBACK_TOTAL_POINTS_SIGMA = 16.85;

export type StatsCompetition = "nrl" | "cup" | "international" | "origin";

function isCupCompetition(competition?: StatsCompetition): boolean {
  return competition === "cup";
}

function isInternationalCompetition(competition?: StatsCompetition): boolean {
  return competition === "international";
}

function isOriginCompetition(competition?: StatsCompetition): boolean {
  return competition === "origin";
}

function isStructuredCompetition(competition?: StatsCompetition): boolean {
  return isCupCompetition(competition) || isInternationalCompetition(competition);
}

function playerStatsTable(competition: StatsCompetition): string {
  if (isCupCompetition(competition)) return "state_cup_player_stats";
  if (isInternationalCompetition(competition)) return "international_player_stats";
  if (isOriginCompetition(competition)) return "origin_player_stats";
  return "player_stats";
}

function matchesTable(competition: StatsCompetition): string {
  if (isCupCompetition(competition)) return "state_cup_matches";
  if (isInternationalCompetition(competition)) return "international_matches";
  if (isOriginCompetition(competition)) return "origin_matches";
  return "matches";
}

function currentBrisbaneYear(): string {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    year: "numeric",
  }).format(new Date());
}

function includesCurrentBrisbaneYear(years?: string[]): boolean {
  const currentYear = currentBrisbaneYear();
  return !years || years.length === 0 || years.includes(currentYear);
}

export interface PlayerImageRecord {
  player: string;
  team: string | null;
  number: string | null;
  position: string | null;
  cached_head_image?: string | null;
  cached_body_image?: string | null;
  head_image: string | null;
  body_image: string | null;
  last_seen_match_date: string | null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function playerImageUrlOrNull(value: unknown): string | null {
  const url = textOrNull(value);
  if (!url) return null;
  const lowerUrl = url.toLowerCase();
  if (
    lowerUrl.includes("/resources/images/fallback/head-shot.png") ||
    lowerUrl.includes("/resources/images/fallback/body-shot.png")
  ) {
    return null;
  }
  return url;
}

function imageRecordSeenValue(row: PlayerImageRecord): string {
  return row.last_seen_match_date ?? "";
}

function dedupePlayerImageRows(rows: PlayerImageRecord[]): PlayerImageRecord[] {
  const seen = new Set<string>();
  return [...rows]
    .sort((left, right) => imageRecordSeenValue(right).localeCompare(imageRecordSeenValue(left)))
    .filter((row) => {
      if (!row.player || !(row.head_image || row.body_image || row.cached_head_image || row.cached_body_image)) {
        return false;
      }
      const key = [
        normalisePlayerAliasKey(row.player),
        normaliseTeamKey(row.team),
        row.head_image ?? row.cached_head_image ?? "",
        row.body_image ?? row.cached_body_image ?? "",
      ].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export interface BettingSummaryGame {
  round: number | null;
  matchDate: string;
  kickoffUtc: string | null;
  releaseAtUtc: string | null;
  matchCentreUrl: string | null;
  match: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamKey: string | null;
  awayTeamKey: string | null;
  matchKey: string;
  homeLogoUrl: string | null;
  awayLogoUrl: string | null;
  homeLastFive: string[];
  awayLastFive: string[];
}

export interface BettingTryscorerFormSummary {
  player: string;
  team: string | null;
  position?: string | null;
  gamesPlayed?: number;
  tries2026?: number;
  lastFive: number[];
  opponentLastFive?: number[];
  average: number;
  headImage?: string | null;
  bodyImage?: string | null;
  teamLogoUrl?: string | null;
}

export interface BettingPageSummary {
  id: string;
  year: number | null;
  games: BettingSummaryGame[];
  teamLogos: Record<string, string>;
  playerTeamsByName: Record<string, string>;
  tryscorerFormByPlayer: Record<string, BettingTryscorerFormSummary>;
  tryscorerLastFiveVsOpponentByMatch: Record<string, unknown>;
  tryscorerKickoffsByMatch: Record<string, string>;
  lineupPlayersByMatch: Record<string, unknown>;
  teamLastFiveByMatch: Record<string, string[]>;
  updatedAt: string | null;
}

export interface PlayerFantasySd5yRecord {
  player: string;
  primary_position: string | null;
  games: number;
  avg_fantasy: number | null;
  fantasy_sd: number | null;
  fantasy_cv: number | null;
  min_score: number | null;
  max_score: number | null;
}

export interface PositionFantasySd5yRecord {
  position: string;
  games: number;
  players: number;
  avg_fantasy: number | null;
  fantasy_sd: number | null;
  fantasy_cv: number | null;
}

export interface CasualtyWardRecord {
  player: string;
  team: string | null;
  position: string | null;
  injury: string | null;
  returnDate: string | null;
  games: number | null;
  averageFantasy: number | null;
  sourceUrl: string | null;
  scrapedAt: string | null;
}

export interface OriginChanceRecord {
  player: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface FantasyPlayerCardSummary {
  playerId: number | null;
  player: string;
  localName: string | null;
  team: string | null;
  position: string | null;
  weeklyChange: number | null;
  pricedAt: number | null;
  avg2026: number | null;
  last3: number | null;
  ppm: number | null;
  projection: number | null;
  value: number | null;
  breakeven: number | null;
  gamesPlayed: number | null;
  price: number | null;
  ownedBy: number | null;
  nextMajorByeRound: number | null;
  playsNextMajorBye: boolean | null;
  originChance: boolean | null;
  updatedAt: string | null;
}

export interface LineupsPageSummary {
  year: number;
  round: string;
  roundOptions: LineupRoundOption[];
  matches: LineupMatch[];
  matchStats: Record<string, LineupMatchStats>;
  teamLogos: Record<string, string>;
  tryscorerOdds: Record<string, LineupTryscorerOdds>;
  sportsbetOdds: Record<string, LineupSportsbetOdds>;
  casualtyWardOuts: Record<string, LineupCasualtyOut[]>;
  playerAverages: Record<string, Record<string, number>>;
  positionPpmBaselines: Record<string, number>;
  playerTryHistory: PlayerTryHistory;
  updatedAt: string | null;
}

export interface LineupsPageShellSummary {
  year: number;
  round: string;
  roundOptions: LineupRoundOption[];
  matches: LineupMatch[];
  teamLogos: Record<string, string>;
  sportsbetOdds: Record<string, LineupSportsbetOdds>;
  updatedAt: string | null;
}

export interface LineupsMatchDetailSummary {
  match: LineupMatch;
  matchStats: LineupMatchStats | null;
  tryscorerOdds: Record<string, LineupTryscorerOdds>;
  sportsbetOdds: Record<string, LineupSportsbetOdds>;
  casualtyWardOuts: Record<string, LineupCasualtyOut[]>;
  playerAverages: Record<string, Record<string, number>>;
  playerAverageSources: Record<string, Record<string, Record<string, number>>>;
  positionPpmBaselines: Record<string, number>;
  playerTryHistory: PlayerTryHistory;
}

export interface StatsinsiderTryChart {
  team: string;
  round: number;
  leftScored: number;
  middleScored: number;
  rightScored: number;
  leftConceded: number;
  middleConceded: number;
  rightConceded: number;
  leftScoredPct: number;
  middleScoredPct: number;
  rightScoredPct: number;
  leftConcededPct: number;
  middleConcededPct: number;
  rightConcededPct: number;
  runScored: number;
  kickScored: number;
  interceptScored: number;
  runConceded: number;
  kickConceded: number;
  interceptConceded: number;
  runScoredPct: number;
  kickScoredPct: number;
  interceptScoredPct: number;
  runConcededPct: number;
  kickConcededPct: number;
  interceptConcededPct: number;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normaliseTeamKey(value: unknown): string {
  return String(value ?? "")
    .replace(/-/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const NRL_TEAM_LOGO_ALIAS_GROUPS: string[][] = [
  ["brisbane broncos", "broncos"],
  ["canberra raiders", "raiders"],
  ["canterbury bankstown bulldogs", "canterbury bulldogs", "bulldogs"],
  ["cronulla sutherland sharks", "cronulla sharks", "sharks"],
  ["dolphins", "the dolphins"],
  ["gold coast titans", "titans"],
  ["manly warringah sea eagles", "manly sea eagles", "sea eagles", "manly"],
  ["melbourne storm", "storm"],
  ["newcastle knights", "knights"],
  ["new zealand warriors", "nz warriors", "warriors"],
  ["north queensland cowboys", "nth queensland cowboys", "north qld cowboys", "cowboys"],
  ["parramatta eels", "eels"],
  ["penrith panthers", "panthers"],
  ["south sydney rabbitohs", "rabbitohs", "souths"],
  ["st george illawarra dragons", "st george dragons", "st george", "dragons"],
  ["sydney roosters", "eastern suburbs roosters", "roosters"],
  ["wests tigers", "west tigers", "tigers"],
];

function teamLogoAliasKeys(value: unknown): string[] {
  const key = normaliseTeamKey(value);
  if (!key) return [];

  const group = NRL_TEAM_LOGO_ALIAS_GROUPS.find((aliases) =>
    aliases.some((alias) => normaliseTeamKey(alias) === key)
  );
  if (!group) return [key];

  return [...new Set(group.map((alias) => normaliseTeamKey(alias)).filter(Boolean))];
}

function normalisePlayerAliasKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function casualtyWardPlayerSearchNames(name: string): string[] {
  const names = new Set([name]);
  const key = normalisePlayerAliasKey(name);
  if (key === "apisai koroisau" || key === "api koroisau") {
    names.add("Apisai Koroisau");
    names.add("Api Koroisau");
  }
  return Array.from(names);
}

function relevantOutsTeamGroup(value: string | null | undefined): string | null {
  const key = normaliseTeamKey(value);
  if (!key) return null;
  const aliases: Array<[string, string[]]> = [
    ["broncos", ["broncos", "brisbane broncos"]],
    ["bulldogs", ["bulldogs", "canterbury bankstown bulldogs", "canterbury bulldogs"]],
    ["cowboys", ["cowboys", "north queensland cowboys"]],
    ["dragons", ["dragons", "st george illawarra dragons"]],
    ["dolphins", ["dolphins", "the dolphins"]],
    ["eels", ["eels", "parramatta eels"]],
    ["knights", ["knights", "newcastle knights"]],
    ["panthers", ["panthers", "penrith panthers"]],
    ["rabbitohs", ["rabbitohs", "south sydney rabbitohs", "souths"]],
    ["raiders", ["raiders", "canberra raiders"]],
    ["roosters", ["roosters", "sydney roosters"]],
    ["sea eagles", ["sea eagles", "manly sea eagles", "manly warringah sea eagles", "manly"]],
    ["sharks", ["sharks", "cronulla sharks", "cronulla sutherland sharks"]],
    ["storm", ["storm", "melbourne storm"]],
    ["tigers", ["tigers", "wests tigers"]],
    ["titans", ["titans", "gold coast titans"]],
    ["warriors", ["warriors", "new zealand warriors", "nz warriors"]],
  ];
  for (const [group, names] of aliases) {
    if (names.includes(key)) return group;
  }
  return key;
}

function isRelevantOutsTeamMatch(left: string | null | undefined, right: string | null | undefined): boolean {
  const leftGroup = relevantOutsTeamGroup(left);
  const rightGroup = relevantOutsTeamGroup(right);
  return Boolean(leftGroup && rightGroup && leftGroup === rightGroup);
}

function toNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function toNullableBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value !== 0;
  if (typeof value === "string" && value.trim()) {
    const normalised = value.trim().toLowerCase();
    if (["true", "t", "yes", "y", "1"].includes(normalised)) return true;
    if (["false", "f", "no", "n", "0"].includes(normalised)) return false;
  }
  return null;
}

function normalisePositionText(value: string | null | undefined): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function relevantOutsPositionGroup(value: string | null | undefined): string | null {
  const normalised = normalisePositionText(value);
  if (!normalised) return null;
  if (["fullback", "fb"].includes(normalised)) return "fullback";
  if (["wing", "winger", "w"].includes(normalised)) return "wing";
  if (["centre", "center", "ctr"].includes(normalised)) return "centre";
  if (["halfback", "five eighth", "five eighths", "5 8", "58", "half"].includes(normalised)) return "halves";
  if (["lock", "prop", "front row", "front rower"].includes(normalised)) return "middle";
  if (["2nd row", "second row", "second rower", "back row", "back rower"].includes(normalised)) return "second-row";
  if (["hooker", "dummy half"].includes(normalised)) return "hooker";
  return normalised;
}

function isRelevantOutsPositionMatch(left: string | null | undefined, right: string | null | undefined): boolean {
  const leftGroup = relevantOutsPositionGroup(left);
  const rightGroup = relevantOutsPositionGroup(right);
  return Boolean(leftGroup && rightGroup && leftGroup === rightGroup);
}

// ---------------------------------------------------------------------------
// Generic paginated fetch
// ---------------------------------------------------------------------------
interface FetchOptions {
  /** Filter by match_date year(s) — e.g. ["2025"] → gte 2025-01-01, lt 2026-01-01 */
  years?: string[];
  dateFrom?: string;
  dateTo?: string;
  /** Optional projection columns for Supabase select(...) */
  columns?: string;
  /** Stable ordering required when a result can span multiple range pages. */
  orderBy?: string[];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = (error as Error & { cause?: unknown }).cause;
    const causeMessage = cause instanceof Error ? `: ${cause.message}` : "";
    return `${error.message}${causeMessage}`;
  }
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message?: unknown }).message ?? "");
  }
  return String(error);
}

function isTransientSupabaseFetchError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return (
    message.includes("fetch failed") ||
    message.includes("networkerror") ||
    message.includes("econnreset") ||
    message.includes("etimedout") ||
    message.includes("socket hang up") ||
    message.includes("terminated") ||
    message.includes("und_err")
  );
}

function isStatementTimeoutError(error: unknown): boolean {
  return errorMessage(error).toLowerCase().includes("statement timeout");
}

interface SupabasePageResult {
  data: unknown;
  error: { message: string } | null;
}

async function fetchSupabasePage<T extends SupabasePageResult>(
  label: string,
  request: () => PromiseLike<T>
): Promise<T> {
  for (let attempt = 0; attempt <= SUPABASE_FETCH_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      const result = await request();
      if (!result.error || !isTransientSupabaseFetchError(result.error)) {
        return result;
      }
      if (attempt >= SUPABASE_FETCH_RETRY_DELAYS_MS.length) {
        return result;
      }
      console.warn(`${label} failed; retrying.`, result.error);
    } catch (error) {
      if (!isTransientSupabaseFetchError(error) || attempt >= SUPABASE_FETCH_RETRY_DELAYS_MS.length) {
        throw error;
      }
      console.warn(`${label} failed; retrying.`, error);
    }

    await sleep(SUPABASE_FETCH_RETRY_DELAYS_MS[attempt]);
  }

  throw new Error(`${label}: exhausted retries`);
}

async function fetchAllRowsFromSchema<T extends Record<string, unknown>>(
  schema: string,
  table: string
): Promise<T[]> {
  const supabase = createServerSupabaseClient(schema);
  const allRows: T[] = [];
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    const { data, error } = await fetchSupabasePage(`Supabase fetch ${schema}.${table}`, () =>
      supabase.from(table).select("*").range(start, end)
    );

    if (error) throw new Error(`Supabase fetch ${schema}.${table}: ${error.message}`);
    const rows = (data ?? []) as unknown as T[];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

async function fetchAllRows<T extends Record<string, unknown>>(
  table: string,
  options?: FetchOptions
): Promise<T[]> {
  const supabase = createServerSupabaseClient();
  const allRows: T[] = [];
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    let query = supabase.from(table).select(options?.columns ?? "*");

    if (options?.dateFrom || options?.dateTo) {
      if (options.dateFrom) query = query.gte("match_date", options.dateFrom);
      if (options.dateTo) query = query.lt("match_date", options.dateTo);
    } else if (options?.years && options.years.length > 0) {
      const sorted = [...options.years].sort();
      const minYear = parseInt(sorted[0], 10);
      const maxYear = parseInt(sorted[sorted.length - 1], 10);
      query = query
        .gte("match_date", `${minYear}-01-01`)
        .lt("match_date", `${maxYear + 1}-01-01`);
    }

    for (const column of options?.orderBy ?? []) {
      query = query.order(column, { ascending: true });
    }

    const { data, error } = await fetchSupabasePage(`Supabase fetch ${table}`, () =>
      query.range(start, end)
    );

    if (error) throw new Error(`Supabase fetch ${table}: ${error.message}`);
    const rows = (data ?? []) as unknown as T[];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

async function fetchPlayerStatsRowsForPlayerFromSupabase(
  playerName: string,
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<Record<string, unknown>[]> {
  const supabase = createServerSupabaseClient();
  const allRows: Record<string, unknown>[] = [];
  let start = 0;
  const table = playerStatsTable(competition);

  while (true) {
    const end = start + PAGE_SIZE - 1;
    let query = supabase
      .from(table)
      .select("*")
      .eq("player", playerName);

    if (years && years.length > 0) {
      const sorted = [...years].sort();
      const minYear = parseInt(sorted[0], 10);
      const maxYear = parseInt(sorted[sorted.length - 1], 10);
      query = query
        .gte("match_date", `${minYear}-01-01`)
        .lt("match_date", `${maxYear + 1}-01-01`);
    }

    const { data, error } = await query.range(start, end);

    if (error) throw new Error(`Supabase fetch ${table} for player ${playerName}: ${error.message}`);
    const rows = (data ?? []) as Record<string, unknown>[];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

async function fetchPlayerStatsRowsForPlayerSurnameFromSupabase(
  surname: string,
  years?: string[]
): Promise<Record<string, unknown>[]> {
  const trimmedSurname = surname.trim();
  if (!trimmedSurname) return [];

  const supabase = createServerSupabaseClient();
  const allRows: Record<string, unknown>[] = [];
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    let query = supabase
      .from("player_stats")
      .select("*")
      .ilike("player", `% ${trimmedSurname}`);

    if (years && years.length > 0) {
      const sorted = [...years].sort();
      const minYear = parseInt(sorted[0], 10);
      const maxYear = parseInt(sorted[sorted.length - 1], 10);
      query = query
        .gte("match_date", `${minYear}-01-01`)
        .lt("match_date", `${maxYear + 1}-01-01`);
    }

    const { data, error } = await query.range(start, end);

    if (error) throw new Error(`Supabase fetch player_stats for surname ${trimmedSurname}: ${error.message}`);
    const rows = (data ?? []) as Record<string, unknown>[];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}


async function fetchTeammateLookupRowsFromSupabaseRaw(
  years?: string[]
): Promise<Record<string, unknown>[]> {
  const supabase = createServerSupabaseClient();
  const allRows: Record<string, unknown>[] = [];
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    let query = supabase
      .from("player_stats")
      .select("player,team,position,match_date,round,total_points,mins_played");

    if (years && years.length > 0) {
      const sorted = [...years].sort();
      const minYear = parseInt(sorted[0], 10);
      const maxYear = parseInt(sorted[sorted.length - 1], 10);
      query = query
        .gte("match_date", `${minYear}-01-01`)
        .lt("match_date", `${maxYear + 1}-01-01`);
    }

    const { data, error } = await query.range(start, end);

    if (error) throw new Error(`Supabase fetch player_stats teammate lookup: ${error.message}`);
    const rows = (data ?? []) as Record<string, unknown>[];
    if (rows.length === 0) break;
    allRows.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

// ---------------------------------------------------------------------------
// Round helpers (mirrors Python json_to_csv.py _round_to_sort / _round_to_label)
// ---------------------------------------------------------------------------
function roundToSort(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const s = String(raw);
  for (const [key, value] of Object.entries(FINALS_MAP)) {
    if (s.toLowerCase().includes(key.toLowerCase())) return value;
  }
  const m = s.match(/(\d+)/);
  if (m) return parseInt(m[1], 10);
  // Tournament knockouts (e.g. World Cup) have no round number.
  const knockout = tournamentKnockoutRound(s);
  return knockout ? knockout.sort : null;
}

function tournamentKnockoutRound(value: string): { sort: number; label: string } | null {
  const s = value.trim().toLowerCase();
  if (/quarter/.test(s)) return { sort: 29, label: "QF" };
  if (/semi/.test(s)) return { sort: 30, label: "SF" };
  if (/^(the )?final$/.test(s)) return { sort: 31, label: "F" };
  return null;
}

function roundToLabel(raw: string | null | undefined): string {
  if (raw == null) return "";
  const s = String(raw);
  for (const [key, value] of Object.entries(FINALS_LABEL_MAP)) {
    if (s.toLowerCase().includes(key.toLowerCase())) return value;
  }
  const m = s.match(/(\d+)/);
  return m ? m[1] : tournamentKnockoutRound(s)?.label ?? s;
}

// ---------------------------------------------------------------------------
// Fantasy/local name matching helpers (mirrors client logic)
// ---------------------------------------------------------------------------
function normaliseNameForMatch(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

function parseNameForMatch(value: string): { first: string; last: string } {
  const parts = normaliseNameForMatch(value).split(" ").filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  return {
    first: parts[0],
    last: parts[parts.length - 1],
  };
}

function findLocalPlayerAliasesForFantasyName(
  fantasyName: string,
  localNames: string[]
): string[] {
  if (!fantasyName || localNames.length === 0) return [];

  const aliases = new Set<string>();
  const exactMap = new Map(localNames.map((name) => [normaliseNameForMatch(name), name]));
  const exact = exactMap.get(normaliseNameForMatch(fantasyName));
  if (exact) aliases.add(exact);

  const target = parseNameForMatch(fantasyName);
  if (!target.first || !target.last) return Array.from(aliases);

  const candidates = localNames.filter((name) => {
    const parsed = parseNameForMatch(name);
    return parsed.last && parsed.last === target.last;
  });
  const prefixMatches = candidates.filter((name) => {
    const parsed = parseNameForMatch(name);
    return parsed.first.startsWith(target.first) || target.first.startsWith(parsed.first);
  });
  for (const name of prefixMatches) aliases.add(name);

  if (aliases.size === 0) {
    const initialMatches = candidates.filter((name) => {
      const parsed = parseNameForMatch(name);
      return parsed.first[0] && parsed.first[0] === target.first[0];
    });
    if (initialMatches.length === 1) aliases.add(initialMatches[0]);
  }

  return Array.from(aliases);
}

function dedupePlayerStatRows(rows: PlayerStat[]): PlayerStat[] {
  const seen = new Set<string>();
  const deduped: PlayerStat[] = [];
  for (const row of rows) {
    const key = [
      normaliseNameForMatch(row.Name ?? ""),
      row.Year ?? "",
      row.Round ?? "",
      row.match_date ?? "",
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(row);
  }
  return deduped;
}

// ---------------------------------------------------------------------------
// Time "MM:SS" → float minutes
// ---------------------------------------------------------------------------
function timeToFloat(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === "number") return val;
  const s = String(val);
  if (!s || s === "0") return 0;
  const parts = s.split(":");
  if (parts.length === 2) {
    const mins = parseInt(parts[0], 10);
    const secs = parseInt(parts[1], 10);
    if (!isNaN(mins) && !isNaN(secs)) return mins + secs / 60;
  }
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

// ---------------------------------------------------------------------------
// Strip suffix helpers
// ---------------------------------------------------------------------------
function stripSuffix(val: unknown, suffix: string): string {
  if (val == null) return "0";
  const s = String(val);
  return s.endsWith(suffix) ? s.slice(0, -suffix.length) : s;
}

function toNum(val: unknown): number {
  if (val == null) return 0;
  if (typeof val === "number") return val;
  const s = String(val).replace("-", "0").replace(",", "");
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function toNullableOdds(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return value > 1 ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return null;
    return parsed > 1 ? parsed : null;
  }
  return null;
}

function toNullableFinite(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function toNullableProbability(value: unknown): number | null {
  const numeric = toNullableFinite(value);
  if (numeric == null || numeric < 0) return null;
  if (numeric <= 1) return numeric;
  if (numeric <= 100) return numeric / 100;
  return null;
}

function toIsoDate(value: unknown): string {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return "";
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  return "";
}

function normaliseLookupKey(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function teamJoinKey(value: unknown): string {
  const normalized = normaliseLookupKey(value);
  if (!normalized) return "";
  const parts = normalized.split(" ").filter(Boolean);
  return parts[parts.length - 1] ?? "";
}

function matchKey(value: unknown): string {
  const raw = String(value ?? "").trim();
  if (!raw) return "";

  const split = raw.split(/\s+v(?:s)?\.?\s+/i).map((part) => part.trim()).filter(Boolean);
  if (split.length >= 2) {
    const [teamA, teamB] = [teamJoinKey(split[0]), teamJoinKey(split[1])].sort();
    return `${teamA}|${teamB}`;
  }

  return teamJoinKey(raw);
}

function normalCdf(z: number): number {
  // Abramowitz and Stegun approximation for Phi(z).
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * x);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erfApprox = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-(x * x));
  return 0.5 * (1 + sign * erfApprox);
}

function normalInvProbability(p: number): number {
  if (!(p > 0 && p < 1)) return Number.NaN;
  let lo = -8;
  let hi = 8;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < p) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

interface PredictionModelRow extends Record<string, unknown> {
  url?: unknown;
  match_date?: unknown;
  match?: unknown;
  team?: unknown;
  win_prob?: unknown;
  pred_margin?: unknown;
  pred_margin_model?: unknown;
  pred_margin_pre_manual?: unknown;
  pred_total?: unknown;
  lineup_context?: unknown;
  updated_at?: unknown;
}

interface TotalPredictionRow extends Record<string, unknown> {
  match_date?: unknown;
  date?: unknown;
  Date?: unknown;
  match?: unknown;
  Match?: unknown;
  home?: unknown;
  Home?: unknown;
  home_team?: unknown;
  away?: unknown;
  Away?: unknown;
  away_team?: unknown;
  pred_total?: unknown;
  predicted_total?: unknown;
  total_prediction?: unknown;
  model_total?: unknown;
  predicted_points?: unknown;
  total_points?: unknown;
  total?: unknown;
  updated_at?: unknown;
}

interface TryscorerPredictionRow extends Record<string, unknown> {
  match_date?: unknown;
  match?: unknown;
  player?: unknown;
  anytime_prob?: unknown;
  updated_at?: unknown;
}

interface TryscorerPredictionRow extends Record<string, unknown> {
  match_date?: unknown;
  match?: unknown;
  player?: unknown;
  anytime_prob?: unknown;
  updated_at?: unknown;
}

interface MarginOverrideRow extends Record<string, unknown> {
  url?: unknown;
  margin_override_points?: unknown;
}

interface PredictionLookupEntry {
  winProb: number | null;
  predMargin: number | null;
  predTotal: number | null;
  updatedAtMs: number;
}

interface PredictionLookupMaps {
  byDateTeam: Map<string, PredictionLookupEntry>;
  byDateMatchTeam: Map<string, PredictionLookupEntry>;
  byDateMatch: Map<string, PredictionLookupEntry>;
}

interface TotalPredictionEntry {
  predTotal: number | null;
  updatedAtMs: number;
}

interface TotalPredictionLookupMaps {
  byDateMatch: Map<string, TotalPredictionEntry>;
}

interface TryscorerPredictionEntry {
  anytimeProb: number | null;
  updatedAtMs: number;
}

interface TryscorerPredictionLookupMaps {
  byDatePlayer: Map<string, TryscorerPredictionEntry>;
  byDateMatchPlayer: Map<string, TryscorerPredictionEntry>;
}

function predictionHomeTeam(raw: PredictionModelRow): string | null {
  const match = typeof raw.match === "string" ? raw.match : "";
  const parts = match.split(/\s+v(?:s)?\.?\s+/i);
  if (parts.length !== 2) return null;
  return teamJoinKey(parts[0]);
}

function predictionAwayTeam(raw: PredictionModelRow): string | null {
  const match = typeof raw.match === "string" ? raw.match : "";
  const parts = match.split(/\s+v(?:s)?\.?\s+/i);
  if (parts.length !== 2) return null;
  return teamJoinKey(parts[1]);
}

function toUpdatedAtMs(value: unknown): number {
  if (typeof value !== "string") return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function choosePredictionEntry(
  existing: PredictionLookupEntry | undefined,
  next: PredictionLookupEntry
): PredictionLookupEntry {
  if (!existing) return next;
  if (next.updatedAtMs > existing.updatedAtMs) return next;
  if (next.updatedAtMs < existing.updatedAtMs) return existing;
  const existingCompleteness = Number(existing.winProb != null) + Number(existing.predMargin != null) + Number(existing.predTotal != null);
  const nextCompleteness = Number(next.winProb != null) + Number(next.predMargin != null) + Number(next.predTotal != null);
  return nextCompleteness >= existingCompleteness ? next : existing;
}

function chooseTotalPredictionEntry(
  existing: TotalPredictionEntry | undefined,
  next: TotalPredictionEntry
): TotalPredictionEntry {
  if (!existing) return next;
  if (next.updatedAtMs > existing.updatedAtMs) return next;
  if (next.updatedAtMs < existing.updatedAtMs) return existing;
  return next.predTotal != null ? next : existing;
}

function chooseTryscorerPredictionEntry(
  existing: TryscorerPredictionEntry | undefined,
  next: TryscorerPredictionEntry
): TryscorerPredictionEntry {
  if (!existing) return next;
  if (next.updatedAtMs > existing.updatedAtMs) return next;
  if (next.updatedAtMs < existing.updatedAtMs) return existing;
  const existingCompleteness = Number(existing.anytimeProb != null);
  const nextCompleteness = Number(next.anytimeProb != null);
  return nextCompleteness >= existingCompleteness ? next : existing;
}

function tryscorerPlayerLookupKeys(value: unknown): string[] {
  const raw = String(value ?? "").trim();
  if (!raw) return [];

  const out = new Set<string>();
  const add = (candidate: string) => {
    const key = normaliseLookupKey(candidate);
    if (!key) return;
    out.add(key);

    for (const aliasGroup of NRL_TEAM_LOGO_ALIAS_GROUPS) {
      for (const alias of aliasGroup) {
        const aliasKey = normaliseLookupKey(alias);
        if (!aliasKey || !key.endsWith(` ${aliasKey}`)) continue;
        const withoutTeam = key.slice(0, -aliasKey.length).trim();
        if (withoutTeam) out.add(withoutTeam);
      }
    }
  };

  add(raw);
  add(raw.replace(/\([^)]*\)/g, " "));
  add(raw.replace(/\[[^\]]*\]/g, " "));

  return [...out];
}

function buildOverrideLookup(rows: MarginOverrideRow[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const raw of rows) {
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!url) continue;
    const adjustment = toNullableFinite(raw.margin_override_points);
    out.set(url, adjustment ?? 0);
  }
  return out;
}

function inferPredictionSigma(rows: PredictionModelRow[]): number {
  const sigmaValues: number[] = [];
  for (const raw of rows) {
    const predMargin = toNullableFinite(raw.pred_margin_model ?? raw.pred_margin);
    const winProb = toNullableProbability(raw.win_prob);
    if (predMargin == null || winProb == null || Math.abs(predMargin) < 0.25) continue;
    const z = normalInvProbability(winProb);
    if (!Number.isFinite(z) || Math.abs(z) < 0.05) continue;
    const sigma = Math.abs(predMargin / z);
    if (Number.isFinite(sigma) && sigma >= 5 && sigma <= 40) {
      sigmaValues.push(sigma);
    }
  }
  if (sigmaValues.length === 0) return FALLBACK_LINE_MARGIN_SIGMA;
  sigmaValues.sort((a, b) => a - b);
  const mid = Math.floor(sigmaValues.length / 2);
  return sigmaValues.length % 2 === 1
    ? sigmaValues[mid]
    : (sigmaValues[mid - 1] + sigmaValues[mid]) / 2;
}

function effectivePredictionMargin(raw: PredictionModelRow, overrides: Map<string, number>): number | null {
  const predMargin = toNullableFinite(raw.pred_margin);
  const preManual = toNullableFinite(raw.pred_margin_pre_manual);
  const url = typeof raw.url === "string" ? raw.url.trim() : "";
  const override = url ? overrides.get(url) : undefined;

  if (preManual == null || override == null || Math.abs(override) < 1e-9) {
    return predMargin;
  }

  const teamKey = teamJoinKey(raw.team);
  const homeKey = predictionHomeTeam(raw);
  if (!teamKey || !homeKey) return predMargin;

  const signedOverride = teamKey === homeKey ? override : -override;
  return preManual + signedOverride;
}

function modelPredictionMargin(raw: PredictionModelRow, overrides: Map<string, number>): number | null {
  return toNullableFinite(raw.pred_margin_model) ?? effectivePredictionMargin(raw, overrides);
}

function buildPredictionLookup(rows: PredictionModelRow[], overrideRows: MarginOverrideRow[] = []): PredictionLookupMaps {
  const byDateTeam = new Map<string, PredictionLookupEntry>();
  const byDateMatchTeam = new Map<string, PredictionLookupEntry>();
  const byDateMatch = new Map<string, PredictionLookupEntry>();
  const overrides = buildOverrideLookup(overrideRows);
  const marginSigma = inferPredictionSigma(rows);

  for (const raw of rows) {
    const date = toIsoDate(raw.match_date);
    const teamKey = teamJoinKey(raw.team);
    if (!date || !teamKey) continue;

    const predMargin = modelPredictionMargin(raw, overrides);
    const entry: PredictionLookupEntry = {
      winProb: predMargin == null ? toNullableProbability(raw.win_prob) : normalCdf(predMargin / marginSigma),
      predMargin,
      predTotal: toNullableFinite(raw.pred_total),
      updatedAtMs: toUpdatedAtMs(raw.updated_at),
    };

    const dateTeamKey = `${date}|${teamKey}`;
    byDateTeam.set(dateTeamKey, choosePredictionEntry(byDateTeam.get(dateTeamKey), entry));

    const normalizedMatchKey = matchKey(raw.match);
    if (!normalizedMatchKey) continue;

    const dateMatchKey = `${date}|${normalizedMatchKey}`;
    byDateMatch.set(dateMatchKey, choosePredictionEntry(byDateMatch.get(dateMatchKey), entry));

    const dateMatchTeamKey = `${date}|${normalizedMatchKey}|${teamKey}`;
    byDateMatchTeam.set(
      dateMatchTeamKey,
      choosePredictionEntry(byDateMatchTeam.get(dateMatchTeamKey), entry)
    );
  }

  return { byDateTeam, byDateMatchTeam, byDateMatch };
}

function totalPredictionMatchKey(raw: TotalPredictionRow): string {
  const direct = matchKey(raw.match ?? raw.Match);
  if (direct) return direct;

  const home = raw.home ?? raw.Home ?? raw.home_team;
  const away = raw.away ?? raw.Away ?? raw.away_team;
  const homeKey = teamJoinKey(home);
  const awayKey = teamJoinKey(away);
  if (!homeKey || !awayKey) return "";

  return [homeKey, awayKey].sort().join("|");
}

function totalPredictionValue(raw: TotalPredictionRow): number | null {
  return toNullableFinite(
    raw.pred_total ??
      raw.predicted_total ??
      raw.total_prediction ??
      raw.model_total ??
      raw.predicted_points ??
      raw.total_points ??
      raw.total
  );
}

function buildTotalPredictionLookup(rows: TotalPredictionRow[]): TotalPredictionLookupMaps {
  const byDateMatch = new Map<string, TotalPredictionEntry>();

  for (const raw of rows) {
    const date = toIsoDate(raw.match_date ?? raw.date ?? raw.Date);
    const normalizedMatchKey = totalPredictionMatchKey(raw);
    if (!date || !normalizedMatchKey) continue;

    const entry: TotalPredictionEntry = {
      predTotal: totalPredictionValue(raw),
      updatedAtMs: toUpdatedAtMs(raw.updated_at),
    };
    const dateMatchKey = `${date}|${normalizedMatchKey}`;
    byDateMatch.set(dateMatchKey, chooseTotalPredictionEntry(byDateMatch.get(dateMatchKey), entry));
  }

  return { byDateMatch };
}

function buildTryscorerPredictionLookup(rows: TryscorerPredictionRow[]): TryscorerPredictionLookupMaps {
  const byDatePlayer = new Map<string, TryscorerPredictionEntry>();
  const byDateMatchPlayer = new Map<string, TryscorerPredictionEntry>();

  for (const raw of rows) {
    const date = toIsoDate(raw.match_date);
    const playerKeys = tryscorerPlayerLookupKeys(raw.player);
    if (!date || playerKeys.length === 0) continue;

    const entry: TryscorerPredictionEntry = {
      anytimeProb: toNullableProbability(raw.anytime_prob),
      updatedAtMs: toUpdatedAtMs(raw.updated_at),
    };

    for (const playerKey of playerKeys) {
      const datePlayerKey = `${date}|${playerKey}`;
      byDatePlayer.set(datePlayerKey, chooseTryscorerPredictionEntry(byDatePlayer.get(datePlayerKey), entry));
    }

    const normalizedMatchKey = matchKey(raw.match);
    if (!normalizedMatchKey) continue;

    for (const playerKey of playerKeys) {
      const dateMatchPlayerKey = `${date}|${normalizedMatchKey}|${playerKey}`;
      byDateMatchPlayer.set(
        dateMatchPlayerKey,
        chooseTryscorerPredictionEntry(byDateMatchPlayer.get(dateMatchPlayerKey), entry)
      );
    }
  }

  return { byDatePlayer, byDateMatchPlayer };
}

function findPredictionForOddsRow(
  row: BettingOddsRow,
  lookup: PredictionLookupMaps
): PredictionLookupEntry | null {
  const date = toIsoDate(row.date);
  const teamKey = teamJoinKey(row.result);
  if (!date || !teamKey) return null;

  const normalizedMatchKey = matchKey(row.match);
  if (normalizedMatchKey) {
    const byMatch = lookup.byDateMatchTeam.get(`${date}|${normalizedMatchKey}|${teamKey}`);
    if (byMatch) return byMatch;
  }

  return lookup.byDateTeam.get(`${date}|${teamKey}`) ?? null;
}

function findPredictionForTotalOddsRow(
  row: BettingOddsRow,
  lookup: TotalPredictionLookupMaps
): TotalPredictionEntry | null {
  const date = toIsoDate(row.date);
  const normalizedMatchKey = matchKey(row.match);
  if (!date || !normalizedMatchKey) return null;

  return lookup.byDateMatch.get(`${date}|${normalizedMatchKey}`) ?? null;
}

function findTryscorerPredictionForOddsRow(
  row: BettingOddsRow,
  lookup: TryscorerPredictionLookupMaps
): TryscorerPredictionEntry | null {
  const date = toIsoDate(row.date);
  const playerKeys = tryscorerPlayerLookupKeys(row.result);
  if (!date || playerKeys.length === 0) return null;

  const normalizedMatchKey = matchKey(row.match);
  if (normalizedMatchKey) {
    for (const playerKey of playerKeys) {
      const byMatch = lookup.byDateMatchPlayer.get(`${date}|${normalizedMatchKey}|${playerKey}`);
      if (byMatch) return byMatch;
    }
  }

  for (const playerKey of playerKeys) {
    const byDate = lookup.byDatePlayer.get(`${date}|${playerKey}`);
    if (byDate) return byDate;
  }

  return null;
}

function applyPredictionModelToRow(row: BettingOddsRow, lookup: PredictionLookupMaps): BettingOddsRow {
  if (row.market !== "H2H") return row;

  const prediction = findPredictionForOddsRow(row, lookup);
  if (!prediction) {
    return {
      ...row,
      model: null,
    };
  }

  return {
    ...row,
    model: prediction.winProb == null ? null : prediction.winProb * 100,
  };
}

function applyTotalPredictionModelToRow(
  row: BettingOddsRow,
  lookup: TotalPredictionLookupMaps
): BettingOddsRow {
  if (row.market !== "Total") return row;

  const prediction = findPredictionForTotalOddsRow(row, lookup);
  const result = row.result.trim().toLowerCase();
  if (!prediction || prediction.predTotal == null || row.value == null) {
    return {
      ...row,
      model: null,
    };
  }

  const probability = result.startsWith("over")
    ? normalCdf((prediction.predTotal - row.value) / FALLBACK_TOTAL_POINTS_SIGMA)
    : result.startsWith("under")
      ? normalCdf((row.value - prediction.predTotal) / FALLBACK_TOTAL_POINTS_SIGMA)
      : null;

  return {
    ...row,
    model: probability == null ? null : probability * 100,
  };
}

function applyTryscorerPredictionModelToRow(
  row: BettingOddsRow,
  lookup: TryscorerPredictionLookupMaps
): BettingOddsRow {
  if (row.market !== "Tryscorer") return row;

  const prediction = findTryscorerPredictionForOddsRow(row, lookup);
  if (!prediction) {
    return {
      ...row,
      model: null,
    };
  }

  const targetTries = Math.max(1, Math.round(row.value ?? 1));
  const probability = targetTries <= 1 ? prediction.anytimeProb : null;

  return {
    ...row,
    model: probability == null ? null : probability * 100,
  };
}

function mapBettingMarket(table: BettingOddsTable, rawMarket: unknown): BettingMarket {
  if (typeof rawMarket === "string") {
    const normalized = rawMarket.trim().toLowerCase();
    if (normalized === "line") return "Line";
    if (normalized === "margin") return "Margin";
    if (normalized === "total") return "Total";
    if (normalized === "tryscorer" || normalized === "try scorer") return "Tryscorer";
    if (normalized === "h2h") return "H2H";
  }
  if (table === "NRL Line Odds") return "Line";
  if (table === "NRL Margin Odds") return "Margin";
  if (table === "NRL Total Odds") return "Total";
  if (table === "NRL Tryscorers") return "Tryscorer";
  if (table === "Rugby League Internationals Line Odds") return "Line";
  if (table === "Rugby League Internationals Total Odds") return "Total";
  return "H2H";
}

function createEmptyBettingBookieFields(): Record<BettingBookie, number | null> {
  return {
    Sportsbet: null,
    Pointsbet: null,
    Unibet: null,
    Palmerbet: null,
    Betright: null,
  };
}

function computeBestBookieFromRow(
  row: Pick<BettingOddsRow, BettingBookie | "bestBookie" | "bestPrice">
): Pick<BettingOddsRow, "bestBookie" | "bestPrice"> {
  let bestBookie: BettingBookie | null = null;
  let bestPrice: number | null = null;

  for (const bookie of BETTING_BOOKIE_COLUMNS) {
    const price = row[bookie];
    if (price == null) continue;
    if (bestPrice == null || price > bestPrice) {
      bestBookie = bookie;
      bestPrice = price;
    }
  }

  return {
    bestBookie: bestBookie ?? row.bestBookie,
    bestPrice: bestPrice ?? row.bestPrice,
  };
}

function isValidBettingOddsRow(row: BettingOddsRow): boolean {
  if (!row.date || !row.match || !row.result) return false;
  if (row.market !== "Tryscorer") return true;
  if (!/[A-Za-z]/.test(row.result)) return false;
  if (row.value == null) return true;
  return Number.isInteger(row.value) && row.value >= 1 && row.value <= 3;
}

function mapLegacyBettingRow(table: BettingOddsTable, raw: Record<string, unknown>): BettingOddsRow {
  const row: BettingOddsRow = {
    table,
    market: mapBettingMarket(table, raw.Market),
    date: toIsoDate(raw.Date),
    match: typeof raw.Match === "string" ? raw.Match : "",
    result: typeof raw.Result === "string" ? raw.Result : "",
    value: table === "NRL Margin Odds" ? null : toNullableFinite(raw.Value),
    model: toNullableFinite(raw.Model),
    bestBookie: typeof raw["Best Bookie"] === "string" ? raw["Best Bookie"] : null,
    bestPrice: toNullableOdds(raw["Best Price"]),
    marketPercentage: toNullableFinite(raw["Market %"]),
    Sportsbet: toNullableOdds(raw.Sportsbet),
    Pointsbet: toNullableOdds(raw.Pointsbet),
    Unibet: toNullableOdds(raw.Unibet),
    Palmerbet: toNullableOdds(raw.Palmerbet),
    Betright: toNullableOdds(raw.Betright),
    Betr: toNullableOdds(raw.Betr),
  };

  return {
    ...row,
    ...computeBestBookieFromRow(row),
  };
}

function hasBookSpecificOddsColumns(raw: Record<string, unknown>): boolean {
  return BETTING_BOOKIE_COLUMNS.some(
    (bookie) => `${bookie}_odds` in raw || `${bookie}_line` in raw
  );
}

function mapBookSpecificBettingRows(
  table: BettingOddsTable,
  raw: Record<string, unknown>
): BettingOddsRow[] {
  const market = mapBettingMarket(table, raw.Market);
  const date = toIsoDate(raw.Date);
  const match = typeof raw.Match === "string" ? raw.Match : "";
  const result = typeof raw.Result === "string" ? raw.Result : "";
  const model = toNullableFinite(raw.Model);

  return BETTING_BOOKIE_COLUMNS.flatMap((bookie) => {
    const price = toNullableOdds(raw[`${bookie}_odds`]);
    const value = toNullableFinite(raw[`${bookie}_line`]);
    if (price == null || value == null) return [];

    return [{
      table,
      market,
      date,
      match,
      result,
      value,
      model,
      bestBookie: bookie,
      bestPrice: price,
      marketPercentage: null,
      ...createEmptyBettingBookieFields(),
      [bookie]: price,
      Betr: null,
    }];
  });
}

function mapBettingRows(table: BettingOddsTable, raw: Record<string, unknown>): BettingOddsRow[] {
  const market = mapBettingMarket(table, raw.Market);
  if ((market === "Line" || market === "Total") && hasBookSpecificOddsColumns(raw)) {
    return mapBookSpecificBettingRows(table, raw);
  }

  return [mapLegacyBettingRow(table, raw)];
}

function isBettingOddsTable(value: unknown): value is BettingOddsTable {
  return value === "NRL Odds" ||
    value === "NRL Line Odds" ||
    value === "NRL Margin Odds" ||
    value === "NRL Total Odds" ||
    value === "NRL Tryscorers" ||
    value === "Rugby League Internationals Odds" ||
    value === "Rugby League Internationals Line Odds" ||
    value === "Rugby League Internationals Total Odds";
}

function tableForBettingMarket(market: BettingMarket): BettingOddsTable {
  if (market === "Line") return "NRL Line Odds";
  if (market === "Margin") return "NRL Margin Odds";
  if (market === "Total") return "NRL Total Odds";
  if (market === "Tryscorer") return "NRL Tryscorers";
  return "NRL Odds";
}

function mapBettingSnapshotRow(raw: unknown, fallbackMarket: BettingMarket): BettingOddsRow | null {
  const row = asRecord(raw);
  const table = isBettingOddsTable(row.table) ? row.table : tableForBettingMarket(fallbackMarket);
  const market = mapBettingMarket(table, row.market ?? row.Market);
  const mapped: BettingOddsRow = {
    table,
    market,
    date: toIsoDate(row.date ?? row.Date),
    match: toNullableString(row.match ?? row.Match) ?? "",
    result: toNullableString(row.result ?? row.Result) ?? "",
    value: market === "Margin" ? null : toNullableFinite(row.value ?? row.Value),
    model: toNullableFinite(row.model ?? row.Model),
    bestBookie: toNullableString(row.bestBookie ?? row.best_bookie ?? row["Best Bookie"]),
    bestPrice: toNullableOdds(row.bestPrice ?? row.best_price ?? row["Best Price"]),
    marketPercentage: toNullableFinite(row.marketPercentage ?? row.market_percentage ?? row["Market %"]),
    Sportsbet: toNullableOdds(row.Sportsbet ?? row.sportsbet),
    Pointsbet: toNullableOdds(row.Pointsbet ?? row.pointsbet),
    Unibet: toNullableOdds(row.Unibet ?? row.unibet),
    Palmerbet: toNullableOdds(row.Palmerbet ?? row.palmerbet),
    Betright: toNullableOdds(row.Betright ?? row.betright),
    Betr: toNullableOdds(row.Betr ?? row.betr),
  };

  if (!mapped.date || !mapped.match || !mapped.result) return null;
  return {
    ...mapped,
    ...computeBestBookieFromRow(mapped),
  };
}

function mapBettingSnapshotRows(raw: unknown, market: BettingMarket): BettingOddsRow[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((row) => {
      const record = asRecord(row);
      const table = isBettingOddsTable(record.table) ? record.table : tableForBettingMarket(market);
      const mappedMarket = mapBettingMarket(table, record.market ?? record.Market);
      if ((mappedMarket === "Line" || mappedMarket === "Total") && hasBookSpecificOddsColumns(record)) {
        return mapBookSpecificBettingRows(table, record).filter((mapped) => mapped.date && mapped.match && mapped.result);
      }
      const mapped = mapBettingSnapshotRow(record, market);
      return mapped ? [mapped] : [];
    })
    .filter(isValidBettingOddsRow)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.match !== b.match) return a.match.localeCompare(b.match);
      return a.result.localeCompare(b.result);
    });
}

// ---------------------------------------------------------------------------
// Rename columns on a raw row
// ---------------------------------------------------------------------------
function renameRow(
  raw: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    const renamed = COLUMN_RENAME_MAP[key] ?? key;
    out[renamed] = value;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Clean a single player stat row (type conversions matching Python pipeline)
// ---------------------------------------------------------------------------
function cleanPlayerRow(row: Record<string, unknown>): Record<string, unknown> {
  // Replace dashes with 0
  for (const [k, v] of Object.entries(row)) {
    if (v === "-") row[k] = "0";
  }

  // Strip suffixes
  row["Tackle Efficiency"] = stripSuffix(row["Tackle Efficiency"], "%");
  row["Average Play The Ball Speed"] = stripSuffix(
    row["Average Play The Ball Speed"],
    "s"
  );

  // Time columns → float
  row["Mins Played"] = timeToFloat(row["Mins Played"]);
  row["Stint One"] = timeToFloat(row["Stint One"]);
  row["Stint Two"] = timeToFloat(row["Stint Two"]);

  // Rename Total Points → Fantasy
  if ("Total Points" in row) {
    row["Fantasy"] = toNum(row["Total Points"]);
  }

  // Numeric conversions for all stat columns
  const intCols = [
    "Points", "Tries", "Conversions", "Conversion Attempts", "Penalty Goals",
    "1 Point Field Goals", "2 Point Field Goals", "All Runs", "Line Breaks",
    "Line Break Assists", "Try Assists", "Line Engaged Runs", "Tackle Breaks",
    "Hit Ups", "Dummy Half Runs", "Dummy Half Run Metres", "One on One Steal",
    "Offloads", "Dummy Passes", "Passes", "Intercepts", "Kicks Defused",
    "Kicks", "Forced Drop Outs", "Bomb Kicks", "Grubbers", "Errors",
    "Handling Errors", "One on One Lost", "Penalties", "Ruck Infringements",
    "Inside 10 Metres", "On Report", "Sin Bins", "Send Offs",
    "Goal Conversion Rate", "Receipts", "Tackles Made", "Missed Tackles",
    "Ineffective Tackles", "40/20", "20/40", "Cross Field Kicks", "Kicked Dead",
  ];
  for (const col of intCols) {
    if (col in row) row[col] = Math.round(toNum(row[col]));
  }

  const floatCols = [
    "Mins Played", "All Run Metres", "Kick Return Metres",
    "Post Contact Metres", "Play The Ball", "Average Play The Ball Speed",
    "Passes To Run Ratio", "Tackle Efficiency", "Kicking Metres",
    "Stint One", "Stint Two",
  ];
  for (const col of floatCols) {
    if (col in row) row[col] = toNum(row[col]);
  }

  if (!("Passes To Run Ratio" in row)) {
    const runs = toNum(row["All Runs"]);
    row["Passes To Run Ratio"] = runs > 0 ? toNum(row.Passes) / runs : 0;
  }

  const tacklesMade = toNum(row["Tackles Made"]);
  const tackleAttempts = tacklesMade + toNum(row["Missed Tackles"]) + toNum(row["Ineffective Tackles"]);
  const tackleEfficiency = toNum(row["Tackle Efficiency"]);
  if (tackleAttempts > 0 && (tackleEfficiency > 100 || (tackleEfficiency <= 1 && tacklesMade > 0))) {
    row["Tackle Efficiency"] = (tacklesMade / tackleAttempts) * 100;
  }

  return row;
}

function buildPlayerStatsRows(
  rawPlayers: Record<string, unknown>[],
  rawMatches: Record<string, unknown>[]
): PlayerStat[] {
  if (rawPlayers.length === 0) return [];

  // Build opponent lookup from matches
  const opponentMap = new Map<string, string>();
  const homeAwayMap = new Map<string, { home: string; away: string }>();
  for (const m of rawMatches) {
    const date = String(m.match_date ?? "");
    const team = String(m.team ?? "");
    const opp = String(m.opponent_team ?? "");
    const isHome = m.is_home === 1;
    opponentMap.set(`${date}|${team}`, opp);

    if (isHome) {
      const home = team.replace(/-/g, " ");
      const away = opp.replace(/-/g, " ");
      homeAwayMap.set(`${date}|${home}`, { home, away });
      homeAwayMap.set(`${date}|${away}`, { home, away });
    }
  }

  // Deduplicate keys for Name+Round+Year
  const seen = new Set<string>();

  const rows: PlayerStat[] = [];
  for (const raw of rawPlayers) {
    const renamed = renameRow(raw);

    // Compute Year, Round, Round_Label from match_date and round
    const matchDate = String(raw.match_date ?? "");
    const year = matchDate ? new Date(matchDate).getFullYear().toString() : "";
    const round = roundToSort(raw.round as string);
    const roundLabel = roundToLabel(raw.round as string);

    renamed["Year"] = year;
    renamed["Round"] = round;
    renamed["Round_Label"] = roundLabel;

    // Opponent lookup
    const team = String(raw.team ?? "");
    renamed["Opponent"] = opponentMap.get(`${matchDate}|${team}`) ?? null;

    // Home/Away team lookup
    const teamClean = team.replace(/-/g, " ");
    const ha = homeAwayMap.get(`${matchDate}|${teamClean}`);
    renamed["Home Team"] = ha?.home ?? null;
    renamed["Away Team"] = ha?.away ?? null;

    // Clean types
    const cleaned = cleanPlayerRow(renamed);

    // Filter: mins_played > 0
    if ((cleaned["Mins Played"] as number) <= 0) continue;

    // Deduplicate
    // Include the match date so unnumbered rounds (e.g. Semi Final and Final) never collide.
    const dedupeKey = `${cleaned["Name"]}|${cleaned["Round"]}|${cleaned["Year"]}|${raw.competition_id ?? ""}|${matchDate}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    rows.push(cleaned as unknown as PlayerStat);
  }

  return rows;
}

function buildTeammateLookupRows(rawPlayers: Record<string, unknown>[]): TeammateLookupRow[] {
  const seen = new Set<string>();
  const rows: TeammateLookupRow[] = [];

  for (const raw of rawPlayers) {
    const renamed = renameRow(raw);
    const matchDate = String(raw.match_date ?? "");
    const year = matchDate ? new Date(matchDate).getFullYear().toString() : "";
    const round = roundToSort(raw.round as string) ?? 0;

    renamed["Year"] = year;
    renamed["Round"] = round;

    const cleaned = cleanPlayerRow(renamed);
    if ((cleaned["Mins Played"] as number) <= 0) continue;

    const name = String(cleaned["Name"] ?? "");
    const team = String(cleaned["Team"] ?? "");
    const position = String(cleaned["Position"] ?? "");
    if (!name || !team || !year) continue;

    const dedupeKey = `${name}|${round}|${year}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    rows.push({
      Name: name,
      Team: team as TeammateLookupRow["Team"],
      Year: year,
      Round: round,
      Position: position,
      Fantasy: typeof cleaned["Fantasy"] === "number" ? cleaned["Fantasy"] : 0,
    });
  }

  return rows;
}

function normalizeYearFilters(years?: string[]): string[] {
  return [...new Set((years ?? []).map((year) => year.trim()).filter(Boolean))].sort();
}

function normalizeCupPlayerStatsRow(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    mins_played: raw.minutes_played ?? raw.mins_played,
    total_points: raw.fantasy_points_total ?? raw.total_points,
    kicking_metres: raw.kick_metres ?? raw.kicking_metres,
    forced_drop_outs: raw.forced_drop_out_kicks ?? raw.forced_drop_outs,
    passes: raw.total_passes ?? raw.passes,
    forty_twenty: raw.forty_twenty_kicks ?? raw.forty_twenty,
    twenty_forty: raw.twenty_forty_kicks ?? raw.twenty_forty,
    grubbers: raw.grubber_kicks ?? raw.grubbers,
    kicked_dead: raw.kicks_dead ?? raw.kicked_dead,
    play_the_ball: raw.play_the_ball_total ?? raw.play_the_ball,
    average_play_the_ball_speed: raw.play_the_ball_average_speed ?? raw.average_play_the_ball_speed,
    stint_one: raw.stint_one_seconds ?? raw.stint_one,
    stint_two: raw.stint_two_seconds ?? raw.stint_two,
  };
}

function enrichCupPlayerStatsRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => ({
    ...row,
    cup_competition: row.competition ?? null,
  }));
}

function competitionPlayerImageKey(player: unknown, team?: unknown): string {
  const normalise = (value: unknown) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${normalise(team)}|${normalise(player)}`;
}

async function enrichOriginPlayerStatsRowsWithImages(
  rows: Record<string, unknown>[],
  years?: string[]
): Promise<Record<string, unknown>[]> {
  try {
    const imageRows = await fetchAllRows<Record<string, unknown>>("origin_lineups", {
      years,
      columns: "match_date,player,team,head_image,body_image",
      orderBy: ["match_date"],
    });
    const images = new Map<string, { headImage: string | null; bodyImage: string | null }>();
    for (const row of imageRows) {
      const image = {
        headImage: playerImageUrlOrNull(row.head_image),
        bodyImage: playerImageUrlOrNull(row.body_image),
      };
      if (!image.headImage && !image.bodyImage) continue;
      images.set(competitionPlayerImageKey(row.player, row.team), image);
      images.set(competitionPlayerImageKey(row.player), image);
    }
    return rows.map((row) => {
      const image = images.get(competitionPlayerImageKey(row.player, row.team))
        ?? images.get(competitionPlayerImageKey(row.player));
      return image ? { ...row, head_image: image.headImage, body_image: image.bodyImage } : row;
    });
  } catch (error) {
    console.warn("Unable to enrich Origin player stats with Origin images; using NRL player images.", error);
    return rows;
  }
}

function normalizePlayerStatsRowsForCompetition(
  rows: Record<string, unknown>[],
  competition?: StatsCompetition
): Record<string, unknown>[] {
  return isStructuredCompetition(competition) ? rows.map(normalizeCupPlayerStatsRow) : rows;
}

function cupMatchRowsForOpponentLookup(rawMatches: Record<string, unknown>[]): Record<string, unknown>[] {
  return rawMatches.flatMap((raw) => {
    const matchDate = raw.match_date;
    const home = String(raw.home_team ?? "").replace(/-/g, " ");
    const away = String(raw.away_team ?? "").replace(/-/g, " ");
    if (!home || !away) return [];
    return [
      { match_date: matchDate, team: home, opponent_team: away, is_home: 1 },
      { match_date: matchDate, team: away, opponent_team: home, is_home: 0 },
    ];
  });
}

function monthRangesForYear(year: string): Array<{ dateFrom: string; dateTo: string }> {
  const parsedYear = Number.parseInt(year, 10);
  if (!Number.isFinite(parsedYear)) return [];

  return Array.from({ length: 12 }, (_, monthIndex) => {
    const month = String(monthIndex + 1).padStart(2, "0");
    const nextYear = monthIndex === 11 ? parsedYear + 1 : parsedYear;
    const nextMonth = monthIndex === 11 ? "01" : String(monthIndex + 2).padStart(2, "0");
    return {
      dateFrom: `${parsedYear}-${month}-01`,
      dateTo: `${nextYear}-${nextMonth}-01`,
    };
  });
}

async function fetchPlayerStatsRowsFromSupabase(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<Record<string, unknown>[]> {
  const normalizedYears = normalizeYearFilters(years);
  const table = playerStatsTable(competition);
  const orderBy = isCupCompetition(competition)
    ? ["match_date", "team", "player", "scraped_at"]
    : isInternationalCompetition(competition)
      ? ["match_date"]
      : ["match_date", "team", "player", "created_at"];
  if (normalizedYears.length === 0) {
    const rows = await fetchAllRows<Record<string, unknown>>(table, { orderBy });
    return normalizePlayerStatsRowsForCompetition(rows, competition);
  }

  const rows: Record<string, unknown>[] = [];
  for (const year of normalizedYears) {
    try {
      rows.push(...(await fetchAllRows<Record<string, unknown>>(table, {
        years: [year],
        orderBy,
      })));
      continue;
    } catch (error) {
      if (!isStatementTimeoutError(error)) throw error;
      console.warn(`Supabase fetch ${table} for ${year} timed out; retrying by month.`, error);
    }

    for (const range of monthRangesForYear(year)) {
      rows.push(...(await fetchAllRows<Record<string, unknown>>(table, {
        ...range,
        orderBy,
      })));
    }
  }

  return normalizePlayerStatsRowsForCompetition(rows, competition);
}

// ---------------------------------------------------------------------------
// fetchPlayerStats — main entry point
// ---------------------------------------------------------------------------
export async function fetchPlayerStatsFromSupabase(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<PlayerStat[]> {
  const opts = years && years.length > 0 ? { years } : undefined;
  const fetchMatchRows = () => fetchAllRows<Record<string, unknown>>(
      matchesTable(competition),
      {
      ...opts,
      columns: isStructuredCompetition(competition)
        ? "match_date,home_team,away_team,competition_id"
        : "match_date,team,opponent_team,is_home",
      }
    );
  const rawMatches = isInternationalCompetition(competition)
    ? await fetchMatchRows().catch((error) => {
        console.warn("Unable to enrich International player stats with match opponents; continuing with player rows.", error);
        return [];
      })
    : await fetchMatchRows();
  const rawPlayers = await fetchPlayerStatsRowsFromSupabase(years, competition);
  const playerRows = isOriginCompetition(competition)
    ? await enrichOriginPlayerStatsRowsWithImages(rawPlayers, years)
    : rawPlayers;
  return buildPlayerStatsRows(
    isCupCompetition(competition) ? enrichCupPlayerStatsRows(playerRows) : playerRows,
    isStructuredCompetition(competition) ? cupMatchRowsForOpponentLookup(rawMatches) : rawMatches
  );
}

export async function fetchPlayerStats(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<PlayerStat[]> {
  const snapshot = await readStatsSnapshot(competition, years);
  if (snapshot && snapshotCoversYears(snapshot, years)) {
    return filterPlayerStatsRowsByYears(snapshot.playerRows, years);
  }
  return cacheDevelopmentQuery(
    JSON.stringify(["player-stats", competition, [...new Set(years?.filter(Boolean))].sort()]),
    () => loadPlayerStats(years, competition),
  );
}

async function loadPlayerStats(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<PlayerStat[]> {
  const normalizedYears = (years ?? []).filter(Boolean).sort();
  const key = normalizedYears.length > 0 ? normalizedYears.join(",") : "all";
  const normalizedArg = normalizedYears.length > 0 ? normalizedYears : undefined;
  const hasLiveSeason = includesCurrentBrisbaneYear(normalizedArg);
  if (isCupCompetition(competition)) {
    return cachedBySeason("player-stats-v3", competition, normalizedArg, (seasons) => fetchPlayerStatsFromSupabase(seasons, competition));
  }
  if (isInternationalCompetition(competition)) {
    return cachedBySeason("player-stats-v3", competition, normalizedArg, (seasons) => fetchPlayerStatsFromSupabase(seasons, competition));
  }
  if (isOriginCompetition(competition)) {
    return cachedBySeason("player-stats-v3", competition, normalizedArg, (seasons) => fetchPlayerStatsFromSupabase(seasons, competition));
  }
  const serverCache =
    process.env.NODE_ENV !== "production" || hasLiveSeason
      ? null
      : await cachedLargeData(
          ["player-stats-server-cache-v2", key],
          () => readPlayerStatsServerCache(normalizedArg),
          { revalidate: DAILY_REVALIDATE_SECONDS }
        );
  const localServerCache =
    process.env.NODE_ENV !== "production"
      ? await readPlayerStatsServerCache(normalizedArg)
      : null;

  if (localServerCache || serverCache) {
    return filterPlayerStatsRowsByYears((localServerCache ?? serverCache)?.rows ?? [], normalizedArg);
  }

  if (process.env.NODE_ENV !== "production") {
    return fetchPlayerStatsFromSupabase(normalizedArg);
  }

  return cachedBySeason("player-stats-v3", "nrl", normalizedArg, (seasons) => fetchPlayerStatsFromSupabase(seasons));
}

function buildTeamStatsRowsFromMatches(rawMatches: Record<string, unknown>[]): TeamStat[] {
  return rawMatches.map((raw) => {
    const matchDate = String(raw.match_date ?? "");
    const year = matchDate ? new Date(matchDate).getFullYear().toString() : "";
    const round = roundToSort(raw.round as string) ?? 0;
    const roundLabel = roundToLabel(raw.round as string);
    const team = String(raw.team ?? "").replace(/-/g, " ");
    const opponent = String(raw.opponent_team ?? "").replace(/-/g, " ").trim() || null;
    const points = Number(raw.score ?? 0);
    const opponentPoints = Number(raw.opponent_score ?? 0);
    const pointDifferential = points - opponentPoints;
    const homeAway = raw.is_home === 1 || raw.is_home === true ? "Home" : "Away";
    const result = pointDifferential > 0 ? "Win" : pointDifferential < 0 ? "Loss" : "Draw";

    return {
      Team: team as TeamStat["Team"],
      competition_id: Number(raw.competition_id ?? 0),
      Year: year,
      Round: round,
      Date: matchDate,
      Round_Label: roundLabel,
      Opponent: opponent,
      "Home/Away": homeAway,
      Result: result as TeamStat["Result"],
      Points: points,
      "Opponent Points": opponentPoints,
      Margin: Math.abs(pointDifferential),
      "Point Differential": pointDifferential,
      "Possession %": toFiniteNumber(raw.possession_pct) ?? 0,
      "Opponent Possession %": toFiniteNumber(raw.opponent_possession_pct) ?? 0,
      "Time In Possession": toFiniteNumber(raw.time_in_possession) ?? 0,
      "Opponent Time In Possession": toFiniteNumber(raw.opponent_time_in_possession) ?? 0,
      "Completion Rate": toFiniteNumber(raw.completion_rate) ?? 0,
      "Opponent Completion Rate": toFiniteNumber(raw.opponent_completion_rate) ?? 0,
      Tries: Number(raw.tries ?? 0),
      Conversions: Number(raw.conversions_made ?? 0),
      "Conversion Attempts": Number(raw.conversions_attempted ?? 0),
      "Penalty Goals": Number(raw.penalty_goals_made ?? 0),
      "1 Point Field Goals": Number(raw.field_goals_made ?? 0),
      "2 Point Field Goals": 0,
      "All Runs": Number(raw.all_runs ?? 0),
      "All Run Metres": toFiniteNumber(raw.all_run_metres) ?? 0,
      "Kick Return Metres": toFiniteNumber(raw.kick_return_metres) ?? 0,
      "Post Contact Metres": toFiniteNumber(raw.post_contact_metres) ?? 0,
      "Average Play The Ball Speed": toFiniteNumber(raw.average_play_the_ball_speed) ?? 0,
      "Line Breaks": Number(raw.line_breaks ?? 0),
      "Line Break Assists": Number(raw.line_break_assists ?? 0),
      "Try Assists": Number(raw.try_assists ?? 0),
      "Line Engaged Runs": 0,
      "Tackle Breaks": Number(raw.tackle_breaks ?? 0),
      "Hit Ups": 0,
      "Play The Ball": 0,
      "Dummy Half Runs": 0,
      "Dummy Half Run Metres": 0,
      "One on One Steal": 0,
      Offloads: Number(raw.offloads ?? 0),
      "Dummy Passes": Number(raw.dummy_passes ?? 0),
      Passes: Number(raw.total_passes ?? 0),
      "Passes To Run Ratio": Number(raw.all_runs ?? 0) > 0 ? Number(raw.total_passes ?? 0) / Number(raw.all_runs ?? 0) : 0,
      Receipts: Number(raw.receipts ?? 0),
      "Tackles Made": Number(raw.tackles_made ?? 0),
      "Missed Tackles": Number(raw.missed_tackles ?? 0),
      "Ineffective Tackles": Number(raw.ineffective_tackles ?? 0),
      Intercepts: Number(raw.intercepts ?? 0),
      "Kicks Defused": 0,
      Kicks: Number(raw.kicks ?? 0),
      "Kicking Metres": toFiniteNumber(raw.kicking_metres) ?? 0,
      "Forced Drop Outs": Number(raw.forced_drop_outs ?? 0),
      "Bomb Kicks": Number(raw.bombs ?? 0),
      Grubbers: Number(raw.grubbers ?? 0),
      "40/20": 0,
      "20/40": 0,
      "Cross Field Kicks": 0,
      "Kicked Dead": 0,
      Errors: Number(raw.errors ?? 0),
      "Handling Errors": 0,
      "One on One Lost": 0,
      Penalties: Number(raw.penalties_conceded ?? 0),
      "Ruck Infringements": Number(raw.ruck_infringements ?? 0),
      "Inside 10 Metres": Number(raw.inside_10_metres ?? 0),
      "On Report": Number(raw.on_reports ?? 0),
      "Sin Bins": Number(raw.sin_bins ?? 0),
      "Send Offs": 0,
    }
  })
}

function cupTeamStatValue(raw: Record<string, unknown>, title: string, side: "home" | "away"): number {
  const groups = Array.isArray(raw.team_stats) ? raw.team_stats : [];
  for (const group of groups) {
    if (!group || typeof group !== "object") continue;
    const stats = Array.isArray((group as { stats?: unknown }).stats)
      ? (group as { stats: unknown[] }).stats
      : [];
    for (const stat of stats) {
      if (!stat || typeof stat !== "object") continue;
      const record = stat as Record<string, unknown>;
      if (record.title !== title) continue;
      const sideValue = record[`${side}Value`];
      if (!sideValue || typeof sideValue !== "object") return 0;
      return toNum((sideValue as Record<string, unknown>).value);
    }
  }
  return 0;
}

function buildCupTeamMatchRows(rawMatches: Record<string, unknown>[]): Record<string, unknown>[] {
  const statMap: Record<string, string> = {
    possession_pct: "Possession %",
    time_in_possession: "Time In Possession",
    completion_rate: "Completion Rate",
    all_runs: "All Runs",
    all_run_metres: "All Run Metres",
    kick_return_metres: "Kick Return Metres",
    post_contact_metres: "Post Contact Metres",
    average_play_the_ball_speed: "Average Play The Ball Speed",
    line_breaks: "Line Breaks",
    tackle_breaks: "Tackle Breaks",
    offloads: "Offloads",
    receipts: "Receipts",
    total_passes: "Total Passes",
    dummy_passes: "Dummy Passes",
    kicks: "Kicks",
    kicking_metres: "Kicking Metres",
    forced_drop_outs: "Forced Drop Outs",
    bombs: "Bombs",
    grubbers: "Grubbers",
    tackles_made: "Tackles Made",
    missed_tackles: "Missed Tackles",
    intercepts: "Intercepts",
    ineffective_tackles: "Ineffective Tackles",
    errors: "Errors",
    penalties_conceded: "Penalties Conceded",
    ruck_infringements: "Ruck Infringements",
    inside_10_metres: "Inside 10 Metres",
    on_reports: "On Reports",
    sin_bins: "Sin Bins",
  };

  return rawMatches.flatMap((raw) => {
    const home = String(raw.home_team ?? "").replace(/-/g, " ");
    const away = String(raw.away_team ?? "").replace(/-/g, " ");
    if (!home || !away) return [];
    const homeScore = toNum(raw.home_score);
    const awayScore = toNum(raw.away_score);

    return ([
      { side: "home" as const, team: home, opponent_team: away, score: homeScore, opponent_score: awayScore, is_home: 1 },
      { side: "away" as const, team: away, opponent_team: home, score: awayScore, opponent_score: homeScore, is_home: 0 },
    ]).map(({ side, ...base }) => {
      const row: Record<string, unknown> = {
        match_date: raw.match_date,
        round: raw.round,
        competition_id: raw.competition_id,
        ...base,
        tries: 0,
        conversions_made: 0,
        conversions_attempted: 0,
        penalty_goals_made: 0,
        field_goals_made: 0,
        line_break_assists: 0,
        try_assists: 0,
      };
      for (const [column, title] of Object.entries(statMap)) {
        row[column] = cupTeamStatValue(raw, title, side);
      }
      row.opponent_possession_pct = cupTeamStatValue(raw, "Possession %", side === "home" ? "away" : "home");
      row.opponent_time_in_possession = cupTeamStatValue(raw, "Time In Possession", side === "home" ? "away" : "home");
      row.opponent_completion_rate = cupTeamStatValue(raw, "Completion Rate", side === "home" ? "away" : "home");
      return row;
    });
  });
}

export async function fetchTeamStatsFromSupabase(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<TeamStat[]> {
  const rawMatches = await fetchAllRows<Record<string, unknown>>(
    matchesTable(competition),
    {
    years,
    columns: isStructuredCompetition(competition) ? [
      "competition_id",
      "match_date",
      "round",
      "home_team",
      "away_team",
      "home_score",
      "away_score",
      "team_stats",
    ].join(",") : [
      "match_date",
      "round",
      "team",
      "opponent_team",
      "score",
      "opponent_score",
      "is_home",
      "possession_pct",
      "opponent_possession_pct",
      "time_in_possession",
      "opponent_time_in_possession",
      "completion_rate",
      "opponent_completion_rate",
      "tries",
      "conversions_made",
      "conversions_attempted",
      "penalty_goals_made",
      "field_goals_made",
      "all_runs",
      "all_run_metres",
      "kick_return_metres",
      "post_contact_metres",
      "average_play_the_ball_speed",
      "line_breaks",
      "line_break_assists",
      "try_assists",
      "tackle_breaks",
      "offloads",
      "receipts",
      "total_passes",
      "dummy_passes",
      "kicks",
      "kicking_metres",
      "forced_drop_outs",
      "bombs",
      "grubbers",
      "tackles_made",
      "missed_tackles",
      "intercepts",
      "ineffective_tackles",
      "errors",
      "penalties_conceded",
      "ruck_infringements",
      "inside_10_metres",
      "on_reports",
      "sin_bins",
    ].join(","),
    }
  )

  if (rawMatches.length === 0) return [];

  const matchRows = isStructuredCompetition(competition) ? buildCupTeamMatchRows(rawMatches) : rawMatches;
  return buildTeamStatsRowsFromMatches(matchRows)
    .filter((row) => row.Team && row.Year)
    .sort((a, b) => {
      if (a.Year !== b.Year) return b.Year.localeCompare(a.Year)
      if (a.Round !== b.Round) return (b.Round ?? 0) - (a.Round ?? 0)
      return a.Team.localeCompare(b.Team)
    })
}

export async function fetchTeamStats(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<TeamStat[]> {
  const snapshot = await readStatsSnapshot(competition, years);
  if (snapshot && snapshotCoversYears(snapshot, years)) {
    const allowedYears = years?.length ? new Set(years) : null;
    return snapshot.teamRows.filter((row) => !allowedYears || allowedYears.has(row.Year));
  }
  return cacheDevelopmentQuery(
    JSON.stringify(["team-stats", competition, [...new Set(years?.filter(Boolean))].sort()]),
    () => loadTeamStats(years, competition),
  );
}

async function loadTeamStats(
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<TeamStat[]> {
  const normalizedYears = (years ?? []).filter(Boolean).sort()
  const normalizedArg = normalizedYears.length > 0 ? normalizedYears : undefined
  if (isCupCompetition(competition)) {
    return cachedBySeason("team-stats-v3", competition, normalizedArg, (seasons) => fetchTeamStatsFromSupabase(seasons, competition));
  }
  if (isInternationalCompetition(competition)) {
    return cachedBySeason("team-stats-v3", competition, normalizedArg, (seasons) => fetchTeamStatsFromSupabase(seasons, competition));
  }
  if (isOriginCompetition(competition)) {
    return cachedBySeason("team-stats-v3", competition, normalizedArg, (seasons) => fetchTeamStatsFromSupabase(seasons, competition));
  }

  if (process.env.NODE_ENV !== "production") {
    return fetchTeamStatsFromSupabase(normalizedArg)
  }

  return cachedBySeason("team-stats-v3", "nrl", normalizedArg, (seasons) => fetchTeamStatsFromSupabase(seasons))
}

const POST_MATCH_TEAM_METRIC_COLUMNS = [
  "url",
  "team",
  "match_date",
  "season",
  "round",
  "opponent_team",
  "is_home",
  "actual_points",
  "opponent_actual_points",
  "xpoints",
  "opponent_xpoints",
  "xpoints_margin",
  "finishing_delta",
  "contact_disruptions_per_100_runs",
  "expected_line_breaks_allowed",
  "actual_line_breaks_allowed",
  "line_breaks_prevented",
  "defense_rating",
  "attacking_ruck_rating",
  "defensive_ruck_rating",
  "ruck_dominance_rating",
  "xpoints_model_version",
  "cover_model_version",
  "rdr_model_version",
  "pipeline_version",
  "source_updated_at",
  "calculated_at",
  "input_hash",
].join(",");

const POST_MATCH_RDR_METRIC_COLUMNS = [
  "url",
  "team",
  "middle_runs",
  "edge_runs",
  "spine_runs",
  "outside_back_runs",
  "bench_runs",
  "unclassified_runs",
  "position_runs_total",
  "position_runs_difference",
  "hit_up_share",
  "opponent_pcm_allowed_per_run_pre_match",
  "opponent_ptb_allowed_pre_match",
  "actual_post_contact_metres",
  "expected_post_contact_metres",
  "post_contact_metres_above_expected",
  "pcm_above_expected_per_100_runs",
  "actual_play_the_ball_speed",
  "expected_play_the_ball_speed",
  "play_the_ball_speed_above_expected",
  "attacking_ruck_rating",
  "defensive_ruck_rating",
  "ruck_dominance_rating",
  "model_version",
  "source_updated_at",
  "calculated_at",
  "input_hash",
].join(",");

function postMatchMetricKey(url: string, team: string): string {
  return `${url}::${team}`;
}

function mapPostMatchTeamMetric(row: Record<string, unknown>): PostMatchTeamMetric {
  const textOrNull = (value: unknown) => value == null || value === "" ? null : String(value);
  return {
    url: String(row.url ?? ""),
    team: String(row.team ?? ""),
    matchDate: String(row.match_date ?? ""),
    season: Math.trunc(toFiniteNumber(row.season) ?? 0),
    round: textOrNull(row.round),
    opponentTeam: textOrNull(row.opponent_team),
    isHome: typeof row.is_home === "boolean" ? row.is_home : null,
    actualPoints: toFiniteNumber(row.actual_points),
    opponentActualPoints: toFiniteNumber(row.opponent_actual_points),
    xpoints: toFiniteNumber(row.xpoints),
    opponentXpoints: toFiniteNumber(row.opponent_xpoints),
    xpointsMargin: toFiniteNumber(row.xpoints_margin),
    finishingDelta: toFiniteNumber(row.finishing_delta),
    contactDisruptionsPer100Runs: toFiniteNumber(row.contact_disruptions_per_100_runs),
    expectedLineBreaksAllowed: toFiniteNumber(row.expected_line_breaks_allowed),
    actualLineBreaksAllowed: toFiniteNumber(row.actual_line_breaks_allowed),
    lineBreaksPrevented: toFiniteNumber(row.line_breaks_prevented),
    defenseRating: toFiniteNumber(row.defense_rating),
    attackingRuckRating: toFiniteNumber(row.attacking_ruck_rating),
    defensiveRuckRating: toFiniteNumber(row.defensive_ruck_rating),
    ruckDominanceRating: toFiniteNumber(row.ruck_dominance_rating),
    xpointsModelVersion: textOrNull(row.xpoints_model_version),
    coverModelVersion: textOrNull(row.cover_model_version),
    rdrModelVersion: textOrNull(row.rdr_model_version),
    pipelineVersion: textOrNull(row.pipeline_version),
    sourceUpdatedAt: textOrNull(row.source_updated_at),
    calculatedAt: String(row.calculated_at ?? ""),
    inputHash: textOrNull(row.input_hash),
  };
}

function mapPostMatchRdrMetric(row: Record<string, unknown>): PostMatchRdrMetric {
  const textOrNull = (value: unknown) => value == null || value === "" ? null : String(value);
  return {
    url: String(row.url ?? ""),
    team: String(row.team ?? ""),
    middleRuns: toFiniteNumber(row.middle_runs),
    edgeRuns: toFiniteNumber(row.edge_runs),
    spineRuns: toFiniteNumber(row.spine_runs),
    outsideBackRuns: toFiniteNumber(row.outside_back_runs),
    benchRuns: toFiniteNumber(row.bench_runs),
    unclassifiedRuns: toFiniteNumber(row.unclassified_runs),
    positionRunsTotal: toFiniteNumber(row.position_runs_total),
    positionRunsDifference: toFiniteNumber(row.position_runs_difference),
    hitUpShare: toFiniteNumber(row.hit_up_share),
    opponentPcmAllowedPerRunPreMatch: toFiniteNumber(row.opponent_pcm_allowed_per_run_pre_match),
    opponentPtbAllowedPreMatch: toFiniteNumber(row.opponent_ptb_allowed_pre_match),
    actualPostContactMetres: toFiniteNumber(row.actual_post_contact_metres),
    expectedPostContactMetres: toFiniteNumber(row.expected_post_contact_metres),
    postContactMetresAboveExpected: toFiniteNumber(row.post_contact_metres_above_expected),
    pcmAboveExpectedPer100Runs: toFiniteNumber(row.pcm_above_expected_per_100_runs),
    actualPlayTheBallSpeed: toFiniteNumber(row.actual_play_the_ball_speed),
    expectedPlayTheBallSpeed: toFiniteNumber(row.expected_play_the_ball_speed),
    playTheBallSpeedAboveExpected: toFiniteNumber(row.play_the_ball_speed_above_expected),
    attackingRuckRating: toFiniteNumber(row.attacking_ruck_rating),
    defensiveRuckRating: toFiniteNumber(row.defensive_ruck_rating),
    ruckDominanceRating: toFiniteNumber(row.ruck_dominance_rating),
    modelVersion: textOrNull(row.model_version),
    sourceUpdatedAt: textOrNull(row.source_updated_at),
    calculatedAt: textOrNull(row.calculated_at),
    inputHash: textOrNull(row.input_hash),
  };
}

async function fetchPostMatchRdrRowsForHeadlines(
  headlines: PostMatchTeamMetric[]
): Promise<Record<string, unknown>[]> {
  const urls = [...new Set(headlines.map((row) => row.url).filter(Boolean))];
  if (urls.length === 0) return [];

  const supabase = createServerSupabaseClient();
  const rows: Record<string, unknown>[] = [];
  const urlBatchSize = 100;

  for (let batchStart = 0; batchStart < urls.length; batchStart += urlBatchSize) {
    const urlBatch = urls.slice(batchStart, batchStart + urlBatchSize);
    let rangeStart = 0;

    while (true) {
      const rangeEnd = rangeStart + PAGE_SIZE - 1;
      const { data, error } = await fetchSupabasePage("Supabase fetch post_match_rdr_metrics", () =>
        supabase
          .from("post_match_rdr_metrics")
          .select(POST_MATCH_RDR_METRIC_COLUMNS)
          .in("url", urlBatch)
          .range(rangeStart, rangeEnd)
      );

      if (error) throw new Error(`Supabase fetch post_match_rdr_metrics: ${error.message}`);
      const page = (data ?? []) as unknown as Record<string, unknown>[];
      rows.push(...page);
      if (page.length < PAGE_SIZE) break;
      rangeStart += PAGE_SIZE;
    }
  }

  return rows;
}

export async function fetchPostMatchTeamMetricsFromSupabase(years?: string[]): Promise<PostMatchTeamMetric[]> {
  const rows = await fetchAllRows<Record<string, unknown>>("post_match_team_metrics", {
    years,
    columns: POST_MATCH_TEAM_METRIC_COLUMNS,
  });
  return rows
    .map(mapPostMatchTeamMetric)
    .filter((row) => row.url && row.team && row.season > 0)
    .sort((left, right) => right.matchDate.localeCompare(left.matchDate) || left.team.localeCompare(right.team));
}

export async function fetchPostMatchTeamMetricsWithRdrFromSupabase(
  years?: string[]
): Promise<PostMatchTeamMetricWithRdr[]> {
  const headlineRows = await fetchPostMatchTeamMetricsFromSupabase(years);
  const detailRows = await fetchPostMatchRdrRowsForHeadlines(headlineRows);
  const detailByCompositeKey = new Map(
    detailRows
      .map(mapPostMatchRdrMetric)
      .filter((row) => row.url && row.team)
      .map((row) => [postMatchMetricKey(row.url, row.team), row] as const)
  );

  return headlineRows.map((headline) => ({
    ...headline,
    rdr: detailByCompositeKey.get(postMatchMetricKey(headline.url, headline.team)) ?? null,
  }));
}

export async function fetchPostMatchTeamMetricsWithRdr(
  years?: string[]
): Promise<PostMatchTeamMetricWithRdr[]> {
  const normalizedYears = (years ?? []).filter(Boolean).sort();
  const key = normalizedYears.length > 0 ? normalizedYears.join(",") : "all";
  const normalizedArg = normalizedYears.length > 0 ? normalizedYears : undefined;
  const hasLiveSeason = includesCurrentBrisbaneYear(normalizedArg);

  if (process.env.NODE_ENV !== "production") {
    return fetchPostMatchTeamMetricsWithRdrFromSupabase(normalizedArg);
  }

  const fetchCached = unstable_cache(
    async () => fetchPostMatchTeamMetricsWithRdrFromSupabase(normalizedArg),
    ["post-match-team-metrics-with-rdr-v4", key],
    { revalidate: hasLiveSeason ? LIVE_SEASON_STATS_REVALIDATE_SECONDS : DAILY_REVALIDATE_SECONDS }
  );

  return fetchCached();
}

export async function fetchPostMatchTeamMetrics(years?: string[]): Promise<PostMatchTeamMetric[]> {
  const normalizedYears = (years ?? []).filter(Boolean).sort();
  const key = normalizedYears.length > 0 ? normalizedYears.join(",") : "all";
  const normalizedArg = normalizedYears.length > 0 ? normalizedYears : undefined;
  const hasLiveSeason = includesCurrentBrisbaneYear(normalizedArg);

  if (process.env.NODE_ENV !== "production") {
    return fetchPostMatchTeamMetricsFromSupabase(normalizedArg);
  }

  const fetchCached = unstable_cache(
    async () => fetchPostMatchTeamMetricsFromSupabase(normalizedArg),
    ["post-match-team-metrics-v2", key],
    { revalidate: hasLiveSeason ? LIVE_SEASON_STATS_REVALIDATE_SECONDS : DAILY_REVALIDATE_SECONDS }
  );

  return fetchCached();
}

export async function fetchTeammateLookupRowsFromSupabase(
  years?: string[]
): Promise<TeammateLookupRow[]> {
  const rawPlayers = await fetchTeammateLookupRowsFromSupabaseRaw(years);
  return buildTeammateLookupRows(rawPlayers);
}

export async function fetchTeammateLookupRows(
  years?: string[]
): Promise<TeammateLookupRow[]> {
  const snapshot = await readTeammateSnapshot(years);
  if (snapshot) return snapshot;
  return cacheDevelopmentQuery(
    JSON.stringify(["teammates", [...new Set(years?.filter(Boolean))].sort()]),
    () => loadTeammateLookupRows(years),
  );
}

async function loadTeammateLookupRows(
  years?: string[]
): Promise<TeammateLookupRow[]> {
  const normalizedYears = (years ?? []).filter(Boolean).sort();
  const key = normalizedYears.length > 0 ? normalizedYears.join(",") : "all";
  const normalizedArg = normalizedYears.length > 0 ? normalizedYears : undefined;
  const serverCache =
    process.env.NODE_ENV !== "production"
      ? await readPlayerStatsServerCache(normalizedArg)
      : await cachedLargeData(
          ["player-stats-server-cache-v2", key],
          () => readPlayerStatsServerCache(normalizedArg),
          { revalidate: DAILY_REVALIDATE_SECONDS }
        );

  if (serverCache) {
    return buildTeammateLookupRows(
      filterPlayerStatsRowsByYears(serverCache.rows, normalizedArg).map((row) => ({
        player: row.Name,
        team: row.Team,
        position: row.Position,
        match_date: `${row.Year}-01-01`,
        round: row.Round_Label || row.Round,
        total_points: row.Fantasy,
        mins_played: row["Mins Played"],
      }))
    );
  }

  if (process.env.NODE_ENV !== "production") {
    return fetchTeammateLookupRowsFromSupabase(normalizedArg);
  }

  return cachedLargeData(
    ["teammate-lookup-v2", key],
    () => fetchTeammateLookupRowsFromSupabase(normalizedArg),
    { revalidate: DAILY_REVALIDATE_SECONDS }
  );
}

async function fetchPlayerStatsForLocalNameAllYearsFromSupabase(
  localPlayerName: string,
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<PlayerStat[]> {
  if (isCupCompetition(competition)) {
    const rawPlayers = await fetchPlayerStatsRowsForPlayerFromSupabase(localPlayerName, years, competition);
    const matchDates = Array.from(new Set(rawPlayers.map((row) => String(row.match_date ?? "")).filter(Boolean)));
    const supabase = createServerSupabaseClient();
    const { data, error } = matchDates.length > 0
      ? await supabase
          .from("state_cup_matches")
          .select("match_date,home_team,away_team")
          .in("match_date", matchDates)
      : { data: [], error: null };

    if (error) throw new Error(`Supabase fetch state_cup_matches for player ${localPlayerName}: ${error.message}`);
    return buildPlayerStatsRows(
      enrichCupPlayerStatsRows(rawPlayers),
      cupMatchRowsForOpponentLookup((data ?? []) as Record<string, unknown>[])
    );
  }

  const [rawPlayers, rawMatches] = await Promise.all([
    fetchPlayerStatsRowsForPlayerFromSupabase(localPlayerName, years, competition),
    fetchAllRows<Record<string, unknown>>("matches", {
      years,
      columns: "match_date,team,opponent_team,is_home",
    }),
  ]);
  return buildPlayerStatsRows(rawPlayers, rawMatches);
}

async function fetchFantasyPlayerStatsDirectFromSupabase(
  fantasyName: string,
  years?: string[]
): Promise<PlayerStat[]> {
  const exactRows = await fetchPlayerStatsForLocalNameAllYearsFromSupabase(fantasyName, years);
  const target = parseNameForMatch(fantasyName);
  if (!target.last) return exactRows;

  const [rawAliasCandidates, rawMatches] = await Promise.all([
    fetchPlayerStatsRowsForPlayerSurnameFromSupabase(target.last, years),
    fetchAllRows<Record<string, unknown>>("matches", {
      years,
      columns: "match_date,team,opponent_team,is_home",
    }),
  ]);
  const aliasCandidateRows = buildPlayerStatsRows(rawAliasCandidates, rawMatches);
  const localNames = Array.from(new Set(aliasCandidateRows.map((row) => row.Name))).sort();
  const matchedLocalNames = findLocalPlayerAliasesForFantasyName(fantasyName, localNames);
  if (matchedLocalNames.length === 0) return exactRows;
  const matchedNameKeys = new Set(matchedLocalNames.map(normaliseNameForMatch));

  return dedupePlayerStatRows([
    ...exactRows,
    ...aliasCandidateRows.filter((row) => matchedNameKeys.has(normaliseNameForMatch(row.Name))),
  ]);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function fetchFantasyPlayerStatsForYearsUncached(
  fantasyName: string,
  years?: string[]
): Promise<PlayerStat[]> {
  if (!fantasyName.trim()) return [];
  const normalizedYears = years?.filter(Boolean).sort();
  try {
    try {
      const directRows = await withTimeout(
        fetchFantasyPlayerStatsDirectFromSupabase(fantasyName, normalizedYears),
        DIRECT_PLAYER_STATS_TIMEOUT_MS,
        "Direct fantasy player stats fetch timed out"
      );
      if (directRows.length > 0) return directRows;
    } catch (error) {
      console.warn("Unable to fetch fantasy player stats directly; falling back to cache.", error);
    }

    const serverCache = await readPlayerStatsServerCache(normalizedYears);

    if (serverCache) {
      const allRows = filterPlayerStatsRowsByYears(serverCache.rows, normalizedYears);
      if (allRows.length === 0) return [];

      const localNames = Array.from(new Set(allRows.map((row) => row.Name))).sort();
      const matchedLocalNames = findLocalPlayerAliasesForFantasyName(fantasyName, localNames);
      if (matchedLocalNames.length === 0) return [];
      const matchedNameKeys = new Set(matchedLocalNames.map(normaliseNameForMatch));

      return dedupePlayerStatRows(allRows.filter((row) => matchedNameKeys.has(normaliseNameForMatch(row.Name))));
    }

    const teammateRows = await fetchTeammateLookupRows(normalizedYears);
    if (teammateRows.length === 0) return [];
    const localNames = Array.from(new Set(teammateRows.map((row) => row.Name))).sort();
    const matchedLocalNames = findLocalPlayerAliasesForFantasyName(fantasyName, localNames);
    if (matchedLocalNames.length === 0) return [];

    const matchedRows = await Promise.all(
      matchedLocalNames.map((localName) => fetchPlayerStatsForLocalNameAllYearsFromSupabase(localName, normalizedYears))
    );
    return dedupePlayerStatRows(matchedRows.flat());
  } catch (error) {
    console.warn("Unable to fetch fantasy player stats; returning empty set.", error);
    return [];
  }
}

export async function fetchFantasyPlayerStatsForYears(
  fantasyName: string,
  years?: string[]
): Promise<PlayerStat[]> {
  const name = fantasyName.trim();
  if (!name) return [];
  const normalizedYears = years?.filter(Boolean).sort();
  if (process.env.NODE_ENV !== "production") {
    return fetchFantasyPlayerStatsForYearsUncached(name, normalizedYears);
  }

  return unstable_cache(
    async () => fetchFantasyPlayerStatsForYearsUncached(name, normalizedYears),
    ["fantasy-player-stats-v1", normaliseNameForMatch(name), normalizedYears?.join(",") ?? "all"],
    { revalidate: LIVE_SEASON_STATS_REVALIDATE_SECONDS }
  )();
}

async function fetchPlayerStatsForPlayerNameUncached(
  playerName: string,
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<PlayerStat[]> {
  if (!playerName.trim()) return [];
  const normalizedYears = years?.filter(Boolean).sort();
  const normalizedName = normaliseNameForMatch(playerName);

  try {
    const directRows = await withTimeout(
      fetchPlayerStatsForLocalNameAllYearsFromSupabase(playerName, normalizedYears, competition),
      isCupCompetition(competition) ? DIRECT_CUP_PLAYER_STATS_TIMEOUT_MS : DIRECT_PLAYER_STATS_TIMEOUT_MS,
      "Direct player stats fetch timed out"
    );
    if (directRows.length > 0) return directRows;
  } catch (error) {
    console.warn("Unable to fetch player stats directly; falling back to cache.", error);
  }

  if (isCupCompetition(competition)) return [];

  const serverCache = await readPlayerStatsServerCache(normalizedYears);
  if (!serverCache) return [];

  return filterPlayerStatsRowsByYears(serverCache.rows, normalizedYears).filter(
    (row) => normaliseNameForMatch(row.Name) === normalizedName
  );
}

export async function fetchPlayerStatsForPlayerName(
  playerName: string,
  years?: string[],
  competition: StatsCompetition = "nrl"
): Promise<PlayerStat[]> {
  const name = playerName.trim();
  if (!name) return [];
  const snapshot = await readPlayerStatsSnapshot(name, competition, years);
  if (snapshot) return snapshot;
  const normalizedYears = years?.filter(Boolean).sort();
  if (process.env.NODE_ENV !== "production") {
    return cacheDevelopmentQuery(
      JSON.stringify(["player-by-name", competition, name, normalizedYears]),
      () => fetchPlayerStatsForPlayerNameUncached(name, normalizedYears, competition),
    );
  }

  return unstable_cache(
    async () => fetchPlayerStatsForPlayerNameUncached(name, normalizedYears, competition),
    ["player-stats-by-name-v1", competition, normaliseNameForMatch(name), normalizedYears?.join(",") ?? "all"],
    { revalidate: LIVE_SEASON_STATS_REVALIDATE_SECONDS }
  )();
}

export async function fetchFantasyPlayerStatsAllYears(
  fantasyName: string
): Promise<PlayerStat[]> {
  return fetchFantasyPlayerStatsForYears(fantasyName);
}

// ---------------------------------------------------------------------------
// fetchMatches
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// fetchAvailableYears — lightweight query for year list
// ---------------------------------------------------------------------------
export async function fetchAvailableYearsFromSupabase(competition: StatsCompetition = "nrl"): Promise<string[]> {
  // International match rows can include future fixtures before player stats exist,
  // so use the player table there to avoid offering an empty season.
  const usesPlayerStatsForYears = isInternationalCompetition(competition) || isOriginCompetition(competition);
  const minutesColumn = isOriginCompetition(competition) ? "mins_played" : "minutes_played";
  const availableYearsTable = usesPlayerStatsForYears
    ? playerStatsTable(competition)
    : matchesTable(competition);
  const rawMatches = await fetchAllRows<Record<string, unknown>>(
    availableYearsTable,
    {
    columns: usesPlayerStatsForYears ? `match_date,${minutesColumn}` : "match_date",
    }
  );
  const rowsWithStats = usesPlayerStatsForYears
    ? rawMatches.filter((row) => timeToFloat(row[minutesColumn]) > 0)
    : rawMatches;
  if (rowsWithStats.length === 0) return [];

  const years = Array.from(
    new Set(
      rowsWithStats
        .map((row) => {
          const value = String(row.match_date ?? "");
          if (!value) return null;
          const year = new Date(value).getFullYear();
          return Number.isFinite(year) ? String(year) : null;
        })
        .filter((year): year is string => Boolean(year))
    )
  ).sort((a, b) => b.localeCompare(a));

  return years;
}

const fetchAvailableYearsCached = unstable_cache(
  async (): Promise<string[]> => fetchAvailableYearsFromSupabase(),
  ["available-years-v1"],
  { revalidate: DAILY_REVALIDATE_SECONDS }
);

export async function fetchAvailableYears(competition: StatsCompetition = "nrl"): Promise<string[]> {
  const snapshot = await readStatsSnapshotMetadata(competition);
  if (snapshot) return [...snapshot.years];
  return cacheDevelopmentQuery(
    `available-years:${competition}`,
    () => loadAvailableYears(competition),
    300_000,
  );
}

async function loadAvailableYears(competition: StatsCompetition): Promise<string[]> {
  if (isCupCompetition(competition)) {
    try {
      if (process.env.NODE_ENV !== "production") return await fetchAvailableYearsFromSupabase(competition);
      return await unstable_cache(
        async (): Promise<string[]> => fetchAvailableYearsFromSupabase(competition),
        ["cup-available-years-v1"],
        { revalidate: DAILY_REVALIDATE_SECONDS }
      )();
    } catch (error) {
      console.warn("Unable to fetch Cup available years; using fallback years.", error);
      return FALLBACK_CUP_AVAILABLE_YEARS;
    }
  }
  if (isInternationalCompetition(competition)) {
    try {
      if (process.env.NODE_ENV !== "production") return await fetchAvailableYearsFromSupabase(competition);
      return await unstable_cache(
        async (): Promise<string[]> => fetchAvailableYearsFromSupabase(competition),
        ["international-available-years-v2"],
        { revalidate: DAILY_REVALIDATE_SECONDS }
      )();
    } catch (error) {
      console.warn("Unable to fetch International available years; using fallback years.", error);
      return FALLBACK_INTERNATIONAL_AVAILABLE_YEARS;
    }
  }
  if (isOriginCompetition(competition)) {
    try {
      if (process.env.NODE_ENV !== "production") return await fetchAvailableYearsFromSupabase(competition);
      return await unstable_cache(
        async (): Promise<string[]> => fetchAvailableYearsFromSupabase(competition),
        ["origin-available-years-v1"],
        { revalidate: DAILY_REVALIDATE_SECONDS }
      )();
    } catch (error) {
      console.warn("Unable to fetch Origin available years; using fallback years.", error);
      return FALLBACK_ORIGIN_AVAILABLE_YEARS;
    }
  }
  const serverCacheMeta =
    process.env.NODE_ENV !== "production"
      ? await readPlayerStatsServerCacheMetadata()
      : await unstable_cache(
          async () => readPlayerStatsServerCacheMetadata(),
          ["available-years-server-cache-meta-v1"],
          { revalidate: DAILY_REVALIDATE_SECONDS }
        )();
  if (serverCacheMeta) {
    return serverCacheMeta.years;
  }

  if (process.env.NODE_ENV !== "production") {
    return fetchAvailableYearsFromSupabase();
  }

  return fetchAvailableYearsCached();
}

export async function fetchMatches(years?: string[]): Promise<Match[]> {
  const rawMatches = await fetchAllRows<Record<string, unknown>>("matches", {
    years,
    columns: "match_date,round,team,opponent_team,is_home,score,opponent_score",
  });
  if (rawMatches.length === 0) return [];

  // Only home rows to build match pairs
  const homeRows = rawMatches.filter((m) => m.is_home === 1);
  const seen = new Set<string>();
  const matches: Match[] = [];

  for (const m of homeRows) {
    const matchDate = String(m.match_date ?? "");
    const year = matchDate ? new Date(matchDate).getFullYear().toString() : "";
    const round = roundToSort(m.round as string);
    const roundLabel = roundToLabel(m.round as string);
    const home = String(m.team ?? "").replace(/-/g, " ");
    const away = String(m.opponent_team ?? "").replace(/-/g, " ");

    const dedupeKey = `${matchDate}|${home}|${away}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    matches.push({
      Year: year,
      Round: round ?? 0,
      Round_Label: roundLabel,
      Date: matchDate,
      Home: home,
      Home_Score: Number(m.score ?? 0),
      Away: away,
      Away_Score: Number(m.opponent_score ?? 0),
      Venue: null,
    });
  }

  return matches;
}

async function fetchBettingOddsTableFromSupabase(table: BettingOddsTable): Promise<BettingOddsRow[]> {
  const rawRows = await fetchAllRowsFromSchema<Record<string, unknown>>("public", table);
  return rawRows
    .flatMap((row) => mapBettingRows(table, row))
    .filter(isValidBettingOddsRow)
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.match !== b.match) return a.match.localeCompare(b.match);
      return a.result.localeCompare(b.result);
    });
}

async function fetchBettingOddsTableOrEmpty(table: BettingOddsTable): Promise<BettingOddsRow[]> {
  try {
    return await fetchBettingOddsTableFromSupabase(table);
  } catch (error) {
    console.warn(`Unable to fetch ${table}; rendering that betting market empty.`, error);
    return [];
  }
}

function bettingOddsDateRange(rows: BettingOddsRow[]): { minDate: string; maxDate: string } | null {
  const dates = rows
    .map((row) => row.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];
  return minDate && maxDate ? { minDate, maxDate } : null;
}

async function fetchDiscreteMarketProbabilityRowsFromSupabase(
  rows: BettingOddsRow[],
  requestTimeoutMs?: number
): Promise<DiscreteMarketProbabilityRow[]> {
  const dateRange = bettingOddsDateRange(rows);
  if (!dateRange) return [];

  // Read the model's own view: the summary.discrete_market_probabilities copy is not refreshed.
  const supabase = createServerSupabaseClient("nrl", requestTimeoutMs);
  const fetchMarketRows = async (market: "Line" | "Margin"): Promise<DiscreteMarketProbabilityRow[]> => {
    const marketRows: DiscreteMarketProbabilityRow[] = [];
    let start = 0;

    while (true) {
      const end = start + PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from("discrete_market_probabilities")
        .select("match_date,match,market,selection,outcome_key,line_value,model_probability,generated_at")
        .gte("match_date", dateRange.minDate)
        .lte("match_date", dateRange.maxDate)
        .eq("market", market)
        .range(start, end);

      if (error) {
        throw new Error(`Supabase fetch nrl.discrete_market_probabilities (${market}): ${error.message}`);
      }

      const pageRows = (data ?? []) as unknown as DiscreteMarketProbabilityRow[];
      if (pageRows.length === 0) break;
      marketRows.push(...pageRows);
      if (pageRows.length < PAGE_SIZE) break;
      start += PAGE_SIZE;
    }

    return marketRows;
  };

  const marketRows = await Promise.all([
    fetchMarketRows("Line"),
    fetchMarketRows("Margin"),
  ]);
  return marketRows.flat();
}

function enrichDiscreteMarketRows(
  rows: BettingOddsRow[],
  probabilityRows: DiscreteMarketProbabilityRow[]
): BettingOddsRow[] {
  const lookup = buildDiscreteProbabilityLookup(probabilityRows);
  if (probabilityRows.length > 0) {
    const unmatched = summarizeUnmatchedDiscreteRows(rows, lookup);
    if (unmatched.count > 0) {
      console.warn(
        `No discrete Line/Margin probability matched ${unmatched.count} odds row(s).`,
        unmatched.samples
      );
    }
  }
  return rows.map((row) => applyDiscreteProbabilityToRow(row, lookup));
}

async function fetchPredictionModelRowsFromSupabase(rows: BettingOddsRow[], requestTimeoutMs?: number): Promise<PredictionModelRow[]> {
  const dateRange = bettingOddsDateRange(rows);
  if (!dateRange) return [];

  const supabase = createServerSupabaseClient("nrl", requestTimeoutMs);
  const allRows: PredictionModelRow[] = [];
  let start = 0;
  let select = "url,match_date,match,team,win_prob,pred_margin,pred_margin_model,pred_margin_pre_manual,pred_total,updated_at";

  while (true) {
    const end = start + PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("nrl_predictions")
      .select(select)
      .gte("match_date", dateRange.minDate)
      .lte("match_date", dateRange.maxDate)
      .range(start, end);

    if (error) {
      const message = error.message.toLowerCase();
      if (select.includes("pred_total") && (message.includes("pred_total") || message.includes("column") || message.includes("schema cache"))) {
        select = select.replace(",pred_total", "");
        start = 0;
        allRows.length = 0;
        continue;
      }
      if (select.includes("pred_margin_model") && (message.includes("pred_margin_model") || message.includes("column") || message.includes("schema cache"))) {
        select = select.replace(",pred_margin_model", "");
        start = 0;
        allRows.length = 0;
        continue;
      }
      if (select.includes("pred_margin_pre_manual") && (message.includes("pred_margin_pre_manual") || message.includes("column") || message.includes("schema cache"))) {
        select = select.replace(",pred_margin_pre_manual", "");
        start = 0;
        allRows.length = 0;
        continue;
      }
      throw new Error(`Supabase fetch nrl.nrl_predictions: ${error.message}`);
    }
    const pageRows = (data ?? []) as unknown as PredictionModelRow[];
    if (pageRows.length === 0) break;
    allRows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

function lineupPredictionMatchKey(match: LineupMatch): string {
  return matchKey(match.match);
}

function lineupPredictionTeamKey(team: LineupMatch["homeTeam"]): string {
  return teamJoinKey(team?.team ?? team?.teamName);
}

function signedHomePredictionMargin(raw: PredictionModelRow, homeKey: string, awayKey: string): number | null {
  const predMargin = toNullableFinite(raw.pred_margin_model ?? raw.pred_margin);
  if (predMargin == null) return null;

  const teamKey = teamJoinKey(raw.team);
  if (teamKey === homeKey) return predMargin;
  if (teamKey === awayKey) return -predMargin;

  const predictionHomeKey = predictionHomeTeam(raw);
  const predictionAwayKey = predictionAwayTeam(raw);
  if (predictionHomeKey === homeKey && predictionAwayKey === awayKey) return predMargin;
  if (predictionHomeKey === awayKey && predictionAwayKey === homeKey) return -predMargin;

  return null;
}

function chooseLineupPrediction(
  existing: LineupMatchPrediction | undefined,
  next: LineupMatchPrediction
): LineupMatchPrediction {
  if (!existing) return next;
  const existingUpdatedAt = toUpdatedAtMs(existing.updatedAt);
  const nextUpdatedAt = toUpdatedAtMs(next.updatedAt);
  if (nextUpdatedAt > existingUpdatedAt) return next;
  if (nextUpdatedAt < existingUpdatedAt) return existing;
  const existingCompleteness = Number(existing.predMargin != null) + Number(existing.predTotal != null) + Number(existing.lineupContext != null);
  const nextCompleteness = Number(next.predMargin != null) + Number(next.predTotal != null) + Number(next.lineupContext != null);
  return nextCompleteness >= existingCompleteness ? next : existing;
}

export async function fetchLineupsMatchPredictions(matches: LineupMatch[]): Promise<Record<string, LineupMatchPrediction>> {
  const dateSet = new Set(matches.map((match) => toIsoDate(match.matchDate)).filter(Boolean));
  const dates = [...dateSet].sort();
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];
  if (!minDate || !maxDate) return {};

  const supabase = createServerSupabaseClient("nrl");
  const rows: PredictionModelRow[] = [];
  let start = 0;
  let select = "match_date,match,team,pred_margin,pred_margin_model,pred_total,lineup_context,updated_at";

  while (true) {
    const end = start + PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("nrl_predictions")
      .select(select)
      .gte("match_date", minDate)
      .lte("match_date", maxDate)
      .range(start, end);

    if (error) {
      const message = error.message.toLowerCase();
      if (select.includes("lineup_context") && (message.includes("lineup_context") || message.includes("column") || message.includes("schema cache"))) {
        select = select.replace(",lineup_context", "");
        start = 0;
        rows.length = 0;
        continue;
      }
      if (select.includes("pred_total") && (message.includes("pred_total") || message.includes("column") || message.includes("schema cache"))) {
        select = select.replace(",pred_total", "");
        start = 0;
        rows.length = 0;
        continue;
      }
      if (select.includes("pred_margin_model") && (message.includes("pred_margin_model") || message.includes("column") || message.includes("schema cache"))) {
        select = select.replace(",pred_margin_model", "");
        start = 0;
        rows.length = 0;
        continue;
      }
      throw new Error(`Supabase fetch nrl.nrl_predictions for lineups: ${error.message}`);
    }

    const pageRows = (data ?? []) as unknown as PredictionModelRow[];
    if (pageRows.length === 0) break;
    rows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  const rowsByDateMatch = new Map<string, PredictionModelRow[]>();
  for (const row of rows) {
    const date = toIsoDate(row.match_date);
    const key = matchKey(row.match);
    if (!date || !key) continue;
    const dateMatchKey = `${date}|${key}`;
    rowsByDateMatch.set(dateMatchKey, [...(rowsByDateMatch.get(dateMatchKey) ?? []), row]);
  }

  const predictions: Record<string, LineupMatchPrediction> = {};
  for (const match of matches) {
    const date = toIsoDate(match.matchDate);
    const key = lineupPredictionMatchKey(match);
    const homeKey = lineupPredictionTeamKey(match.homeTeam);
    const awayKey = lineupPredictionTeamKey(match.awayTeam);
    if (!date || !key || !homeKey || !awayKey) continue;

    for (const row of rowsByDateMatch.get(`${date}|${key}`) ?? []) {
      const predMargin = signedHomePredictionMargin(row, homeKey, awayKey);
      const prediction: LineupMatchPrediction = {
        predMargin,
        predTotal: toNullableFinite(row.pred_total),
        lineupContext: row.lineup_context ?? null,
        updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
      };
      predictions[match.matchId] = chooseLineupPrediction(predictions[match.matchId], prediction);
    }
  }

  return predictions;
}

async function fetchTotalPredictionRowsFromSupabase(rows: BettingOddsRow[], requestTimeoutMs?: number): Promise<TotalPredictionRow[]> {
  const dateRange = bettingOddsDateRange(rows);
  if (!dateRange) return [];

  const supabase = createServerSupabaseClient("nrl", requestTimeoutMs);
  const allRows: TotalPredictionRow[] = [];
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("total_predictions")
      .select("*")
      .gte("match_date", dateRange.minDate)
      .lte("match_date", dateRange.maxDate)
      .range(start, end);

    if (error) {
      throw new Error(`Supabase fetch nrl.total_predictions: ${error.message}`);
    }

    const pageRows = (data ?? []) as unknown as TotalPredictionRow[];
    if (pageRows.length === 0) break;
    allRows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

async function fetchMarginOverrideRowsFromSupabase(rows: PredictionModelRow[], requestTimeoutMs?: number): Promise<MarginOverrideRow[]> {
  const urls = Array.from(
    new Set(
      rows
        .map((row) => (typeof row.url === "string" ? row.url.trim() : ""))
        .filter(Boolean)
    )
  );
  if (urls.length === 0) return [];

  const supabase = createServerSupabaseClient("nrl", requestTimeoutMs);
  const allRows: MarginOverrideRow[] = [];
  for (let start = 0; start < urls.length; start += PAGE_SIZE) {
    const chunk = urls.slice(start, start + PAGE_SIZE);
    const { data, error } = await supabase
      .from("result_margin_overrides")
      .select("url,margin_override_points")
      .in("url", chunk);
    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
        return [];
      }
      throw new Error(`Supabase fetch nrl.result_margin_overrides: ${error.message}`);
    }
    allRows.push(...((data ?? []) as unknown as MarginOverrideRow[]));
  }
  return allRows;
}

async function fetchTryscorerPredictionRowsFromSupabase(rows: BettingOddsRow[]): Promise<TryscorerPredictionRow[]> {
  const dateRange = bettingOddsDateRange(rows);
  if (!dateRange) return [];

  const supabase = createServerSupabaseClient("nrl");
  const allRows: TryscorerPredictionRow[] = [];
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("tryscorer_predictions")
      .select("match_date,match,player,anytime_prob,updated_at")
      .gte("match_date", dateRange.minDate)
      .lte("match_date", dateRange.maxDate)
      .range(start, end);

    if (error) {
      throw new Error(`Supabase fetch nrl.tryscorer_predictions: ${error.message}`);
    }

    const pageRows = (data ?? []) as unknown as TryscorerPredictionRow[];
    if (pageRows.length === 0) break;
    allRows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return allRows;
}

async function fetchNamedLineupPlayersForTryscorers(rows: BettingOddsRow[]): Promise<Map<string, Set<string>>> {
  const dateRange = bettingOddsDateRange(rows);
  if (!dateRange) return new Map();

  const supabase = createServerSupabaseClient("nrl");
  const namedPlayersByMatch = new Map<string, Set<string>>();
  let start = 0;

  while (true) {
    const end = start + PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("lineups")
      .select("match_date,match,player")
      .gte("match_date", dateRange.minDate)
      .lte("match_date", dateRange.maxDate)
      .range(start, end);

    if (error) {
      throw new Error(`Supabase fetch nrl.lineups for betting tryscorers: ${error.message}`);
    }

    const pageRows = (data ?? []) as Array<Record<string, unknown>>;
    if (pageRows.length === 0) break;

    for (const row of pageRows) {
      const date = toIsoDate(row.match_date);
      const match = matchKey(row.match);
      const player = normaliseLookupKey(row.player);
      if (!date || !match || !player) continue;

      const key = `${date}|${match}`;
      const players = namedPlayersByMatch.get(key) ?? new Set<string>();
      players.add(player);
      namedPlayersByMatch.set(key, players);
    }

    if (pageRows.length < PAGE_SIZE) break;
    start += PAGE_SIZE;
  }

  return namedPlayersByMatch;
}

function filterTryscorersToNamedLineups(rows: BettingOddsRow[], namedPlayersByMatch: Map<string, Set<string>>): BettingOddsRow[] {
  if (namedPlayersByMatch.size === 0) return rows;

  return rows.filter((row) => {
    const namedPlayers = namedPlayersByMatch.get(`${row.date}|${matchKey(row.match)}`);
    if (!namedPlayers) return true;
    return namedPlayers.has(normaliseLookupKey(row.result));
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function asStringRecord(value: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(asRecord(value)).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  );
}

function teamFormValues(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        const row = asRecord(item);
        return typeof row.result === "string" ? row.result : "";
      })
      .map((item) => item.trim().toUpperCase())
      .filter((item) => item === "W" || item === "L" || item === "D")
      .slice(0, 5);
  }

  if (typeof value === "string") {
    return value
      .trim()
      .toUpperCase()
      .split("")
      .filter((item) => item === "W" || item === "L" || item === "D")
      .slice(0, 5);
  }

  const row = asRecord(value);
  const nested = row.form ?? row.lastFive ?? row.last_five;
  return nested == null ? [] : teamFormValues(nested);
}

function mapBettingSummaryGame(raw: unknown): BettingSummaryGame | null {
  const row = asRecord(raw);
  const matchDate = typeof row.matchDate === "string" ? row.matchDate : "";
  const match = typeof row.match === "string" ? row.match : "";
  const matchKey = typeof row.matchKey === "string" ? row.matchKey : "";
  if (!matchDate || !match || !matchKey) return null;

  return {
    round: typeof row.round === "number" && Number.isFinite(row.round) ? row.round : null,
    matchDate,
    kickoffUtc: typeof row.kickoffUtc === "string" ? row.kickoffUtc : null,
    releaseAtUtc: typeof row.releaseAtUtc === "string" ? row.releaseAtUtc : null,
    matchCentreUrl: typeof row.matchCentreUrl === "string" ? row.matchCentreUrl : null,
    match,
    homeTeam: typeof row.homeTeam === "string" ? row.homeTeam : "",
    awayTeam: typeof row.awayTeam === "string" ? row.awayTeam : "",
    homeTeamKey: typeof row.homeTeamKey === "string" ? row.homeTeamKey : null,
    awayTeamKey: typeof row.awayTeamKey === "string" ? row.awayTeamKey : null,
    matchKey,
    homeLogoUrl: typeof row.homeLogoUrl === "string" ? row.homeLogoUrl : null,
    awayLogoUrl: typeof row.awayLogoUrl === "string" ? row.awayLogoUrl : null,
    homeLastFive: teamFormValues(row.homeLastFive ?? row.home_last_five ?? row.homeTeamLastFive ?? row.home_team_last_five ?? row.homeForm ?? row.home_form),
    awayLastFive: teamFormValues(row.awayLastFive ?? row.away_last_five ?? row.awayTeamLastFive ?? row.away_team_last_five ?? row.awayForm ?? row.away_form),
  };
}

function mapBettingTryscorerForm(value: unknown): BettingTryscorerFormSummary | null {
  const row = asRecord(value);
  const player = typeof row.player === "string" ? row.player : "";
  if (!player) return null;
  const lastFiveSource = row.lastFive ?? row.last_five;
  const opponentLastFiveSource = row.opponentLastFive ?? row.opponent_last_five;
  const lastFive = Array.isArray(lastFiveSource)
    ? lastFiveSource.filter((item): item is number => typeof item === "number" && Number.isFinite(item))
    : [];
  const opponentLastFive = Array.isArray(opponentLastFiveSource)
    ? opponentLastFiveSource.filter((item): item is number => typeof item === "number" && Number.isFinite(item))
    : undefined;
  const gamesPlayed = row.gamesPlayed ?? row.games_played;
  const tries2026 = row.tries2026 ?? row.tries_2026;
  const headImage = row.headImage ?? row.head_image;
  const bodyImage = row.bodyImage ?? row.body_image;
  const teamLogoUrl = row.teamLogoUrl ?? row.team_logo_url;

  return {
    player,
    team: typeof row.team === "string" ? row.team : null,
    position: typeof row.position === "string" ? row.position : null,
    gamesPlayed: typeof gamesPlayed === "number" && Number.isFinite(gamesPlayed) ? gamesPlayed : undefined,
    tries2026: typeof tries2026 === "number" && Number.isFinite(tries2026) ? tries2026 : undefined,
    lastFive,
    opponentLastFive,
    average: typeof row.average === "number" && Number.isFinite(row.average) ? row.average : 0,
    headImage: typeof headImage === "string" ? headImage : null,
    bodyImage: typeof bodyImage === "string" ? bodyImage : null,
    teamLogoUrl: typeof teamLogoUrl === "string" ? teamLogoUrl : null,
  };
}

function emptyBettingPageSummary(): BettingPageSummary {
  return {
    id: "current",
    year: null,
    games: [],
    teamLogos: {},
    playerTeamsByName: {},
    tryscorerFormByPlayer: {},
    tryscorerLastFiveVsOpponentByMatch: {},
    tryscorerKickoffsByMatch: {},
    lineupPlayersByMatch: {},
    teamLastFiveByMatch: {},
    updatedAt: null,
  };
}

function isMissingTeamLastFiveColumnError(error: { message?: string } | null): boolean {
  const message = String(error?.message ?? "").toLowerCase();
  return message.includes("team_last_five_by_match") &&
    (message.includes("schema cache") || message.includes("column"));
}

export async function fetchBettingPageSummaryFromSupabase(): Promise<BettingPageSummary> {
  const supabase = createServerSupabaseClient("summary");
  const selectWithTeamForm = "id,year,games,team_logos,player_teams_by_name,tryscorer_form_by_player,tryscorer_last_five_vs_opponent_by_match,tryscorer_kickoffs_by_match,lineup_players_by_match,team_last_five_by_match,updated_at";
  const selectWithoutTeamForm = "id,year,games,team_logos,player_teams_by_name,tryscorer_form_by_player,tryscorer_last_five_vs_opponent_by_match,tryscorer_kickoffs_by_match,lineup_players_by_match,updated_at";
  const primary = await supabase
    .from("betting_page_summary")
    .select(selectWithTeamForm)
    .eq("id", "current")
    .maybeSingle();
  let data = primary.data as Record<string, unknown> | null;
  let error = primary.error;

  if (error && isMissingTeamLastFiveColumnError(error)) {
    const fallback = await supabase
      .from("betting_page_summary")
      .select(selectWithoutTeamForm)
      .eq("id", "current")
      .maybeSingle();
    data = fallback.data as Record<string, unknown> | null;
    error = fallback.error;
  }

  if (error) throw new Error(`Supabase fetch summary.betting_page_summary: ${error.message}`);
  if (!data) return emptyBettingPageSummary();

  const row = data;
  const tryscorerFormByPlayer = Object.fromEntries(
    Object.entries(asRecord(row.tryscorer_form_by_player)).flatMap(([key, value]) => {
      const mapped = mapBettingTryscorerForm(value);
      if (!mapped) return [];
      const normalizedKey = normaliseLookupKey(key);
      const normalizedPlayerKey = normaliseLookupKey(mapped.player);
      return [
        [key, mapped],
        ...(normalizedKey && normalizedKey !== key ? [[normalizedKey, mapped] as const] : []),
        ...(normalizedPlayerKey && normalizedPlayerKey !== key && normalizedPlayerKey !== normalizedKey ? [[normalizedPlayerKey, mapped] as const] : []),
      ];
    })
  );

  return {
    id: typeof row.id === "string" ? row.id : "current",
    year: typeof row.year === "number" && Number.isFinite(row.year) ? row.year : null,
    games: Array.isArray(row.games) ? row.games.flatMap((game) => {
      const mapped = mapBettingSummaryGame(game);
      return mapped ? [mapped] : [];
    }) : [],
    teamLogos: asStringRecord(row.team_logos),
    playerTeamsByName: asStringRecord(row.player_teams_by_name),
    tryscorerFormByPlayer,
    tryscorerLastFiveVsOpponentByMatch: asRecord(row.tryscorer_last_five_vs_opponent_by_match),
    tryscorerKickoffsByMatch: asStringRecord(row.tryscorer_kickoffs_by_match),
    lineupPlayersByMatch: asRecord(row.lineup_players_by_match),
    teamLastFiveByMatch: Object.fromEntries(
      Object.entries(asRecord(row.team_last_five_by_match)).flatMap(([key, value]) => {
        const form = teamFormValues(value);
        return form.length > 0 ? [[key, form] as const] : [];
      })
    ),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : null,
  };
}

export async function fetchBettingPageSummary(): Promise<BettingPageSummary> {
  try {
    return await fetchBettingPageSummaryFromSupabase();
  } catch (error) {
    console.warn("Unable to fetch betting page summary; rendering betting page with live odds only.", error);
    return emptyBettingPageSummary();
  }
}

function fetchJsonViaHttps<T>(url: string, headers: Record<string, string>): Promise<T> {
  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const request = httpsRequest({
      family: 4,
      headers,
      hostname: parsedUrl.hostname,
      method: "GET",
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      protocol: parsedUrl.protocol,
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if ((response.statusCode ?? 500) < 200 || (response.statusCode ?? 500) >= 300) {
          reject(new Error(`Supabase REST fetch failed: ${response.statusCode} ${response.statusMessage ?? ""}`.trim()));
          return;
        }
        try {
          resolve(JSON.parse(body) as T);
        } catch (error) {
          reject(error);
        }
      });
    });
    request.setTimeout(BETTING_SUMMARY_SNAPSHOT_REQUEST_TIMEOUT_MS, () => {
      request.destroy(new Error("Supabase REST fetch timed out"));
    });
    request.on("error", reject);
    request.end();
  });
}

async function fetchBettingOddsSnapshotSummaryRowFromRest(): Promise<Record<string, unknown>> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing Supabase environment variables for betting odds summary REST fetch");
  }

  const select = encodeURIComponent("id,h2h,line,margin,total,tryscorer,generated_at,updated_at");
  const rows = await fetchJsonViaHttps<Record<string, unknown>[]>(
    `${supabaseUrl}/rest/v1/betting_odds_snapshot?select=${select}&id=eq.current&limit=1`,
    {
      "Accept-Profile": "summary",
      apikey: serviceRoleKey,
      authorization: `Bearer ${serviceRoleKey}`,
    }
  );
  const row = rows[0];
  if (!row) throw new Error("Supabase REST fetch summary.betting_odds_snapshot: current row not found");
  return row;
}

/**
 * `requireModels` makes a failed H2H or Line/Margin model fetch throw instead of returning odds
 * without model values, so the prepared-snapshot refresh keeps the previous good snapshot.
 */
export async function fetchBettingOddsSnapshotFromSummary(
  enrichmentTimeoutMs = BETTING_MODEL_ENRICHMENT_TIMEOUT_MS,
  { requireModels = false }: { requireModels?: boolean } = {}
): Promise<BettingOddsSnapshot> {
  const row = await fetchBettingOddsSnapshotSummaryRowFromRest();
  const summaryHasMargin = Object.prototype.hasOwnProperty.call(row, "margin");
  const summaryMargin = summaryHasMargin ? mapBettingSnapshotRows(row.margin, "Margin") : [];
  const marginPromise = summaryMargin.length > 0
    ? Promise.resolve(summaryMargin)
    : fetchBettingOddsTableOrEmpty("NRL Margin Odds");
  const snapshot = {
    h2h: mapBettingSnapshotRows(row.h2h, "H2H"),
    line: mapBettingSnapshotRows(row.line, "Line"),
    margin: summaryMargin,
    total: mapBettingSnapshotRows(row.total, "Total"),
    tryscorer: mapBettingSnapshotRows(row.tryscorer, "Tryscorer"),
    generatedAt: toNullableString(row.generated_at) ?? toNullableString(row.updated_at) ?? new Date().toISOString(),
  };
  const predictionRowsPromise = fetchPredictionModelRowsFromSupabase(snapshot.h2h, enrichmentTimeoutMs).catch((error) => {
    if (requireModels) throw error;
    console.warn("Unable to enrich summary H2H odds with prediction rows; preserving snapshot model values.", error);
    return [];
  });
  const marginOverridesPromise = predictionRowsPromise.then((predictionRows) =>
    fetchMarginOverrideRowsFromSupabase(predictionRows, enrichmentTimeoutMs)
  ).catch((error) => {
    console.warn("Unable to fetch betting margin overrides for summary odds; using saved prediction margins.", error);
    return [];
  });
  const [margin, predictionRows, totalPredictionRows, marginOverrideRows] = await Promise.all([
    marginPromise,
    predictionRowsPromise,
    fetchTotalPredictionRowsFromSupabase(snapshot.total, enrichmentTimeoutMs).catch((error) => {
      console.warn("Unable to enrich summary total odds with prediction rows; preserving snapshot model values.", error);
      return [];
    }),
    marginOverridesPromise,
  ]);
  const discreteProbabilityRows = await fetchDiscreteMarketProbabilityRowsFromSupabase(
    [...snapshot.line, ...margin],
    enrichmentTimeoutMs
  ).catch((error) => {
    if (requireModels) throw error;
    console.warn("Unable to fetch nrl.discrete_market_probabilities; Line and Margin models are unavailable.", error);
    return [];
  });
  const predictionLookup = buildPredictionLookup(predictionRows, marginOverrideRows);
  const totalPredictionLookup = buildTotalPredictionLookup(totalPredictionRows);

  return {
    ...snapshot,
    line: enrichDiscreteMarketRows(snapshot.line, discreteProbabilityRows),
    margin: enrichDiscreteMarketRows(margin, discreteProbabilityRows),
    h2h: snapshot.h2h.map((oddsRow) => {
      const enriched = applyPredictionModelToRow(oddsRow, predictionLookup);
      return enriched.model == null && oddsRow.model != null ? oddsRow : enriched;
    }),
    total: snapshot.total.map((oddsRow) => {
      const enriched = applyTotalPredictionModelToRow(oddsRow, totalPredictionLookup);
      return enriched.model == null && oddsRow.model != null ? oddsRow : enriched;
    }),
  };
}

export async function fetchBettingOddsSnapshotFromRawTables(): Promise<BettingOddsSnapshot> {
  const [nrlH2hRaw, nrlLineRaw, marginRaw, nrlTotalRaw, tryscorer, internationalH2h, internationalLine, internationalTotal] = await Promise.all([
    fetchBettingOddsTableOrEmpty("NRL Odds"),
    fetchBettingOddsTableOrEmpty("NRL Line Odds"),
    fetchBettingOddsTableOrEmpty("NRL Margin Odds"),
    fetchBettingOddsTableOrEmpty("NRL Total Odds"),
    fetchBettingOddsTableOrEmpty("NRL Tryscorers"),
    fetchBettingOddsTableOrEmpty("Rugby League Internationals Odds"),
    fetchBettingOddsTableOrEmpty("Rugby League Internationals Line Odds"),
    fetchBettingOddsTableOrEmpty("Rugby League Internationals Total Odds"),
  ]);
  const h2hRaw = [...internationalH2h, ...nrlH2hRaw];
  const lineRaw = [...internationalLine, ...nrlLineRaw];
  const totalRaw = [...internationalTotal, ...nrlTotalRaw];
  const predictionRows = await fetchPredictionModelRowsFromSupabase(h2hRaw).catch((error) => {
    console.warn("Unable to fetch betting prediction rows; rendering odds without model values.", error);
    return [];
  });
  const totalPredictionRows = await fetchTotalPredictionRowsFromSupabase(totalRaw).catch((error) => {
    console.warn("Unable to fetch betting total prediction rows; rendering total odds without model values.", error);
    return [];
  });
  const marginOverrideRows = await fetchMarginOverrideRowsFromSupabase(predictionRows).catch((error) => {
    console.warn("Unable to fetch betting margin overrides; using saved prediction margins.", error);
    return [];
  });
  const tryscorerPredictionRows = await fetchTryscorerPredictionRowsFromSupabase(tryscorer).catch((error) => {
    console.warn("Unable to fetch betting tryscorer prediction rows; rendering try scorer odds without model values.", error);
    return [];
  });
  const discreteProbabilityRows = await fetchDiscreteMarketProbabilityRowsFromSupabase([
    ...lineRaw,
    ...marginRaw,
  ]).catch((error) => {
    console.warn("Unable to fetch nrl.discrete_market_probabilities; Line and Margin models are unavailable.", error);
    return [];
  });
  const namedLineupPlayersByMatch = await fetchNamedLineupPlayersForTryscorers(tryscorer).catch((error) => {
    console.warn("Unable to fetch betting lineup players; rendering try scorer odds without lineup filtering.", error);
    return new Map<string, Set<string>>();
  });
  const predictionLookup = buildPredictionLookup(predictionRows, marginOverrideRows);
  const totalPredictionLookup = buildTotalPredictionLookup(totalPredictionRows);
  const tryscorerPredictionLookup = buildTryscorerPredictionLookup(tryscorerPredictionRows);
  const namedTryscorers = filterTryscorersToNamedLineups(tryscorer, namedLineupPlayersByMatch);
  const h2h = h2hRaw.map((row) => applyPredictionModelToRow(row, predictionLookup));
  const line = enrichDiscreteMarketRows(lineRaw, discreteProbabilityRows);
  const margin = enrichDiscreteMarketRows(marginRaw, discreteProbabilityRows);
  const total = totalRaw.map((row) => applyTotalPredictionModelToRow(row, totalPredictionLookup));

  return {
    h2h,
    line,
    margin,
    total,
    tryscorer: namedTryscorers.map((row) => applyTryscorerPredictionModelToRow(row, tryscorerPredictionLookup)),
    generatedAt: new Date().toISOString(),
  };
}

export async function fetchBettingOddsSnapshot(): Promise<BettingOddsSnapshot> {
  try {
    return await fetchBettingOddsSnapshotFromSummary();
  } catch (error) {
    console.warn("Unable to fetch summary betting odds snapshot; falling back to raw odds tables.", error);
    try {
      return await fetchBettingOddsSnapshotFromRawTables();
    } catch (rawError) {
      console.warn("Unable to fetch betting odds snapshot; using empty odds lists.", rawError);
      return {
        h2h: [],
        line: [],
        margin: [],
        total: [],
        tryscorer: [],
        generatedAt: new Date().toISOString(),
      };
    }
  }
}

export async function fetchCasualtyWardForPlayer(playerName: string): Promise<CasualtyWardRecord[]> {
  const name = playerName.trim();
  if (!name) return [];
  const searchNames = casualtyWardPlayerSearchNames(name);

  const supabase = createServerSupabaseClient("nrl");
  const { data, error } = await supabase
    .from("casualty_ward")
    .select("player, team, injury, return_date, source_url, scraped_at")
    .in("player", searchNames)
    .order("scraped_at", { ascending: false })
    .limit(5);

  if (error) {
    console.warn(`Unable to fetch casualty ward rows for ${name}; using empty set.`, error);
    return [];
  }

  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    player: toNullableString(row.player) ?? name,
    team: toNullableString(row.team),
    position: toNullableString(row.position),
    injury: toNullableString(row.injury),
    returnDate: toNullableString(row.return_date),
    games: toFiniteNumber(row.games),
    averageFantasy: toFiniteNumber(row.average_fantasy),
    sourceUrl: toNullableString(row.source_url),
    scrapedAt: toNullableString(row.scraped_at),
  }));
}

export async function fetchRelevantCasualtyWardOuts({
  team,
  position,
  excludePlayer,
}: {
  team: string | null | undefined;
  position: string | null | undefined;
  excludePlayer?: string | null;
}): Promise<CasualtyWardRecord[]> {
  const teamName = team?.trim();
  const positionName = position?.trim();
  if (!teamName || !positionName) return [];

  const supabase = createServerSupabaseClient("nrl");
  let query = supabase
    .from("casualty_ward")
    .select("player, team, position, injury, return_date, games, average_fantasy, source_url, scraped_at")
    .order("average_fantasy", { ascending: false })
    .limit(200);

  if (excludePlayer?.trim()) {
    query = query.neq("player", excludePlayer.trim());
  }

  const { data, error } = await query;
  if (error) {
    console.warn(`Unable to fetch relevant casualty ward outs for ${teamName} ${positionName}; using empty set.`, error);
    return [];
  }

  return ((data ?? []) as Record<string, unknown>[])
    .map((row) => ({
      player: toNullableString(row.player) ?? "",
      team: toNullableString(row.team),
      position: toNullableString(row.position),
      injury: toNullableString(row.injury),
      returnDate: toNullableString(row.return_date),
      games: toFiniteNumber(row.games),
      averageFantasy: toFiniteNumber(row.average_fantasy),
      sourceUrl: toNullableString(row.source_url),
      scrapedAt: toNullableString(row.scraped_at),
    }))
    .filter((row) => isRelevantOutsTeamMatch(row.team, teamName) && isRelevantOutsPositionMatch(row.position, positionName))
    .slice(0, 8);
}

export async function fetchRelevantCasualtyWardOutCandidates(): Promise<CasualtyWardRecord[]> {
  const supabase = createServerSupabaseClient("nrl");
  const { data, error } = await supabase
    .from("casualty_ward")
    .select("player, team, position, injury, return_date, games, average_fantasy, source_url, scraped_at")
    .order("average_fantasy", { ascending: false })
    .limit(500);

  if (error) {
    console.warn("Unable to fetch relevant casualty ward out candidates; using empty set.", error);
    return [];
  }

  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    player: toNullableString(row.player) ?? "",
    team: toNullableString(row.team),
    position: toNullableString(row.position),
    injury: toNullableString(row.injury),
    returnDate: toNullableString(row.return_date),
    games: toFiniteNumber(row.games),
    averageFantasy: toFiniteNumber(row.average_fantasy),
    sourceUrl: toNullableString(row.source_url),
    scrapedAt: toNullableString(row.scraped_at),
  }));
}

export async function fetchOriginChances(): Promise<OriginChanceRecord[]> {
  const supabase = createServerSupabaseClient("nrl");
  const lineupCutoffUtc = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from("origin_lineups")
    .select("player, match_date, created_at, scraped_at")
    .gte("match_date", lineupCutoffUtc)
    .order("match_date", { ascending: true })
    .order("player", { ascending: true })
    .limit(1000);

  if (error) {
    console.warn("Unable to fetch upcoming Origin lineup rows; falling back to Origin chances.", error);
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  const latestMatchDate = rows.map((row) => toNullableString(row.match_date)).find(Boolean) ?? null;
  const seenPlayers = new Set<string>();

  const lineupRecords = rows.flatMap((row) => {
    if (latestMatchDate && toNullableString(row.match_date) !== latestMatchDate) return [];

    const player = toNullableString(row.player);
    if (!player) return [];

    const playerKey = normaliseLookupKey(player);
    if (!playerKey || seenPlayers.has(playerKey)) return [];
    seenPlayers.add(playerKey);

    return [{
      player,
      createdAt: toNullableString(row.created_at),
      updatedAt: toNullableString(row.scraped_at),
    }];
  });

  if (lineupRecords.length > 0) return lineupRecords;

  const { data: chanceData, error: chanceError } = await supabase
    .from("origin_chances")
    .select("player, created_at, updated_at")
    .order("player", { ascending: true })
    .limit(1000);

  if (chanceError) {
    console.warn("Unable to fetch Origin chances; using empty set.", chanceError);
    return [];
  }

  const seenChancePlayers = new Set<string>();
  return ((chanceData ?? []) as Record<string, unknown>[]).flatMap((row) => {
    const player = toNullableString(row.player);
    if (!player) return [];

    const playerKey = normaliseLookupKey(player);
    if (!playerKey || seenChancePlayers.has(playerKey)) return [];
    seenChancePlayers.add(playerKey);

    return [{
      player,
      createdAt: toNullableString(row.created_at),
      updatedAt: toNullableString(row.updated_at),
    }];
  });
}

function mapFantasyPlayerCardSummary(row: Record<string, unknown>): FantasyPlayerCardSummary | null {
  const player = toNullableString(row.player) ?? toNullableString(row.name);
  if (!player) return null;

  return {
    playerId:
      toFiniteNumber(row.player_id) ??
      toFiniteNumber(row.fantasy_player_id) ??
      toFiniteNumber(row.nrl_fantasy_id),
    player,
    localName: toNullableString(row.local_name) ?? toNullableString(row.stats_player),
    team: toNullableString(row.team),
    position: toNullableString(row.position) ?? toNullableString(row.position_label),
    weeklyChange: toFiniteNumber(row.weekly_change) ?? toFiniteNumber(row.ownership_delta),
    pricedAt: toFiniteNumber(row.priced_at),
    avg2026: toFiniteNumber(row.avg_2026) ?? toFiniteNumber(row.average_2026),
    last3: toFiniteNumber(row.last3) ?? toFiniteNumber(row.last_3) ?? toFiniteNumber(row.l3_average),
    ppm: toFiniteNumber(row.ppm),
    projection: toFiniteNumber(row.projection),
    value: toFiniteNumber(row.value),
    breakeven: toFiniteNumber(row.breakeven) ?? toFiniteNumber(row.be),
    gamesPlayed: toFiniteNumber(row.games_played) ?? toFiniteNumber(row.games),
    price: toFiniteNumber(row.price) ?? toFiniteNumber(row.cost),
    ownedBy: toFiniteNumber(row.owned_by) ?? toFiniteNumber(row.own_percent),
    nextMajorByeRound: toFiniteNumber(row.next_major_bye_round),
    playsNextMajorBye: toNullableBoolean(row.plays_next_major_bye),
    originChance: toNullableBoolean(row.origin_chance),
    updatedAt: toNullableString(row.updated_at),
  };
}

function jsonRecord<T>(value: unknown): Record<string, T> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, T> : {};
}

function jsonArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

interface FetchFantasyPlayerCardSummariesOptions {
  limit?: number
  orderBy?: "player" | "weeklyChangeDesc"
  requirePositiveWeeklyChange?: boolean
}

async function fetchFantasyPlayerCardSummariesFromSupabase(
  options: FetchFantasyPlayerCardSummariesOptions = {}
): Promise<FantasyPlayerCardSummary[]> {
  const { limit = 1000, orderBy = "player", requirePositiveWeeklyChange = false } = options
  const supabase = createServerSupabaseClient("summary");
  let query = supabase
    .from("fantasy_player_card_summary")
    .select("*")

  if (requirePositiveWeeklyChange) {
    query = query.gt("weekly_change", 0)
  }

  query = orderBy === "weeklyChangeDesc"
    ? query
      .order("weekly_change", { ascending: false, nullsFirst: false })
      .order("price", { ascending: false, nullsFirst: false })
    : query.order("player", { ascending: true })

  const { data, error } = await query.limit(limit);

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
      return [];
    }
    throw new Error(`Supabase fetch summary.fantasy_player_card_summary: ${error.message}`);
  }

  return ((data ?? []) as Record<string, unknown>[])
    .map(mapFantasyPlayerCardSummary)
    .filter((row): row is FantasyPlayerCardSummary => row !== null);
}

function mapLineupPlayerTryHistoryRow(row: Record<string, unknown>): [string, PlayerTryHistory[string]] | null {
  const key = toNullableString(row.player_key);
  if (!key || !Array.isArray(row.history)) return null;

  const history = row.history
    .map((entry): PlayerTryHistory[string][number] | null => {
      if (!entry || typeof entry !== "object") return null;
      const record = entry as Record<string, unknown>;
      const tries = toFiniteNumber(record.tries);
      const round = toFiniteNumber(record.round);
      return {
        team: toNullableString(record.team) ?? "",
        opponent: toNullableString(record.opponent),
        tries: tries ?? 0,
        year: toNullableString(record.year) ?? "",
        round: round == null ? 0 : Math.trunc(round),
      };
    })
    .filter((entry): entry is PlayerTryHistory[string][number] => entry !== null);

  return [key, history];
}

async function fetchLineupPlayerTryHistorySummaryFromSupabase(): Promise<PlayerTryHistory> {
  const supabase = createServerSupabaseClient("summary");
  const { data, error } = await supabase
    .from("lineup_player_try_history_summary")
    .select("player_key,history")
    .limit(1000);

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
      return {};
    }
    throw new Error(`Supabase fetch summary.lineup_player_try_history_summary: ${error.message}`);
  }

  return Object.fromEntries(
    ((data ?? []) as Record<string, unknown>[])
      .map(mapLineupPlayerTryHistoryRow)
      .filter((entry): entry is [string, PlayerTryHistory[string]] => entry !== null)
  );
}

const fetchLineupPlayerTryHistorySummaryCached = unstable_cache(
  async (): Promise<PlayerTryHistory> => fetchLineupPlayerTryHistorySummaryFromSupabase(),
  ["lineup-player-try-history-summary-v1"],
  { revalidate: 300 }
);

export async function fetchLineupPlayerTryHistorySummary(): Promise<PlayerTryHistory> {
  try {
    if (process.env.NODE_ENV !== "production") {
      return await fetchLineupPlayerTryHistorySummaryFromSupabase();
    }
    return await fetchLineupPlayerTryHistorySummaryCached();
  } catch (error) {
    console.warn("Unable to fetch lineup player try history summary.", error);
    return {};
  }
}

function mapLineupsPageSummary(row: Record<string, unknown>): LineupsPageSummary | null {
  const year = toFiniteNumber(row.year);
  const round = toNullableString(row.round);
  if (year == null || !round) return null;

  return {
    year: Math.trunc(year),
    round,
    roundOptions: jsonArray<LineupRoundOption>(row.round_options),
    matches: jsonArray<LineupMatch>(row.matches),
    matchStats: jsonRecord<LineupMatchStats>(row.match_stats),
    teamLogos: jsonRecord<string>(row.team_logos),
    tryscorerOdds: jsonRecord<LineupTryscorerOdds>(row.tryscorer_odds),
    sportsbetOdds: jsonRecord<LineupSportsbetOdds>(row.sportsbet_odds),
    casualtyWardOuts: jsonRecord<LineupCasualtyOut[]>(row.casualty_ward_outs),
    playerAverages: jsonRecord<Record<string, number>>(row.player_averages),
    positionPpmBaselines: jsonRecord<number>(row.position_ppm_baselines),
    playerTryHistory: jsonRecord<PlayerTryHistory[string]>(row.player_try_history),
    updatedAt: toNullableString(row.updated_at),
  };
}

function mapLineupsPageShellSummary(row: Record<string, unknown>): LineupsPageShellSummary | null {
  const year = toFiniteNumber(row.year);
  const round = toNullableString(row.round);
  if (year == null || !round) return null;

  return {
    year: Math.trunc(year),
    round,
    roundOptions: jsonArray<LineupRoundOption>(row.round_options),
    matches: jsonArray<LineupMatch>(row.matches),
    teamLogos: jsonRecord<string>(row.team_logos),
    sportsbetOdds: jsonRecord<LineupSportsbetOdds>(row.sportsbet_odds),
    updatedAt: toNullableString(row.updated_at),
  };
}

function mapStatsinsiderTryChart(row: Record<string, unknown>): StatsinsiderTryChart | null {
  const team = toNullableString(row.team);
  const round = toFiniteNumber(row.round);
  if (!team || round == null) return null;

  return {
    team,
    round: Math.trunc(round),
    leftScored: toFiniteNumber(row.l_scored) ?? 0,
    middleScored: toFiniteNumber(row.m_scored) ?? 0,
    rightScored: toFiniteNumber(row.r_scored) ?? 0,
    leftConceded: toFiniteNumber(row.l_conceded) ?? 0,
    middleConceded: toFiniteNumber(row.m_conceded) ?? 0,
    rightConceded: toFiniteNumber(row.r_conceded) ?? 0,
    leftScoredPct: toFiniteNumber(row.l_scored_perc) ?? 0,
    middleScoredPct: toFiniteNumber(row.m_scored_perc) ?? 0,
    rightScoredPct: toFiniteNumber(row.r_scored_perc) ?? 0,
    leftConcededPct: toFiniteNumber(row.l_conceded_perc) ?? 0,
    middleConcededPct: toFiniteNumber(row.m_conceded_perc) ?? 0,
    rightConcededPct: toFiniteNumber(row.r_conceded_perc) ?? 0,
    runScored: toFiniteNumber(row.run_scored) ?? 0,
    kickScored: toFiniteNumber(row.kick_scored) ?? 0,
    interceptScored: toFiniteNumber(row.int_scored) ?? 0,
    runConceded: toFiniteNumber(row.run_conceded) ?? 0,
    kickConceded: toFiniteNumber(row.kick_conceded) ?? 0,
    interceptConceded: toFiniteNumber(row.int_conceded) ?? 0,
    runScoredPct: toFiniteNumber(row.run_scored_perc) ?? 0,
    kickScoredPct: toFiniteNumber(row.kick_scored_perc) ?? 0,
    interceptScoredPct: toFiniteNumber(row.int_scored_perc) ?? 0,
    runConcededPct: toFiniteNumber(row.run_conceded_perc) ?? 0,
    kickConcededPct: toFiniteNumber(row.kick_conceded_perc) ?? 0,
    interceptConcededPct: toFiniteNumber(row.int_conceded_perc) ?? 0,
  };
}

const LINEUPS_PAGE_SHELL_COLUMNS = "year,round,round_options,matches,team_logos,sportsbet_odds,updated_at";

async function fetchLineupsPageSummaryFromSupabase(year: number, round: string): Promise<LineupsPageSummary | null> {
  const supabase = createServerSupabaseClient("summary");
  const { data, error } = await supabase
    .from("lineups_page_summary")
    .select("*")
    .eq("year", year)
    .eq("round", round)
    .maybeSingle();

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
      return null;
    }
    throw new Error(`Supabase fetch summary.lineups_page_summary: ${error.message}`);
  }

  return data ? mapLineupsPageSummary(data as Record<string, unknown>) : null;
}

async function fetchLineupsPageShellSummaryFromSupabase(year: number, round: string): Promise<LineupsPageShellSummary | null> {
  const supabase = createServerSupabaseClient("summary");
  const { data, error } = await supabase
    .from("lineups_page_summary")
    .select(LINEUPS_PAGE_SHELL_COLUMNS)
    .eq("year", year)
    .eq("round", round)
    .maybeSingle();

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
      return null;
    }
    throw new Error(`Supabase fetch summary.lineups_page_summary shell: ${error.message}`);
  }

  return data ? mapLineupsPageShellSummary(data as Record<string, unknown>) : null;
}

async function fetchLatestLineupsPageShellSummaryFromSupabase(year: number): Promise<LineupsPageShellSummary | null> {
  const supabase = createServerSupabaseClient("summary");
  const { data, error } = await supabase
    .from("lineups_page_summary")
    .select(LINEUPS_PAGE_SHELL_COLUMNS)
    .eq("year", year)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
      return null;
    }
    throw new Error(`Supabase fetch latest summary.lineups_page_summary shell: ${error.message}`);
  }

  return data ? mapLineupsPageShellSummary(data as Record<string, unknown>) : null;
}

export async function fetchLineupsPageSummary(year: number, round: string): Promise<LineupsPageSummary | null> {
  const key = `${year}:${round}`;
  try {
    if (process.env.NODE_ENV !== "production") {
      return await fetchLineupsPageSummaryFromSupabase(year, round);
    }
    return await unstable_cache(
      async () => fetchLineupsPageSummaryFromSupabase(year, round),
      ["lineups-page-summary-v1", key],
      { revalidate: 300 }
    )();
  } catch (error) {
    console.warn("Unable to fetch lineups page summary.", error);
    return null;
  }
}

export async function fetchLineupsPageShellSummary(year: number, round: string): Promise<LineupsPageShellSummary | null> {
  try {
    return await fetchLineupsPageShellSummaryFromSupabase(year, round);
  } catch (error) {
    console.warn("Unable to fetch lineups page shell summary.", error);
    return null;
  }
}

export async function fetchLatestLineupsPageShellSummary(year: number): Promise<LineupsPageShellSummary | null> {
  try {
    return await fetchLatestLineupsPageShellSummaryFromSupabase(year);
  } catch (error) {
    console.warn("Unable to fetch latest lineups page shell summary.", error);
    return null;
  }
}

export async function fetchStatsinsiderTryCharts(
  year: number,
  maxRound?: number | null
): Promise<Record<string, StatsinsiderTryChart>> {
  try {
    const supabase = createServerSupabaseClient("nrl");
    let query = supabase
      .from("statsinsider_try_charts")
      .select(
        [
          "team",
          "round",
          "l_scored",
          "m_scored",
          "r_scored",
          "l_conceded",
          "m_conceded",
          "r_conceded",
          "l_scored_perc",
          "m_scored_perc",
          "r_scored_perc",
          "l_conceded_perc",
          "m_conceded_perc",
          "r_conceded_perc",
          "run_scored",
          "kick_scored",
          "int_scored",
          "run_conceded",
          "kick_conceded",
          "int_conceded",
          "run_scored_perc",
          "kick_scored_perc",
          "int_scored_perc",
          "run_conceded_perc",
          "kick_conceded_perc",
          "int_conceded_perc",
        ].join(",")
      )
      .eq("year", year)
      .order("round", { ascending: false });

    if (maxRound != null && Number.isFinite(maxRound)) query = query.lte("round", Math.trunc(maxRound));

    const { data, error } = await query.limit(200);
    if (error) throw new Error(`Supabase fetch nrl.statsinsider_try_charts: ${error.message}`);

    const byTeam: Record<string, StatsinsiderTryChart> = {};
    for (const row of (data ?? []) as unknown as Record<string, unknown>[]) {
      const chart = mapStatsinsiderTryChart(row);
      if (chart && !byTeam[chart.team]) byTeam[chart.team] = chart;
    }
    return byTeam;
  } catch (error) {
    console.warn("Unable to fetch Stats Insider try charts.", error);
    return {};
  }
}

function lineupsPlayerKeys(match: LineupMatch): string[] {
  const players = [
    ...(match.homeTeam?.players ?? []),
    ...(match.awayTeam?.players ?? []),
  ];
  return [...new Set(players.map((player) => normaliseLookupKey(player.player)).filter(Boolean))];
}

function filterRecordByKeys<T>(record: Record<string, T>, keys: Iterable<string>): Record<string, T> {
  const filtered: Record<string, T> = {};
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(record, key)) filtered[key] = record[key];
  }
  return filtered;
}

const LINEUP_PLAYER_AVERAGE_COLUMNS = [
  "player",
  "match_date",
  "tries",
  "try_assists",
  "all_run_metres",
  "post_contact_metres",
  "tackles_made",
  "missed_tackles",
  "ineffective_tackles",
  "line_breaks",
  "line_break_assists",
  "errors",
  "receipts",
  "tackle_breaks",
  "offloads",
].join(",");

type PlayerAverageAccumulator = {
  games: number;
  tries: number;
  tryAssists: number;
  allRunMetres: number;
  postContactMetres: number;
  tacklesMade: number;
  missedTackles: number;
  ineffectiveTackles: number;
  lineBreaks: number;
  lineBreakAssists: number;
  errors: number;
  receipts: number;
  tackleBreaks: number;
  offloads: number;
}

function emptyPlayerAverageAccumulator(): PlayerAverageAccumulator {
  return {
    games: 0,
    tries: 0,
    tryAssists: 0,
    allRunMetres: 0,
    postContactMetres: 0,
    tacklesMade: 0,
    missedTackles: 0,
    ineffectiveTackles: 0,
    lineBreaks: 0,
    lineBreakAssists: 0,
    errors: 0,
    receipts: 0,
    tackleBreaks: 0,
    offloads: 0,
  };
}

function averageAccumulatorToRecord(accumulator: PlayerAverageAccumulator): Record<string, number> {
  const games = accumulator.games || 1;
  const tackleAttempts = accumulator.tacklesMade + accumulator.missedTackles + accumulator.ineffectiveTackles;
  return {
    Tries: accumulator.tries / games,
    "Try Assists": accumulator.tryAssists / games,
    "All Run Metres": accumulator.allRunMetres / games,
    "Post Contact Metres": accumulator.postContactMetres / games,
    "Tackles Made": accumulator.tacklesMade / games,
    "Tackle Efficiency": tackleAttempts > 0 ? (accumulator.tacklesMade / tackleAttempts) * 100 : 0,
    "Line Breaks": accumulator.lineBreaks / games,
    "Line Break Assists": accumulator.lineBreakAssists / games,
    Errors: accumulator.errors / games,
    Receipts: accumulator.receipts / games,
    "Tackle Breaks": accumulator.tackleBreaks / games,
    Offloads: accumulator.offloads / games,
    "Missed Tackles": accumulator.missedTackles / games,
  };
}

async function fetchPlayerAveragesFromStatsTable(
  table: "player_stats" | "origin_player_stats",
  playerNames: string[],
  year?: number
): Promise<Record<string, Record<string, number>>> {
  const names = [...new Set(playerNames.map((name) => name.trim()).filter(Boolean))];
  if (names.length === 0) return {};

  const supabase = createServerSupabaseClient("nrl");
  let query = supabase
    .from(table)
    .select(LINEUP_PLAYER_AVERAGE_COLUMNS)
    .in("player", names);

  if (year != null) {
    query = query.gte("match_date", `${year}-01-01`).lt("match_date", `${year + 1}-01-01`);
  }

  const { data, error } = await query
    .order("match_date", { ascending: false })
    .limit(5000);
  if (error) {
    console.warn(`Unable to fetch nrl.${table} player averages.`, error);
    return {};
  }

  const accumulators = new Map<string, PlayerAverageAccumulator>();
  for (const row of ((data ?? []) as unknown as Record<string, unknown>[])) {
    const player = toNullableString(row.player);
    if (!player) continue;
    const key = normaliseLookupKey(player);
    const accumulator = accumulators.get(key) ?? emptyPlayerAverageAccumulator();
    accumulator.games += 1;
    accumulator.tries += toFiniteNumber(row.tries) ?? 0;
    accumulator.tryAssists += toFiniteNumber(row.try_assists) ?? 0;
    accumulator.allRunMetres += toFiniteNumber(row.all_run_metres) ?? 0;
    accumulator.postContactMetres += toFiniteNumber(row.post_contact_metres) ?? 0;
    accumulator.tacklesMade += toFiniteNumber(row.tackles_made) ?? 0;
    accumulator.missedTackles += toFiniteNumber(row.missed_tackles) ?? 0;
    accumulator.ineffectiveTackles += toFiniteNumber(row.ineffective_tackles) ?? 0;
    accumulator.lineBreaks += toFiniteNumber(row.line_breaks) ?? 0;
    accumulator.lineBreakAssists += toFiniteNumber(row.line_break_assists) ?? 0;
    accumulator.errors += toFiniteNumber(row.errors) ?? 0;
    accumulator.receipts += toFiniteNumber(row.receipts) ?? 0;
    accumulator.tackleBreaks += toFiniteNumber(row.tackle_breaks) ?? 0;
    accumulator.offloads += toFiniteNumber(row.offloads) ?? 0;
    accumulators.set(key, accumulator);
  }

  return Object.fromEntries(
    [...accumulators.entries()]
      .filter(([, accumulator]) => accumulator.games > 0)
      .map(([key, accumulator]) => [key, averageAccumulatorToRecord(accumulator)])
  );
}

export async function fetchLineupPlayerAverageSources(
  match: LineupMatch
): Promise<Record<string, Record<string, Record<string, number>>>> {
  const playerNames = [
    ...(match.homeTeam?.players ?? []),
    ...(match.awayTeam?.players ?? []),
  ].map((player) => player.player);

  const [nrl2026, origin2026, originLifetime] = await Promise.all([
    fetchPlayerAveragesFromStatsTable("player_stats", playerNames, 2026),
    fetchPlayerAveragesFromStatsTable("origin_player_stats", playerNames, 2026),
    fetchPlayerAveragesFromStatsTable("origin_player_stats", playerNames),
  ]);

  return {
    nrl2026,
    origin2026,
    originLifetime,
  };
}

async function fetchLineupPlayerTryHistoryForKeys(playerKeys: string[]): Promise<PlayerTryHistory> {
  const keys = [...new Set(playerKeys)].filter(Boolean);
  if (keys.length === 0) return {};

  const supabase = createServerSupabaseClient("summary");
  const { data, error } = await supabase
    .from("lineup_player_try_history_summary")
    .select("player_key,history")
    .in("player_key", keys);

  if (error) {
    const message = error.message.toLowerCase();
    if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
      return {};
    }
    throw new Error(`Supabase fetch summary.lineup_player_try_history_summary by keys: ${error.message}`);
  }

  return Object.fromEntries(
    ((data ?? []) as Record<string, unknown>[])
      .map(mapLineupPlayerTryHistoryRow)
      .filter((entry): entry is [string, PlayerTryHistory[string]] => entry !== null)
  );
}

async function alignLineupTryscorerOddsWithBettingSnapshot(
  match: LineupMatch,
  tryscorerOdds: Record<string, LineupTryscorerOdds>
): Promise<Record<string, LineupTryscorerOdds>> {
  const date = toIsoDate(match.matchDate);
  if (!date || Object.keys(tryscorerOdds).length === 0) return tryscorerOdds;

  const bettingSnapshot = await fetchBettingOddsSnapshot();
  const fixtureKey = matchKey(match.match);
  const rows = bettingSnapshot.tryscorer.filter((row) =>
    row.date === date &&
    matchKey(row.match) === fixtureKey &&
    Math.round(row.value ?? 1) === 1
  );
  const rowsByPlayer = new Map<string, BettingOddsRow[]>();
  for (const row of rows) {
    const keys = tryscorerPlayerLookupKeys(row.result);
    for (const key of keys) {
      const playerRows = rowsByPlayer.get(key) ?? [];
      playerRows.push(row);
      rowsByPlayer.set(key, playerRows);
    }
  }

  return Object.fromEntries(
    Object.entries(tryscorerOdds).map(([key, odds]) => {
      const playerRows = tryscorerPlayerLookupKeys(odds.player)
        .flatMap((playerKey) => rowsByPlayer.get(playerKey) ?? []);
      const bookiePrices = Object.fromEntries(
        BETTING_BOOKIE_COLUMNS.flatMap((bookie) => {
          const prices = playerRows
            .map((row) => row[bookie])
            .filter((price): price is number => price != null && Number.isFinite(price) && price > 1);
          return prices.length > 0 ? [[bookie, Math.max(...prices)]] : [];
        })
      ) as Partial<Record<BettingBookie, number>>;
      const bestBookie = BETTING_BOOKIE_COLUMNS.reduce<BettingBookie | null>((best, bookie) => {
        const price = bookiePrices[bookie];
        if (price == null) return best;
        return best == null || price > (bookiePrices[best] ?? 0) ? bookie : best;
      }, null);
      const bestPrice = bestBookie == null ? null : bookiePrices[bestBookie] ?? null;
      const bestRow = bestBookie == null
        ? null
        : playerRows.find((row) => row[bestBookie] === bestPrice) ?? null;

      if (!bestRow || bestPrice == null) return [key, odds];
      return [key, {
        ...odds,
        bestBookie,
        bestPrice,
        modelProbability: bestRow.model == null ? null : bestRow.model / 100,
        bookiePrices,
      }];
    })
  );
}

export async function fetchLineupsMatchDetailSummary(
  year: number,
  round: string,
  matchId: string
): Promise<LineupsMatchDetailSummary | null> {
  try {
    const supabase = createServerSupabaseClient("summary");
    const { data, error } = await supabase
      .from("lineups_page_summary")
      .select("matches,match_stats,tryscorer_odds,sportsbet_odds,casualty_ward_outs,player_averages,position_ppm_baselines")
      .eq("year", year)
      .eq("round", round)
      .maybeSingle();

    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
        return null;
      }
      throw new Error(`Supabase fetch summary.lineups_page_summary match detail: ${error.message}`);
    }
    if (!data) return null;

    const row = data as Record<string, unknown>;
    const match = jsonArray<LineupMatch>(row.matches).find((candidate) => candidate.matchId === matchId) ?? null;
    if (!match) return null;

    const playerKeys = lineupsPlayerKeys(match);
    const teamKeys = [
      normaliseLookupKey(match.homeTeam?.team),
      normaliseLookupKey(match.homeTeam?.teamName),
      normaliseLookupKey(match.awayTeam?.team),
      normaliseLookupKey(match.awayTeam?.teamName),
    ].filter(Boolean);
    const sportsbetOdds = jsonRecord<LineupSportsbetOdds>(row.sportsbet_odds);
    const matchStats = jsonRecord<LineupMatchStats>(row.match_stats)[matchId] ?? null;
    const playerAverageSources = await fetchLineupPlayerAverageSources(match);
    const summaryPlayerAverages = filterRecordByKeys(jsonRecord<Record<string, number>>(row.player_averages), playerKeys);
    const tryscorerOdds = filterRecordByKeys(jsonRecord<LineupTryscorerOdds>(row.tryscorer_odds), playerKeys);

    return {
      match,
      matchStats,
      tryscorerOdds: await alignLineupTryscorerOddsWithBettingSnapshot(match, tryscorerOdds),
      sportsbetOdds: Object.fromEntries(
        Object.entries(sportsbetOdds).filter(([key, odds]) =>
          key.includes(String(match.matchDate ?? "").slice(0, 10)) ||
          teamKeys.includes(normaliseLookupKey(odds.team))
        )
      ),
      casualtyWardOuts: filterRecordByKeys(jsonRecord<LineupCasualtyOut[]>(row.casualty_ward_outs), teamKeys),
      playerAverages: summaryPlayerAverages,
      playerAverageSources: {
        ...playerAverageSources,
        nrl2026: Object.keys(playerAverageSources.nrl2026 ?? {}).length > 0
          ? playerAverageSources.nrl2026
          : summaryPlayerAverages,
      },
      positionPpmBaselines: jsonRecord<number>(row.position_ppm_baselines),
      playerTryHistory: await fetchLineupPlayerTryHistoryForKeys(playerKeys),
    };
  } catch (error) {
    console.warn("Unable to fetch lineups match detail summary.", error);
    return null;
  }
}

const fetchFantasyPlayerCardSummariesCached = unstable_cache(
  async (): Promise<FantasyPlayerCardSummary[]> => fetchFantasyPlayerCardSummariesFromSupabase(),
  ["fantasy-player-card-summary-v2"],
  { revalidate: 300 }
);

const fetchTopWeeklyFantasyPlayerCardSummariesCached = unstable_cache(
  async (): Promise<FantasyPlayerCardSummary[]> => fetchFantasyPlayerCardSummariesFromSupabase({
    limit: 20,
    orderBy: "weeklyChangeDesc",
  }),
  ["fantasy-player-card-summary-top-weekly-v2"],
  { revalidate: 300 }
);

export async function fetchFantasyPlayerCardSummaries(): Promise<FantasyPlayerCardSummary[]> {
  try {
    if (process.env.NODE_ENV !== "production") {
      return await fetchFantasyPlayerCardSummariesFromSupabase();
    }
    return await fetchFantasyPlayerCardSummariesCached();
  } catch (error) {
    console.warn("Unable to fetch fantasy player card summaries; falling back to derived rows.", error);
    return [];
  }
}

export async function fetchFantasyPlayerCardSummaryForPlayer({
  playerId,
  playerName,
}: {
  playerId: number | null | undefined
  playerName: string
}): Promise<FantasyPlayerCardSummary | null> {
  try {
    const supabase = createServerSupabaseClient("summary");
    let query = supabase
      .from("fantasy_player_card_summary")
      .select("*")
      .limit(1);

    if (playerId != null && Number.isFinite(playerId)) {
      query = query.eq("player_id", playerId);
    } else {
      query = query.eq("player", playerName);
    }

    const { data, error } = await query;
    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("relation") || message.includes("schema cache") || message.includes("could not find")) {
        return null;
      }
      throw new Error(`Supabase fetch summary.fantasy_player_card_summary player: ${error.message}`);
    }

    return data?.[0] ? mapFantasyPlayerCardSummary(data[0] as Record<string, unknown>) : null;
  } catch (error) {
    console.warn("Unable to fetch fantasy player card summary; using selected player fallback.", error);
    return null;
  }
}

export async function fetchTopWeeklyFantasyPlayerCardSummaries(): Promise<FantasyPlayerCardSummary[]> {
  try {
    if (process.env.NODE_ENV !== "production") {
      return await fetchFantasyPlayerCardSummariesFromSupabase({
        limit: 20,
        orderBy: "weeklyChangeDesc",
      });
    }
    return await fetchTopWeeklyFantasyPlayerCardSummariesCached();
  } catch (error) {
    console.warn("Unable to fetch top weekly fantasy player card summaries; falling back to empty preview.", error);
    return [];
  }
}

export async function fetchPlayerImagesFromSupabase(): Promise<PlayerImageRecord[]> {
  const raw = await fetchAllRows<Record<string, unknown>>("player_images");
  const rows: PlayerImageRecord[] = raw.map((row) => {
    const lastSeen = typeof row.last_seen_match_date === "string" ? row.last_seen_match_date : null;
    return {
      player: typeof row.player === "string" ? row.player : "",
      team: typeof row.team === "string" ? row.team : null,
      number: row.number == null ? null : String(row.number),
      position: typeof row.position === "string" ? row.position : null,
      cached_head_image: playerImageUrlOrNull(row.cached_head_image),
      cached_body_image: playerImageUrlOrNull(row.cached_body_image),
      head_image: playerImageUrlOrNull(row.head_image),
      body_image: playerImageUrlOrNull(row.body_image),
      last_seen_match_date: lastSeen,
    };
  });

  try {
    const cupInfoRows = await fetchAllRows<Record<string, unknown>>("state_cup_player_info", {
      columns: "player,team,position,head_image,body_image",
      orderBy: ["player"],
    });
    rows.push(...cupInfoRows.map((row) => ({
      player: typeof row.player === "string" ? row.player : "",
      team: typeof row.team === "string" ? row.team : null,
      number: row.number == null ? null : String(row.number),
      position: typeof row.position === "string" ? row.position : null,
      cached_head_image: null,
      cached_body_image: null,
      head_image: playerImageUrlOrNull(row.head_image),
      body_image: playerImageUrlOrNull(row.body_image),
      last_seen_match_date: null,
    })));
  } catch (error) {
    console.warn("Unable to fetch state_cup_player_info images; using NRL player images only for those players.", error);
  }

  return dedupePlayerImageRows(rows);
}

// About 1.8 MB of JSON and growing: compressed so it stays under the Data Cache limit.
const fetchPlayerImagesCached = () => cachedLargeData(["player-images-v5"], fetchPlayerImagesFromSupabase, { revalidate: 3600 });

export async function fetchPlayerImages(): Promise<PlayerImageRecord[]> {
  const snapshot = await readStatsAssetsSnapshot();
  if (snapshot) return snapshot.playerImages;
  try {
    if (process.env.NODE_ENV !== "production") {
      return await cacheDevelopmentQuery("player-images", fetchPlayerImagesFromSupabase, 3_600_000);
    }
    return await fetchPlayerImagesCached();
  } catch (error) {
    console.warn("Unable to fetch player_images; using empty image list.", error);
    return [];
  }
}

export async function fetchPlayerImagesForPlayer(
  playerName: string,
  competition: StatsCompetition = "nrl"
): Promise<PlayerImageRecord[]> {
  const player = playerName.trim();
  if (!player) return [];
  const snapshot = await readStatsAssetsSnapshot();
  if (snapshot) return snapshot.playerImages.filter(
    (row) => normaliseNameForMatch(row.player) === normaliseNameForMatch(player)
  );

  try {
    const supabase = createServerSupabaseClient();
    const rows: PlayerImageRecord[] = [];
    const { data: imageRows, error: imageError } = await supabase
      .from("player_images")
      .select("player,team,number,position,cached_head_image,cached_body_image,head_image,body_image,last_seen_match_date")
      .eq("player", player);

    if (imageError) throw new Error(`Supabase fetch player_images for ${player}: ${imageError.message}`);
    rows.push(...((imageRows ?? []) as Record<string, unknown>[]).map((row) => ({
      player: typeof row.player === "string" ? row.player : "",
      team: typeof row.team === "string" ? row.team : null,
      number: row.number == null ? null : String(row.number),
      position: typeof row.position === "string" ? row.position : null,
      cached_head_image: playerImageUrlOrNull(row.cached_head_image),
      cached_body_image: playerImageUrlOrNull(row.cached_body_image),
      head_image: playerImageUrlOrNull(row.head_image),
      body_image: playerImageUrlOrNull(row.body_image),
      last_seen_match_date: typeof row.last_seen_match_date === "string" ? row.last_seen_match_date : null,
    })));

    if (isCupCompetition(competition)) {
      const { data: cupRows, error: cupError } = await supabase
        .from("state_cup_player_stats")
        .select("player,team,number,position,head_image,body_image,match_date")
        .eq("player", player)
        .order("match_date", { ascending: false })
        .limit(20);

      if (cupError) throw new Error(`Supabase fetch state_cup_player_stats images for ${player}: ${cupError.message}`);
      rows.push(...((cupRows ?? []) as Record<string, unknown>[]).map((row) => ({
        player: typeof row.player === "string" ? row.player : "",
        team: typeof row.team === "string" ? row.team : null,
        number: row.number == null ? null : String(row.number),
        position: typeof row.position === "string" ? row.position : null,
        cached_head_image: null,
        cached_body_image: null,
        head_image: playerImageUrlOrNull(row.head_image),
        body_image: playerImageUrlOrNull(row.body_image),
        last_seen_match_date: typeof row.match_date === "string" ? row.match_date : null,
      })));
    }

    return dedupePlayerImageRows(rows);
  } catch (error) {
    console.warn(`Unable to fetch images for ${player}; using empty image list.`, error);
    return [];
  }
}

export async function fetchPlayerFantasySd5yFromSupabase(): Promise<PlayerFantasySd5yRecord[]> {
  const raw = await fetchAllRowsFromSchema<Record<string, unknown>>("shortside", "player_fantasy_sd_5y");
  return raw.flatMap((row) => {
    const player = typeof row.player === "string" ? row.player.trim() : "";
    const games = toFiniteNumber(row.games);
    if (!player || games == null) return [];

    return [{
      player,
      primary_position: typeof row.primary_position === "string" ? row.primary_position : null,
      games: Math.trunc(games),
      avg_fantasy: toFiniteNumber(row.avg_fantasy),
      fantasy_sd: toFiniteNumber(row.fantasy_sd),
      fantasy_cv: toFiniteNumber(row.fantasy_cv),
      min_score: toFiniteNumber(row.min_score),
      max_score: toFiniteNumber(row.max_score),
    }];
  });
}

export async function fetchPositionFantasySd5yFromSupabase(): Promise<PositionFantasySd5yRecord[]> {
  const raw = await fetchAllRowsFromSchema<Record<string, unknown>>("shortside", "position_fantasy_sd_5y");
  return raw.flatMap((row) => {
    const position = typeof row.position === "string" ? row.position.trim() : "";
    const games = toFiniteNumber(row.games);
    const players = toFiniteNumber(row.players);
    if (!position || games == null || players == null) return [];

    return [{
      position,
      games: Math.trunc(games),
      players: Math.trunc(players),
      avg_fantasy: toFiniteNumber(row.avg_fantasy),
      fantasy_sd: toFiniteNumber(row.fantasy_sd),
      fantasy_cv: toFiniteNumber(row.fantasy_cv),
    }];
  });
}

export async function fetchTeamLogosFromSupabase(): Promise<Record<string, string>> {
  const raw = await fetchAllRows<Record<string, unknown>>("team_logos");
  const logos = new Map<string, string>();

  const addLogoRows = (rows: Record<string, unknown>[]) => {
    for (const row of rows) {
      const candidates = [
        row.short_side_logo_url,
        row.side_logo_url,
        row.short_logo_url,
        row.logo_url,
      ];
      const logoUrl = candidates.find(
        (value): value is string => typeof value === "string" && value.trim().length > 0
      )?.trim();

      if (!logoUrl) continue;

      const teamNameCandidates = [
        row.team,
        row.team_name,
        row.team_url,
        row.theme_key,
        row.name,
        row.display_name,
        row.full_name,
        row.short_name,
        row.club,
        row.nickname,
        row.abbreviation,
      ];

      for (const teamKey of teamNameCandidates.flatMap(teamLogoAliasKeys)) {
        if (!logos.has(teamKey)) {
          logos.set(teamKey, logoUrl);
        }
      }
    }
  };

  addLogoRows(raw);

  try {
    const cupRows = await fetchAllRows<Record<string, unknown>>("state_cup_team_logos", {
      columns: "team,team_name,team_url,theme_key,logo_url,logos",
      orderBy: ["competition", "team"],
    });
    addLogoRows(cupRows);
  } catch (error) {
    console.warn("Unable to fetch state_cup_team_logos; using NRL team logos only for those teams.", error);
  }

  try {
    const internationalMatches = await fetchAllRows<Record<string, unknown>>("international_matches", {
      columns: "home_team,home_team_name,away_team,away_team_name,raw_match",
      orderBy: ["match_date"],
    });
    for (const row of internationalMatches) {
      const rawMatch = row.raw_match && typeof row.raw_match === "object"
        ? row.raw_match as Record<string, unknown>
        : null;
      for (const side of ["home", "away"] as const) {
        const rawTeam = rawMatch?.[`${side}Team`];
        if (!rawTeam || typeof rawTeam !== "object") continue;
        const team = rawTeam as Record<string, unknown>;
        const theme = team.theme && typeof team.theme === "object"
          ? team.theme as Record<string, unknown>
          : null;
        const themeLogos = theme?.logos && typeof theme.logos === "object"
          ? theme.logos as Record<string, unknown>
          : null;
        const themeKey = textOrNull(theme?.key);
        const svgRevision = textOrNull(themeLogos?.["badge.svg"]);
        const pngRevision = textOrNull(themeLogos?.["badge.png"]);
        const badgeFile = svgRevision ? "badge.svg" : pngRevision ? "badge.png" : null;
        const revision = svgRevision ?? pngRevision;
        if (!themeKey || !badgeFile || !revision) continue;
        const logoUrl = `https://www.nrl.com/.theme/${encodeURIComponent(themeKey)}/${badgeFile}?bust=${encodeURIComponent(revision)}`;
        const teamNames = [
          row[`${side}_team`],
          row[`${side}_team_name`],
          team.nickName,
          themeKey,
        ];
        for (const teamName of teamNames) {
          for (const key of teamLogoAliasKeys(teamName)) logos.set(key, logoUrl);
        }
      }
    }
  } catch (error) {
    console.warn("Unable to build international team logos; using existing team logos only.", error);
  }

  return Object.fromEntries(logos);
}

const fetchTeamLogosCached = unstable_cache(
  async (): Promise<Record<string, string>> => fetchTeamLogosFromSupabase(),
  ["team-logos-v3"],
  { revalidate: 3600 }
);

export async function fetchTeamLogos(): Promise<Record<string, string>> {
  const snapshot = await readStatsAssetsSnapshot();
  if (snapshot) return snapshot.teamLogos;
  try {
    if (process.env.NODE_ENV !== "production") {
      return await cacheDevelopmentQuery("team-logos", fetchTeamLogosFromSupabase, 3_600_000);
    }
    return await fetchTeamLogosCached();
  } catch (error) {
    console.warn("Unable to fetch team_logos; using empty logo map.", error);
    return {};
  }
}
