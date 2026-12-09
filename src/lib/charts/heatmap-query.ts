// Query string for /api/stats/heatmap: the page's team position heatmap, worked out
// on the server from cached game rows (buildHeatmapTable) and returned as the table.
import { TEAM_ATTACK_EFFICIENCY_BASE_STATS } from "@/lib/data/attack-ratings";
import { GROUPED_MATCHUP_POSITIONS, MATCHUP_METRICS, type MatchupMetric } from "@/lib/data/matchup-heatmap";
import { PLAYER_ATTACK_POSITIONS } from "@/lib/data/player-attack";
import type { HeatmapSort, HeatmapTableOptions } from "./heatmap-layout";

const SORTS: readonly string[] = ["Team", ...new Set([...PLAYER_ATTACK_POSITIONS, ...GROUPED_MATCHUP_POSITIONS])];

export function heatmapQuery(competition: string, year: string, options: HeatmapTableOptions): string {
  const params = new URLSearchParams({
    competition, year, metric: options.metric, round: options.round,
    gameWindow: options.gameWindow === null ? "all" : String(options.gameWindow),
    valueMode: options.valueMode, direction: options.direction, group: options.groupOutsideBacks ? "1" : "0",
    sort: options.sortPosition, asc: options.sortAscending ? "1" : "0",
  });
  if (options.efficiencyBaseMetric) params.set("base", options.efficiencyBaseMetric);
  return params.toString();
}

export function parseHeatmapQuery(params: URLSearchParams): (HeatmapTableOptions & { year: string }) | null {
  const year = params.get("year") ?? "";
  const round = params.get("round") ?? "";
  const metric = params.get("metric") ?? "";
  const gameWindow = params.get("gameWindow");
  const valueMode = params.get("valueMode");
  const direction = params.get("direction");
  const sort = params.get("sort") ?? "";
  const base = params.get("base");
  if (!/^\d{4}$/.test(year) || !(round === "all" || /^\d{1,2}$/.test(round)) || !(metric in MATCHUP_METRICS)
    || !(gameWindow === "all" || gameWindow === "3" || gameWindow === "5" || gameWindow === "10")
    || (valueMode !== "Average" && valueMode !== "Total" && valueMode !== "Percentage")
    || (direction !== "attack" && direction !== "defense") || !SORTS.includes(sort)
    || (base !== null && !(TEAM_ATTACK_EFFICIENCY_BASE_STATS as readonly string[]).includes(base))) return null;
  return {
    year, round, metric: metric as MatchupMetric, gameWindow: gameWindow === "all" ? null : Number(gameWindow),
    valueMode, direction, groupOutsideBacks: params.get("group") === "1",
    efficiencyBaseMetric: base as HeatmapTableOptions["efficiencyBaseMetric"],
    sortPosition: sort as HeatmapSort, sortAscending: params.get("asc") === "1",
  };
}
