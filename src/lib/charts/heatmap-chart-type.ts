import { TEAM_ATTACK_EFFICIENCY_BASE_STATS, TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS, type TeamAttackEfficiencyBaseStat } from "@/lib/data/attack-ratings";
import { GROUPED_MATCHUP_POSITIONS, MATCHUP_METRICS, type MatchupMetric, type MatchupValueMode } from "@/lib/data/matchup-heatmap";
import type { PlayerGameWindow } from "@/lib/data/player-attack";
import { PLAYER_ATTACK_POSITIONS } from "@/lib/data/player-attack";
import { imageDataUri } from "@/lib/plots/remote-images";
import { fetchPlayerStats, fetchTeamLogos, type StatsCompetition } from "@/lib/supabase/queries";
import type { CardSize } from "./chart-card-svg";
import { ChartParamError, choiceParam, competitionParam, CURRENT_GAME_WINDOW_YEAR, gameWindowParam, resolveSeason, roundParam, seasonParam, type ChartContext, type ChartType } from "./chart-param-utils";
import { renderHeatmapCardSvg } from "./heatmap-card-svg";
import { buildHeatmapTable, heatmapLogoFor, type HeatmapSort } from "./heatmap-layout";

// type=heatmap: the team position heatmaps on Stats > Plots ("Team heatmap"
// and "Team efficiency heatmap", For and Against). Same table logic as the page.

const METRICS = Object.keys(MATCHUP_METRICS) as MatchupMetric[];
const EFFICIENCY_METRICS = TEAM_ATTACK_EFFICIENCY_OUTPUT_STATS.filter((stat) => stat in MATCHUP_METRICS) as MatchupMetric[];
const SORTS = ["Team", ...new Set([...PLAYER_ATTACK_POSITIONS, ...GROUPED_MATCHUP_POSITIONS])] as const;

export interface HeatmapOptions {
  direction: "attack" | "defense";
  efficiency: boolean;
  metric: MatchupMetric;
  base: TeamAttackEfficiencyBaseStat;
  valueMode: MatchupValueMode;
  groupOutsideBacks: boolean;
  sortPosition: HeatmapSort;
  sortAscending: boolean;
  season: string | null;
  round: number | null;
  gameWindow: PlayerGameWindow;
  competition: StatsCompetition;
}

export function parseHeatmap(params: URLSearchParams, context: ChartContext, preset: Partial<Pick<HeatmapOptions, "direction" | "efficiency">> = {}): HeatmapOptions {
  const direction = preset.direction ?? (choiceParam(params, "direction", ["for", "against"] as const, "against") === "for" ? "attack" : "defense");
  const efficiency = preset.efficiency ?? params.get("efficiency") === "1";
  const groupOutsideBacks = params.get("group_ob") === "1";
  const sortPosition = choiceParam(params, "sort", SORTS, "Team") as HeatmapSort;
  if (sortPosition !== "Team" && !(groupOutsideBacks ? GROUPED_MATCHUP_POSITIONS : PLAYER_ATTACK_POSITIONS).includes(sortPosition as never)) {
    throw new ChartParamError(groupOutsideBacks ? "sort can't be fullbacks, wingers or centres with group_ob=1; use outside_backs" : "sort=outside_backs needs group_ob=1");
  }
  return {
    direction,
    efficiency,
    metric: choiceParam(params, "stat", efficiency ? EFFICIENCY_METRICS : METRICS, "Run metres"),
    base: choiceParam(params, "per", TEAM_ATTACK_EFFICIENCY_BASE_STATS, "Runs"),
    valueMode: choiceParam(params, "display", ["Average", "Total", "Percentage"] as const, "Average"),
    groupOutsideBacks,
    sortPosition,
    sortAscending: choiceParam(params, "order", ["desc", "asc"] as const, "desc") === "asc",
    season: seasonParam(params),
    round: roundParam(params),
    gameWindow: gameWindowParam(params),
    competition: competitionParam(params, context),
  };
}

export async function renderHeatmap(options: HeatmapOptions, size: CardSize, context: ChartContext): Promise<string> {
  const season = await resolveSeason(options.season, options.competition, context);
  const [rows, teamLogos] = await Promise.all([fetchPlayerStats([season], options.competition), fetchTeamLogos()]);
  const gameWindow = season === CURRENT_GAME_WINDOW_YEAR && options.round === null ? options.gameWindow : null;
  const table = buildHeatmapTable(rows, {
    metric: options.metric,
    round: options.round === null ? "all" : String(options.round),
    gameWindow,
    valueMode: options.valueMode,
    direction: options.direction,
    groupOutsideBacks: options.groupOutsideBacks,
    efficiencyBaseMetric: options.efficiency ? options.base : null,
    sortPosition: options.sortPosition,
    sortAscending: options.sortAscending,
  });
  const logos = new Map(await Promise.all(table.sortedTeams.map(async (team) => {
    const url = heatmapLogoFor(team.team, teamLogos);
    return [team.team, url ? await imageDataUri(url) : null] as const;
  })));
  const side = options.direction === "attack" ? "For" : "Against";
  const measure = options.efficiency
    ? `per ${options.base.toLowerCase()}`
    : options.valueMode === "Percentage" ? "share" : options.valueMode === "Total" ? "total" : "per game";
  const scope = options.round !== null ? `Round ${options.round}` : gameWindow ? `Last ${gameWindow} games` : `${season} season`;
  return renderHeatmapCardSvg({
    ...size,
    table,
    logos,
    title: `${options.efficiency ? "Team efficiency heatmap" : "Team heatmap"} — ${side} · ${options.metric} ${measure}`,
    note: `${options.direction === "attack" ? "Team's players by position" : "Opposition players by position"} · ${scope}`,
    emptyMessage: "No matchup data for this selection.",
  });
}

export const heatmapChartType: ChartType<HeatmapOptions> = {
  parse: (params, context) => parseHeatmap(params, context),
  render: renderHeatmap,
};
