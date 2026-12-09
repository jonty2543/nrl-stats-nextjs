// The Players plots' game-level maths as one request, so the server can run it on
// cached game rows and send back only chart-ready points (the NBA /api/stats pattern).
import { TEAM_ATTACK_COMPARISON_STATS, type TeamAttackComparisonStat } from "@/lib/data/attack-ratings";
import {
  buildHalvesPairingPoints,
  buildPlayerAttackComparisonPoints,
  buildPlayerAttackPoints,
  buildPlayerDefencePoints,
  PLAYER_ATTACK_POSITIONS,
  PLAYER_ATTACK_STAT_COMPARISON_STATS,
  PLAYER_EFFICIENCY_BASE_METRICS,
  PLAYER_EFFICIENCY_OUTPUT_METRICS,
  canonicalPlayerName,
  PLAYER_ATTACK_COMPARISON_STATS,
  type HalvesPairingSort,
  type PlayerAttackComparisonMode,
  type PlayerAttackComparisonStat,
  type PlayerAttackPosition,
  type PlayerEfficiencyBaseMetric,
  type PlayerEfficiencyOutputMetric,
  type PlayerGameWindow,
  type PlayerPlotMode,
} from "@/lib/data/player-attack";
import {
  buildPlayerFormPoints,
  buildPlayerVariancePoints,
  buildPlayerVsTeamPoints,
  competitionImageUrl,
  forSelectedRound,
  formPositionFromRow,
  INTERNATIONAL_COMPETITIONS,
  matchesInternationalCompetition,
  normalisePlayerName,
  playerTeamImageKey,
  type FormWindow,
  type OptionalPlayerComparisonStat,
} from "@/lib/data/player-plot-builders";
import { buildTeamShareSeries, selectTeamShareSourceRows, TEAM_SHARE_METRICS, type TeamShareMetric } from "@/lib/data/receipt-share";
import type { PlayerStat, TeamStat } from "@/lib/data/types";

export type PlotCompetition = "nrl" | "cup" | "international" | "origin";

type Common = {
  competition: PlotCompetition;
  /** Cup only: "All Cup", "NSW Cup" or "QLD Cup". */
  cupLeague: string;
  /** International only: an INTERNATIONAL_COMPETITIONS value. */
  international: string;
  year: string;
  round: string;
  minMinutes: number;
  positions: PlayerAttackPosition[];
  gameWindow: PlayerGameWindow;
  plotMode: PlayerPlotMode;
  minGames: number;
};

export type PlayerPlotRequest = Common & (
  | { kind: "efficiency"; base: PlayerEfficiencyBaseMetric; output: PlayerEfficiencyOutputMetric; stat2: PlayerEfficiencyOutputMetric | null }
  | { kind: "comparison"; x: PlayerAttackComparisonStat; y: PlayerAttackComparisonStat; mode: PlayerAttackComparisonMode }
  | { kind: "defence" }
  | { kind: "form"; stat: PlayerAttackComparisonStat; perStat: OptionalPlayerComparisonStat; formWindow: FormWindow; minPriorGames: number }
  | { kind: "variance"; stat: PlayerAttackComparisonStat }
  | { kind: "vs-team"; stat: PlayerAttackComparisonStat; teamStat: TeamAttackComparisonStat; player: string }
  | { kind: "halves"; stat: PlayerAttackComparisonStat; sort: HalvesPairingSort }
  | { kind: "team-share"; metric: TeamShareMetric }
);

/** Kinds that also need the season's team rows. */
export const needsTeamRows = (request: PlayerPlotRequest) => request.kind === "vs-team";

export type PlayerPlotResult = {
  attack: ReturnType<typeof buildPlayerAttackPoints>;
  stat2: ReturnType<typeof buildPlayerAttackPoints>;
  comparison: ReturnType<typeof buildPlayerAttackComparisonPoints>;
  defence: ReturnType<typeof buildPlayerDefencePoints>;
  form: ReturnType<typeof buildPlayerFormPoints>;
  variance: ReturnType<typeof buildPlayerVariancePoints>;
  vsTeam: ReturnType<typeof buildPlayerVsTeamPoints>;
  halves: ReturnType<typeof buildHalvesPairingPoints>;
  teamShare: ReturnType<typeof buildTeamShareSeries>;
  /** Player vs Team: the players the player picker can offer. */
  players: string[];
  /** Origin and International: photos from the competition's own rows, keyed like the dashboard's. */
  faceImages: Record<string, string>;
  /** Round entries for the season, so the Round filter works without the game rows. */
  rounds: Array<{ value: string | number | null; label: string | null }>;
};

export const EMPTY_PLAYER_PLOT_RESULT: PlayerPlotResult = { attack: [], stat2: [], comparison: [], defence: [], form: [], variance: [], vsTeam: [], halves: [], teamShare: [], players: [], faceImages: {}, rounds: [] };

/** Query string for a request; stable order so identical plots share one CDN entry. */
export function playerPlotQuery(request: PlayerPlotRequest): string {
  const params = new URLSearchParams({
    kind: request.kind,
    competition: request.competition,
    year: request.year,
    round: request.round,
    minMinutes: String(request.minMinutes),
    positions: request.positions.length === PLAYER_ATTACK_POSITIONS.length ? "all" : request.positions.join(","),
    gameWindow: request.gameWindow === null ? "all" : String(request.gameWindow),
    plotMode: request.plotMode,
    minGames: String(request.minGames),
  });
  if (request.competition === "cup") params.set("cupLeague", request.cupLeague);
  if (request.competition === "international") params.set("international", request.international);
  if (request.kind === "efficiency") {
    params.set("base", request.base);
    params.set("output", request.output);
    if (request.stat2) params.set("stat2", request.stat2);
  } else if (request.kind === "comparison") {
    params.set("x", request.x);
    params.set("y", request.y);
    params.set("mode", request.mode);
  } else if (request.kind === "form") {
    params.set("stat", request.stat);
    params.set("perStat", request.perStat);
    params.set("formWindow", String(request.formWindow));
    params.set("minPriorGames", String(request.minPriorGames));
  } else if (request.kind === "variance") {
    params.set("stat", request.stat);
  } else if (request.kind === "vs-team") {
    params.set("stat", request.stat);
    params.set("teamStat", request.teamStat);
    params.set("player", request.player);
  } else if (request.kind === "halves") {
    params.set("stat", request.stat);
    params.set("sort", request.sort);
  } else if (request.kind === "team-share") {
    params.set("metric", request.metric);
  }
  return params.toString();
}

function oneOf<T extends string>(value: string | null, options: readonly T[]): T | null {
  return value !== null && (options as readonly string[]).includes(value) ? value as T : null;
}

function whole(value: string | null, min: number, max: number): number | null {
  const parsed = Number(value);
  return value !== null && Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

/** Validates a query from playerPlotQuery; null when anything is missing or unknown. */
export function parsePlayerPlotQuery(params: URLSearchParams): PlayerPlotRequest | null {
  const year = params.get("year") ?? "";
  const round = params.get("round") ?? "";
  const minMinutes = whole(params.get("minMinutes"), 0, 80);
  const minGames = whole(params.get("minGames"), 0, 40);
  const gameWindowParam = params.get("gameWindow");
  const gameWindow = gameWindowParam === "all" ? null : oneOf(gameWindowParam, ["3", "5", "10"] as const);
  const plotMode = oneOf(params.get("plotMode"), ["players", "games"] as const);
  const positionsParam = params.get("positions");
  const positions = positionsParam === "all"
    ? [...PLAYER_ATTACK_POSITIONS]
    : (positionsParam ?? "").split(",").map((value) => oneOf(value, PLAYER_ATTACK_POSITIONS));
  if (!/^\d{4}$/.test(year) || !(round === "all" || /^\d{1,2}$/.test(round)) || minMinutes === null || minGames === null
    || (gameWindowParam !== "all" && gameWindow === null) || !plotMode || positions.length === 0 || positions.some((value) => value === null)) {
    return null;
  }
  const competition = oneOf(params.get("competition") ?? "nrl", ["nrl", "cup", "international", "origin"] as const);
  const cupLeague = competition === "cup" ? oneOf(params.get("cupLeague"), ["All Cup", "NSW Cup", "QLD Cup"] as const) : "All Cup";
  const international = competition === "international"
    ? oneOf(params.get("international"), INTERNATIONAL_COMPETITIONS.map((option) => option.value))
    : "All Internationals";
  if (!competition || !cupLeague || !international) return null;
  const common: Common = {
    competition,
    cupLeague,
    international,
    year,
    round,
    minMinutes,
    positions: positions as PlayerAttackPosition[],
    gameWindow: gameWindow === null ? null : Number(gameWindow) as PlayerGameWindow,
    plotMode,
    minGames,
  };
  const stats = PLAYER_ATTACK_STAT_COMPARISON_STATS;
  switch (params.get("kind")) {
    case "efficiency": {
      const base = oneOf(params.get("base"), PLAYER_EFFICIENCY_BASE_METRICS);
      const output = oneOf(params.get("output"), PLAYER_EFFICIENCY_OUTPUT_METRICS);
      const stat2 = params.has("stat2") ? oneOf(params.get("stat2"), PLAYER_EFFICIENCY_OUTPUT_METRICS) : null;
      if (!base || !output || (params.has("stat2") && !stat2)) return null;
      return { ...common, kind: "efficiency", base, output, stat2 };
    }
    case "comparison": {
      const x = oneOf(params.get("x"), stats);
      const y = oneOf(params.get("y"), stats);
      const mode = oneOf(params.get("mode"), ["per-game", "team-proportion", "totals"] as const);
      return x && y && mode ? { ...common, kind: "comparison", x, y, mode } : null;
    }
    case "defence":
      return { ...common, kind: "defence" };
    case "form": {
      const stat = oneOf(params.get("stat"), stats);
      const perStat = params.get("perStat") === "None" ? "None" : oneOf(params.get("perStat"), stats);
      const formWindow = oneOf(params.get("formWindow"), ["1", "3", "5"] as const);
      const minPriorGames = whole(params.get("minPriorGames"), 0, 40);
      return stat && perStat && formWindow && minPriorGames !== null
        ? { ...common, kind: "form", stat, perStat, formWindow: Number(formWindow) as FormWindow, minPriorGames }
        : null;
    }
    case "variance": {
      const stat = oneOf(params.get("stat"), stats);
      return stat ? { ...common, kind: "variance", stat } : null;
    }
    case "vs-team": {
      const stat = oneOf(params.get("stat"), stats);
      const teamStat = oneOf(params.get("teamStat"), TEAM_ATTACK_COMPARISON_STATS);
      const player = params.get("player")?.slice(0, 80) ?? "";
      return stat && teamStat && player ? { ...common, kind: "vs-team", stat, teamStat, player } : null;
    }
    case "halves": {
      const stat = oneOf(params.get("stat"), PLAYER_ATTACK_COMPARISON_STATS);
      const sort = oneOf(params.get("sort"), ["ascending", "descending"] as const);
      return stat && sort ? { ...common, kind: "halves", stat, sort } : null;
    }
    case "team-share": {
      const metric = oneOf(params.get("metric"), TEAM_SHARE_METRICS);
      return metric ? { ...common, kind: "team-share", metric } : null;
    }
    default:
      return null;
  }
}

/** Same filtering and builders the dashboard runs in the browser, on one season's game rows. */
export function buildPlayerPlotResult(allSeasonRows: PlayerStat[], request: PlayerPlotRequest, allTeamRows: TeamStat[] = []): PlayerPlotResult {
  const inCompetition = <T>(rows: T[]) => request.competition === "international"
    ? rows.filter((row) => matchesInternationalCompetition(row, request.international))
    : rows;
  const seasonRows = inCompetition(allSeasonRows);
  const roundRows = forSelectedRound(seasonRows, request.round, (row) => row.Round);
  const rows = roundRows.filter((row) => {
    if (Number(row["Mins Played"]) < request.minMinutes) return false;
    if (request.competition !== "cup") return true;
    const league = String(row.cup_competition ?? "").toLowerCase();
    return request.cupLeague === "All Cup" || league.includes(request.cupLeague === "NSW Cup" ? "nsw" : "qld");
  });
  const { positions, gameWindow, plotMode, minGames, year } = request;
  const each = <T>(build: (position: PlayerAttackPosition) => T[]) => positions.flatMap(build);
  const seen = new Set<string>();
  const rounds = seasonRows.flatMap((row) => {
    const key = `${row.Round}|${row.Round_Label ?? ""}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ value: row.Round ?? null, label: row.Round_Label ? String(row.Round_Label) : null }];
  });
  const faceImages: Record<string, string> = {};
  if (request.competition === "origin" || request.competition === "international") {
    for (const row of seasonRows) {
      const image = competitionImageUrl(row);
      if (!image) continue;
      const player = canonicalPlayerName(row.Name);
      faceImages[normalisePlayerName(player)] = image;
      faceImages[playerTeamImageKey(player, String(row.Team ?? ""))] = image;
    }
  }
  const result: PlayerPlotResult = { ...EMPTY_PLAYER_PLOT_RESULT, rounds, faceImages };
  switch (request.kind) {
    case "efficiency":
      result.attack = each((position) => buildPlayerAttackPoints(rows, position, request.base, request.output, gameWindow, plotMode, minGames));
      if (request.stat2) {
        const stat2 = request.stat2;
        result.stat2 = each((position) => buildPlayerAttackPoints(rows, position, request.base, stat2, gameWindow, plotMode, minGames));
      }
      break;
    case "comparison":
      result.comparison = each((position) => buildPlayerAttackComparisonPoints(rows, position, request.x, request.y, request.mode, gameWindow, plotMode, minGames));
      break;
    case "defence":
      result.defence = each((position) => buildPlayerDefencePoints(rows, position, gameWindow, plotMode, minGames));
      break;
    case "form":
      result.form = each((position) => buildPlayerFormPoints(rows, position, request.stat, request.perStat, request.formWindow, request.minPriorGames, year));
      break;
    case "variance":
      result.variance = each((position) => buildPlayerVariancePoints(rows, position, request.stat, gameWindow, year, minGames));
      break;
    case "vs-team": {
      const teamRows = forSelectedRound(inCompetition(allTeamRows), request.round, (row) => row.Round);
      result.players = [...new Set(rows
        .filter((row) => {
          const position = formPositionFromRow(row);
          return position !== null && positions.includes(position);
        })
        .map((row) => canonicalPlayerName(row.Name))
        .filter(Boolean))].sort((left, right) => left.localeCompare(right));
      const player = result.players.includes(request.player) ? request.player : "All players";
      result.vsTeam = each((position) => buildPlayerVsTeamPoints(rows, teamRows, position, request.stat, request.teamStat, player, gameWindow, minGames));
      break;
    }
    case "halves":
      result.halves = buildHalvesPairingPoints(roundRows, request.stat, request.sort, gameWindow, minGames);
      break;
    case "team-share":
      result.teamShare = buildTeamShareSeries(selectTeamShareSourceRows(roundRows), request.metric, gameWindow);
      break;
  }
  return result;
}
