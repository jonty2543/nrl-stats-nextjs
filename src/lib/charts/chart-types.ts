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
import { fetchPlayerImages, fetchPlayerStats, fetchTeamStats, type StatsCompetition } from "@/lib/supabase/queries";
import { renderBarCardSvg } from "./chart-card-svg";
import { renderHalvesCardSvg } from "./halves-card-svg";
import { archetypesChartType } from "./archetypes-chart-type";
import { heatmapChartType } from "./heatmap-chart-type";
import { shareChartType } from "./share-chart-type";
import {
  ChartNotFoundError,
  ChartParamError,
  choiceParam,
  competitionParam,
  CURRENT_GAME_WINDOW_YEAR,
  forRound,
  gameWindowParam,
  intParam,
  resolveSeason,
  roundParam,
  seasonParam,
  slugKey,
  type ChartContext,
  type ChartType,
} from "./chart-param-utils";
import { plotChartType, SCATTER_VIEWS } from "./plot-chart-type";

export { ChartNotFoundError, ChartParamError, type ChartContext };

// Each chart type parses its own query params and renders an SVG string.
// Add a new plot by adding an entry to `chartTypes`.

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

/**
 * Plots dropdown views that have their own chart type: type=plot&view=<id>
 * forwards to that type with the view's fixed settings, so every view on the
 * page works as type=plot&view=<id>.
 */
const PLOT_VIEW_FORWARDS: Record<string, { type: string; preset: Record<string, string> }> = {
  player_round_by_round: { type: "round_by_round", preset: { entity: "player" } },
  team_round_by_round: { type: "round_by_round", preset: { entity: "team" } },
  player_combinations_halves: { type: "halves", preset: {} },
  team_attack_heatmap: { type: "heatmap", preset: { direction: "for", efficiency: "0" } },
  team_defense_heatmap: { type: "heatmap", preset: { direction: "against", efficiency: "0" } },
  team_attack_efficiency_heatmap: { type: "heatmap", preset: { direction: "for", efficiency: "1" } },
  team_defense_efficiency_heatmap: { type: "heatmap", preset: { direction: "against", efficiency: "1" } },
  team_context_position_share: { type: "share", preset: {} },
};

interface ForwardedOptions { type: ChartType<unknown>; options: unknown }

const plot: ChartType<ForwardedOptions> = {
  parse(params, context) {
    const view = params.get("view")?.toLowerCase().replace(/[^a-z0-9]+/g, "_") ?? "";
    if (!view) throw new ChartParamError(`view is required: ${[...SCATTER_VIEWS, ...Object.keys(PLOT_VIEW_FORWARDS)].join(", ")}`);
    const forward = PLOT_VIEW_FORWARDS[view];
    if (!forward) return { type: plotChartType as ChartType<unknown>, options: plotChartType.parse(params, context) };
    const forwarded = new URLSearchParams(params);
    for (const [name, value] of Object.entries(forward.preset)) forwarded.set(name, value);
    const type = chartTypes[forward.type] as ChartType<unknown>;
    return { type, options: type.parse(forwarded, context) };
  },
  render: ({ type, options }, size, context) => type.render(options, size, context),
};

export const chartTypes: Record<string, ChartType<never>> = {
  round_by_round: roundByRound as ChartType<never>,
  halves: halves as ChartType<never>,
  heatmap: heatmapChartType as ChartType<never>,
  share: shareChartType as ChartType<never>,
  archetypes: archetypesChartType as ChartType<never>,
  plot: plot as ChartType<never>,
};
