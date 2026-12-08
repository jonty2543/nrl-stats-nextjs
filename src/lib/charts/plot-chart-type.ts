import { TEAM_ATTACK_COMPARISON_STATS, TEAM_ATTACK_EFFICIENCY_BASE_STATS, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS, TEAM_DEFENCE_CONCEDED_STATS } from "@/lib/data/attack-ratings";
import {
  PLAYER_ATTACK_COMPARISON_STATS,
  PLAYER_ATTACK_POSITIONS,
  PLAYER_EFFICIENCY_BASE_METRICS,
  PLAYER_EFFICIENCY_OUTPUT_METRICS,
  type PlayerGameWindow,
} from "@/lib/data/player-attack";
import { selectTeamShareSourceRows } from "@/lib/data/receipt-share";
import { buildPlotsModel, PLOT_STATE_DEFAULTS, type PlotsModelInput, type PlotViewId } from "@/lib/plots/plots-model";
import { buildPlayerFaceImages } from "@/lib/plots/player-faces";
import { imageDataUri } from "@/lib/plots/remote-images";
import {
  fetchPlayerImages,
  fetchPlayerStats,
  fetchPostMatchTeamMetricsWithRdr,
  fetchTeamLogos,
  fetchTeamStats,
  type StatsCompetition,
} from "@/lib/supabase/queries";
import type { CardSize } from "./chart-card-svg";
import { ChartParamError, choiceParam, competitionParam, CURRENT_GAME_WINDOW_YEAR, gameWindowParam, resolveSeason, roundParam, seasonParam, type ChartType } from "./chart-param-utils";
import { renderScatterCardSvg, scatterImageUrls } from "./scatter-card-svg";

// type=plot: every scatter / dot plot on Stats > Plots. `view` picks the plot
// the same way the page's "View" dropdown does; the other params set the
// page's controls. Rendering goes through the same plots model as the page.

type PlotState = typeof PLOT_STATE_DEFAULTS;

/** Views drawn by the scatter chart (the other views have their own chart types). */
export const SCATTER_VIEWS = [
  "player_attack_stats",
  "player_attack_efficiency",
  "player_attack_share",
  "player_attack_vs_team",
  "player_variance",
  "player_form",
  "player_defense_tackles",
  "team_attack_stats",
  "team_attack_efficiency",
  "team_variance",
  "team_form",
  "team_defense_stats",
  "team_defense_efficiency",
  "team_context_for_against",
  "team_attack_xpoints",
  "team_defense_contact",
  "team_defense_xpoints",
  "team_context_ruck",
] as const satisfies readonly PlotViewId[];
type ScatterView = (typeof SCATTER_VIEWS)[number];
const MODEL_VIEWS = new Set<ScatterView>(["team_attack_xpoints", "team_defense_contact", "team_defense_xpoints", "team_context_ruck"]);

/** Mirrors changePlotView() on the page: which sections/plots a view selects. */
function viewState(view: ScatterView): Partial<PlotState> {
  switch (view) {
    case "player_attack_stats": return { entity: "Players", playerSection: "Attack", playerAttackPlot: "Stats" };
    case "player_attack_efficiency": return { entity: "Players", playerSection: "Attack", playerAttackPlot: "Efficiency" };
    case "player_attack_share": return { entity: "Players", playerSection: "Attack", playerAttackPlot: "Team Proportion" };
    case "player_attack_vs_team": return { entity: "Players", playerSection: "Attack", playerAttackPlot: "Player vs Team" };
    case "player_variance": return { entity: "Players", playerSection: "Attack", playerAttackPlot: "Variance", playerPlotMode: "players" };
    case "player_form": return { entity: "Players", playerSection: "Attack", playerAttackPlot: "Form" };
    case "player_defense_tackles": return { entity: "Players", playerSection: "Defense" };
    case "team_attack_stats": return { entity: "Teams", teamSection: "Attack", attackPlot: "Stats" };
    case "team_attack_efficiency": return { entity: "Teams", teamSection: "Attack", attackPlot: "Efficiency" };
    case "team_variance": return { entity: "Teams", teamSection: "Attack", attackPlot: "Variance", mode: "season" };
    case "team_form": return { entity: "Teams", teamSection: "Attack", attackPlot: "Form", mode: "season" };
    case "team_attack_xpoints": return { entity: "Teams", teamSection: "Attack", attackPlot: "xPoints vs actual points" };
    case "team_defense_stats": return { entity: "Teams", teamSection: "Defense", defencePlot: "Stats Conceded" };
    case "team_defense_efficiency": return { entity: "Teams", teamSection: "Defense", defencePlot: "Defensive Efficiency" };
    case "team_defense_contact": return { entity: "Teams", teamSection: "Defense", defencePlot: "Contact vs line defense rating" };
    case "team_defense_xpoints": return { entity: "Teams", teamSection: "Defense", defencePlot: "Actual points conceded vs xPoints conceded" };
    case "team_context_for_against": return { entity: "Teams", teamSection: "Other", teamOtherPlot: "For vs Against" };
    case "team_context_ruck": return { entity: "Teams", teamSection: "Other", teamOtherPlot: "Ruck Dominance Rating" };
  }
}

const withNone = <T extends string>(values: readonly T[]) => [...values, "None"] as const as readonly (T | "None")[];

function setIf<K extends keyof PlotState>(state: Partial<PlotState>, key: K, value: PlotState[K] | undefined) {
  if (value !== undefined) state[key] = value;
}

function optionalChoice<T extends string>(params: URLSearchParams, name: string, choices: readonly T[]): T | undefined {
  return params.get(name) ? choiceParam(params, name, choices, choices[0]) : undefined;
}

function optionalInt(params: URLSearchParams, name: string, min: number, max: number): number | undefined {
  const raw = params.get(name);
  if (raw == null || raw === "") return undefined;
  if (!/^\d+$/.test(raw)) throw new ChartParamError(`${name} must be a whole number`);
  return Math.min(max, Math.max(min, Number(raw)));
}

/** Maps friendly query params onto the page's controls for the chosen view. */
function controlState(view: ScatterView, params: URLSearchParams): Partial<PlotState> {
  const state: Partial<PlotState> = { ...viewState(view) };
  const stat = (choices: readonly string[]) => optionalChoice(params, "stat", choices);
  const stat2 = (choices: readonly string[]) => optionalChoice(params, "stat2", choices);
  const per = (choices: readonly string[]) => optionalChoice(params, "per", choices);
  const volume = params.get("volume") === "1" ? "Volume axis" as const : undefined;
  const playerStats = PLAYER_ATTACK_COMPARISON_STATS;
  const teamStats = TEAM_ATTACK_COMPARISON_STATS;

  switch (view) {
    case "player_attack_stats":
      setIf(state, "playerComparisonXStat", stat(playerStats) as PlotState["playerComparisonXStat"]);
      setIf(state, "playerComparisonYStat", stat2(withNone(playerStats)) as PlotState["playerComparisonYStat"]);
      setIf(state, "playerStatsAggregation", optionalChoice(params, "aggregation", ["Per game", "Season total"] as const));
      break;
    case "player_attack_efficiency":
      setIf(state, "playerEfficiencyOutputMetric", stat(PLAYER_EFFICIENCY_OUTPUT_METRICS) as PlotState["playerEfficiencyOutputMetric"]);
      setIf(state, "playerEfficiencyBaseMetric", per(PLAYER_EFFICIENCY_BASE_METRICS) as PlotState["playerEfficiencyBaseMetric"]);
      setIf(state, "playerEfficiencyStat2", stat2(withNone(PLAYER_EFFICIENCY_OUTPUT_METRICS)) as PlotState["playerEfficiencyStat2"]);
      setIf(state, "playerEfficiencyView", volume);
      break;
    case "player_attack_share":
      setIf(state, "playerTeamProportionXStat", stat(playerStats) as PlotState["playerTeamProportionXStat"]);
      setIf(state, "playerTeamProportionYStat", stat2(withNone(playerStats)) as PlotState["playerTeamProportionYStat"]);
      break;
    case "player_attack_vs_team": {
      setIf(state, "playerVsTeamStat", stat(playerStats) as PlotState["playerVsTeamStat"]);
      setIf(state, "playerVsTeamTeamStat", optionalChoice(params, "team_stat", teamStats) as PlotState["playerVsTeamTeamStat"]);
      const player = params.get("player")?.trim();
      if (player) state.playerVsTeamPlayer = player;
      break;
    }
    case "player_variance":
      setIf(state, "playerVarianceStat", stat(playerStats) as PlotState["playerVarianceStat"]);
      break;
    case "player_form":
      setIf(state, "playerFormStat", stat(playerStats) as PlotState["playerFormStat"]);
      setIf(state, "playerFormPerStat", per(withNone(playerStats)) as PlotState["playerFormPerStat"]);
      break;
    case "team_attack_stats":
      setIf(state, "teamAttackXStat", stat(teamStats) as PlotState["teamAttackXStat"]);
      setIf(state, "teamAttackYStat", stat2(withNone(teamStats)) as PlotState["teamAttackYStat"]);
      break;
    case "team_attack_efficiency":
      setIf(state, "teamEfficiencyOutputMetric", stat(TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS) as PlotState["teamEfficiencyOutputMetric"]);
      setIf(state, "teamEfficiencyBaseMetric", per(TEAM_ATTACK_EFFICIENCY_BASE_STATS) as PlotState["teamEfficiencyBaseMetric"]);
      setIf(state, "teamEfficiencyView", volume);
      break;
    case "team_variance":
      setIf(state, "teamVarianceStat", stat(teamStats) as PlotState["teamVarianceStat"]);
      break;
    case "team_form":
      setIf(state, "teamFormStat", stat(playerStats) as PlotState["teamFormStat"]);
      setIf(state, "teamFormPerStat", per(withNone(playerStats)) as PlotState["teamFormPerStat"]);
      break;
    case "team_defense_stats":
      setIf(state, "teamDefenceXStat", stat(TEAM_DEFENCE_CONCEDED_STATS) as PlotState["teamDefenceXStat"]);
      setIf(state, "teamDefenceYStat", stat2(withNone(TEAM_DEFENCE_CONCEDED_STATS)) as PlotState["teamDefenceYStat"]);
      break;
    case "team_defense_efficiency":
      setIf(state, "teamDefenceEfficiencyOutputMetric", stat(TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS) as PlotState["teamDefenceEfficiencyOutputMetric"]);
      setIf(state, "teamDefenceEfficiencyBaseMetric", per(TEAM_ATTACK_EFFICIENCY_BASE_STATS) as PlotState["teamDefenceEfficiencyBaseMetric"]);
      setIf(state, "teamDefenceEfficiencyView", volume);
      break;
    case "team_context_for_against":
      setIf(state, "teamForStat", stat(teamStats) as PlotState["teamForStat"]);
      setIf(state, "teamAgainstStat", stat2(teamStats) as PlotState["teamAgainstStat"]);
      break;
    default:
      break;
  }

  // Shared filters.
  setIf(state, "playerPosition", optionalChoice(params, "position", [...PLAYER_ATTACK_POSITIONS, "All positions"] as const) as PlotState["playerPosition"]);
  const modeChoice = optionalChoice(params, "mode", ["players", "teams", "season", "games"] as const);
  if (modeChoice) {
    if (view.startsWith("player_")) state.playerPlotMode = modeChoice === "games" ? "games" : "players";
    else state.mode = modeChoice === "games" ? "games" : "season";
  }
  setIf(state, "playerMinimumMinutes", optionalInt(params, "min_mins", 0, 80));
  setIf(state, "minimumGames", optionalInt(params, "min_games", 1, 40));
  setIf(state, "formWindow", optionalChoice(params, "form", ["1", "3", "5"] as const) ? Number(params.get("form")) as PlotState["formWindow"] : undefined);
  setIf(state, "minPriorGames", optionalInt(params, "prior_games", 1, 30));
  const team = params.get("team")?.trim();
  if (team) state.selectedTeam = team;
  return state;
}

interface PlotOptions {
  view: ScatterView;
  state: Partial<PlotState>;
  season: string | null;
  round: number | null;
  gameWindow: PlayerGameWindow;
  competition: StatsCompetition;
}

export const plotChartType: ChartType<PlotOptions> = {
  parse(params, context) {
    const viewRaw = params.get("view");
    if (!viewRaw) throw new ChartParamError(`view is required: ${SCATTER_VIEWS.join(", ")}`);
    const view = choiceParam(params, "view", SCATTER_VIEWS, SCATTER_VIEWS[0]);
    if (MODEL_VIEWS.has(view) && !context.privileged) throw new ChartParamError(`view=${view} is a Pro model plot and needs a valid key`);
    return {
      view,
      state: controlState(view, params),
      season: seasonParam(params),
      round: roundParam(params),
      gameWindow: gameWindowParam(params),
      competition: competitionParam(params, context),
    };
  },
  async render(options, size: CardSize, context) {
    const season = await resolveSeason(options.season, options.competition, context);
    const competitionKey = `${options.competition}:${season}`;
    const needsMetrics = context.privileged && options.competition === "nrl";
    const [playerRows, teamRows, metrics, images, teamLogos] = await Promise.all([
      fetchPlayerStats([season], options.competition),
      fetchTeamStats([season], options.competition),
      needsMetrics ? fetchPostMatchTeamMetricsWithRdr([season]) : Promise.resolve([]),
      fetchPlayerImages(),
      fetchTeamLogos(),
    ]);
    const gameWindow = season === CURRENT_GAME_WINDOW_YEAR && options.round === null ? options.gameWindow : null;
    const shortSeries = options.competition === "international" || options.competition === "origin";
    const input: PlotsModelInput = {
      ...PLOT_STATE_DEFAULTS,
      ...(shortSeries ? { minimumGames: 1, formWindow: 1 as const, minPriorGames: 1 } : {}),
      ...options.state,
      competition: options.competition,
      year: season,
      round: options.round === null ? "all" : String(options.round),
      gameWindow,
      proYear: season,
      teamLogos,
      playerFaceImages: buildPlayerFaceImages(images),
      canAccessModelPlots: context.privileged,
      canAccessCup: context.privileged,
      availableYears: [season],
      cupAvailableYears: [season],
      internationalAvailableYears: [season],
      originAvailableYears: [season],
      initialYear: season,
      playerRowsByYear: { [competitionKey]: playerRows },
      rowsByYear: { [competitionKey]: teamRows },
      postMatchMetricsByYear: { [competitionKey]: metrics, [season]: metrics },
      teamShareRowsByYear: { [competitionKey]: selectTeamShareSourceRows(playerRows) },
      loading: false,
    } as PlotsModelInput;
    // A round other than "all" switches the page to per-game points.
    if (options.round !== null) {
      input.playerPlotMode = "games";
      input.playerStatsAggregation = "Per game";
      input.mode = "games";
    }
    const model = buildPlotsModel(input);
    if (model.modelPlotLocked) throw new ChartParamError(`${model.selectedModelStatName || "This plot"} is Pro data and needs a valid key`);

    const isPlayer = options.view.startsWith("player_");
    const chartProps = isPlayer ? model.playerScatterProps : model.teamScatterProps;
    const urls = scatterImageUrls(chartProps);
    const dataUris = new Map(await Promise.all(urls.map(async (url) => [url, await imageDataUri(url)] as const)));
    const entityLabel = isPlayer ? "players" : "teams";
    const scope = options.round !== null ? `Round ${options.round}` : gameWindow ? `Last ${gameWindow} games` : `${season} season`;
    return renderScatterCardSvg({
      ...size,
      title: isPlayer ? model.playerPlotDisplayTitle : model.teamPlotDisplayTitle,
      note: `${chartProps.points.length} ${chartProps.points.length === 1 ? entityLabel.slice(0, -1) : entityLabel} · ${scope}`,
      images: dataUris,
      chartProps,
    });
  },
};
