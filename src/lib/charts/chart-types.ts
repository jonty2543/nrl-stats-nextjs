import { isAccessibleSeason } from "@/lib/access/season-access";
import { playerSlug } from "@/lib/data/player-slug";
import {
  buildRoundByRound,
  ROUND_BY_ROUND_FRAME,
  ROUND_BY_ROUND_STATS,
  roundByRoundSlots,
  roundByRoundWidth,
  roundsInRows,
  type RoundRow,
  type RoundStat,
} from "@/lib/data/round-by-round";
import { buildHalvesPairingPoints, PLAYER_ATTACK_COMPARISON_STATS, type PlayerAttackComparisonStat, type PlayerGameWindow } from "@/lib/data/player-attack";
import type { PlayerStat } from "@/lib/data/types";
import { buildPlayerFaceImages, normalisePlayerFaceKey } from "@/lib/plots/player-faces";
import { imageDataUri } from "@/lib/plots/remote-images";
import { fetchAvailableYears, fetchPlayerImages, fetchPlayerStats, fetchTeamStats, type StatsCompetition } from "@/lib/supabase/queries";
import { renderBarCardSvg, type CardSize } from "./chart-card-svg";
import { renderHalvesCardSvg } from "./halves-card-svg";

// Each chart type parses its own query params and renders an SVG string.
// Add a new plot by adding an entry to `chartTypes`.

export class ChartParamError extends Error {}
export class ChartNotFoundError extends Error {}

export interface ChartContext {
  /** True when CHART_API_KEY is set and the request supplied it: unlocks Pro data. */
  privileged: boolean;
}

export interface ChartType<Options> {
  parse(params: URLSearchParams, context: ChartContext): Options;
  render(options: Options, size: CardSize, context: ChartContext): Promise<string>;
}

const slugKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Matches a param against a list of labels, ignoring case, spaces, dashes and underscores. */
export function choiceParam<T extends string>(params: URLSearchParams, name: string, choices: readonly T[], fallback: T): T {
  const raw = params.get(name);
  if (raw == null || raw === "") return fallback;
  const match = choices.find((choice) => slugKey(choice) === slugKey(raw));
  if (!match) throw new ChartParamError(`${name} must be one of ${choices.map((choice) => choice.toLowerCase().replace(/[^a-z0-9]+/g, "_")).join(", ")}`);
  return match;
}

const COMPETITIONS = ["nrl", "cup", "international", "origin"] as const satisfies readonly StatsCompetition[];

function competitionParam(params: URLSearchParams, context: ChartContext): StatsCompetition {
  const competition = choiceParam(params, "competition", COMPETITIONS, "nrl");
  if (competition !== "nrl" && !context.privileged) {
    throw new ChartParamError(`competition=${competition} is Pro data and needs a valid key`);
  }
  return competition;
}

function seasonParam(params: URLSearchParams): string | null {
  const raw = params.get("season");
  if (raw == null || raw === "") return null;
  if (!/^\d{4}$/.test(raw)) throw new ChartParamError("season must be a year, e.g. 2026");
  return raw;
}

/** Resolves the season the same way the Plots page does: requested, else latest available. */
async function resolveSeason(requested: string | null, competition: StatsCompetition, context: ChartContext): Promise<string> {
  const available = await fetchAvailableYears(competition);
  const season = requested ?? available[0];
  if (!season || !available.includes(season)) throw new ChartParamError(`season must be one of ${available.join(", ")}`);
  if (!context.privileged && !isAccessibleSeason(season, false, "stats", false)) {
    throw new ChartParamError(`season ${season} needs a login on the site, so it needs a valid key here`);
  }
  return season;
}


function intParam(params: URLSearchParams, name: string, fallback: number, min: number, max: number): number {
  const raw = params.get(name);
  if (raw == null || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new ChartParamError(`${name} must be a whole number`);
  return Math.min(max, Math.max(min, Number(raw)));
}

/** Plots page "Round" filter: all, or one round number (finals are 28-31). */
function roundParam(params: URLSearchParams): number | null {
  const raw = params.get("round");
  if (raw == null || raw === "" || raw.toLowerCase() === "all") return null;
  if (!/^\d{1,2}$/.test(raw)) throw new ChartParamError("round must be all or a round number (finals: 28-31)");
  return Number(raw);
}

/** Matches the page: "Last 3/5/10" game windows only apply to the current season. */
export const CURRENT_GAME_WINDOW_YEAR = "2026";
function gameWindowParam(params: URLSearchParams): PlayerGameWindow {
  const raw = params.get("last");
  if (raw == null || raw === "" || raw === "all") return null;
  if (raw !== "3" && raw !== "5" && raw !== "10") throw new ChartParamError("last must be 3, 5 or 10");
  return Number(raw) as PlayerGameWindow;
}

const forRound = <T extends { Round: number | string }>(rows: T[], round: number | null) =>
  round === null ? rows : rows.filter((row) => Number(row.Round) === round);

// ---------------------------------------------------------------------------
// Round by Round (Stats > Plots > "Round by Round", players and teams)
// ---------------------------------------------------------------------------

interface RoundByRoundOptions {
  entity: "Players" | "Teams";
  subject: string;
  stat: RoundStat;
  against: boolean;
  season: string | null;
  competition: StatsCompetition;
}

const roundByRound: ChartType<RoundByRoundOptions> = {
  parse(params, context) {
    const entity = choiceParam(params, "entity", ["player", "team"] as const, params.get("team") && !params.get("player") ? "team" : "player") === "team" ? "Teams" : "Players";
    const subject = (entity === "Players" ? params.get("player") : params.get("team"))?.trim() ?? "";
    if (!subject) throw new ChartParamError(entity === "Players" ? "player is required (the name or profile slug, e.g. payne-haas)" : "team is required, e.g. broncos");
    const direction = choiceParam(params, "direction", ["for", "against"] as const, "for");
    if (entity === "Players" && direction === "against") throw new ChartParamError("direction=against is only available for teams");
    return {
      entity,
      subject,
      stat: choiceParam(params, "stat", Object.keys(ROUND_BY_ROUND_STATS) as RoundStat[], "Run metres"),
      against: direction === "against",
      season: seasonParam(params),
      competition: competitionParam(params, context),
    };
  },
  async render(options, size, context) {
    const season = await resolveSeason(options.season, options.competition, context);
    const rows: RoundRow[] = options.entity === "Players"
      ? await fetchPlayerStats([season], options.competition)
      : await fetchTeamStats([season], options.competition);
    const wanted = slugKey(options.subject);
    const names = [...new Set(rows.map((row) => options.entity === "Players" ? (row as PlayerStat).Name : row.Team))];
    const selected = names.find((name) => slugKey(name) === wanted || slugKey(playerSlug(name)) === wanted);
    if (!selected) throw new ChartNotFoundError(`${options.entity === "Players" ? "Player" : "Team"} not found in ${season}`);

    const points = buildRoundByRound(rows, options.entity, selected, options.stat, options.against);
    const rounds = roundsInRows(rows);
    const played = points.filter((point) => point.value !== null);
    const directionLabel = options.against ? "against" : "for";
    const roundName = (point: (typeof points)[number]) => /^\d+$/.test(point.label) ? `R${point.label}` : point.label;
    const note = played.length
      ? `${played.length} ${played.length === 1 ? "game" : "games"} · ${season} · ${roundName(played[0])}${played.length > 1 ? ` – ${roundName(played.at(-1)!)}` : ""}`
      : "";
    return renderBarCardSvg({
      ...size,
      slots: roundByRoundSlots(points, rounds),
      title: `Round by Round · ${selected} · ${options.stat} ${directionLabel} ${season}`,
      note,
      emptyMessage: "No games available for this selection.",
      page: { ...ROUND_BY_ROUND_FRAME, minWidth: roundByRoundWidth(rounds.length) },
    });
  },
};


// ---------------------------------------------------------------------------
// Halves contribution split (Stats > Plots > "Halves contribution split")
// ---------------------------------------------------------------------------

interface HalvesOptions {
  stat: PlayerAttackComparisonStat;
  sort: "ascending" | "descending";
  season: string | null;
  round: number | null;
  gameWindow: PlayerGameWindow;
  minimumGames: number | null;
  limit: number;
  competition: StatsCompetition;
}

const halves: ChartType<HalvesOptions> = {
  parse(params, context) {
    return {
      stat: choiceParam(params, "stat", PLAYER_ATTACK_COMPARISON_STATS, "Kicking metres"),
      sort: choiceParam(params, "sort", ["ascending", "descending"] as const, "ascending"),
      season: seasonParam(params),
      round: roundParam(params),
      gameWindow: gameWindowParam(params),
      minimumGames: params.get("min_games") ? intParam(params, "min_games", 4, 1, 40) : null,
      limit: intParam(params, "limit", 5, 1, 30),
      competition: competitionParam(params, context),
    };
  },
  async render(options, size, context) {
    const season = await resolveSeason(options.season, options.competition, context);
    const gameWindow = season === CURRENT_GAME_WINDOW_YEAR && options.round === null ? options.gameWindow : null;
    const shortSeries = options.competition === "international" || options.competition === "origin";
    const minimumGames = options.round !== null ? 1 : gameWindow ?? options.minimumGames ?? (shortSeries ? 1 : 4);
    const [rows, images] = await Promise.all([fetchPlayerStats([season], options.competition), fetchPlayerImages()]);
    const pairings = buildHalvesPairingPoints(forRound(rows, options.round), options.stat, options.sort, gameWindow, minimumGames).slice(0, options.limit);
    const faceUrls = buildPlayerFaceImages(images);
    const faces = await Promise.all(pairings.map(async (pairing) => [
      await imageDataUri(faceUrls[normalisePlayerFaceKey(pairing.leftPlayer)]),
      await imageDataUri(faceUrls[normalisePlayerFaceKey(pairing.rightPlayer)]),
    ] as [string | null, string | null]));
    const scope = options.round !== null ? `Round ${options.round}` : gameWindow ? `Last ${gameWindow} games` : `Min ${minimumGames} shared games`;
    return renderHalvesCardSvg({
      ...size,
      pairings,
      faces,
      stat: options.stat,
      title: `${options.stat} contribution — halves pairings ${season}${gameWindow !== null ? ` · L${gameWindow}` : ""}`,
      note: pairings.length ? `${options.sort === "ascending" ? "Most different" : "Closest to 50/50"} first · ${scope} · Halfback left, five-eighth right` : "",
      emptyMessage: `No halves pairings have ${minimumGames} shared games with a recorded ${options.stat.toLowerCase()} total.`,
    });
  },
};

export const chartTypes: Record<string, ChartType<never>> = {
  round_by_round: roundByRound as ChartType<never>,
  halves: halves as ChartType<never>,
};
