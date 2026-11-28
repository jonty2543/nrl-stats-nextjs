import { buildTeamShareSeries, selectTeamShareSourceRows, TEAM_SHARE_METRICS, type TeamShareMetric } from "@/lib/data/receipt-share";
import type { PlayerGameWindow } from "@/lib/data/player-attack";
import { fetchPlayerStats, type StatsCompetition } from "@/lib/supabase/queries";
import { ChartNotFoundError, choiceParam, competitionParam, CURRENT_GAME_WINDOW_YEAR, forRound, gameWindowParam, resolveSeason, roundParam, seasonParam, slugKey, type ChartType } from "./chart-param-utils";
import { renderShareLinesCardSvg } from "./share-lines-card-svg";

// type=share: "Share by starting position" on Stats > Plots (Teams > Other).

interface ShareOptions {
  metric: TeamShareMetric;
  team: string | null;
  season: string | null;
  round: number | null;
  gameWindow: PlayerGameWindow;
  competition: StatsCompetition;
}

export const shareChartType: ChartType<ShareOptions> = {
  parse(params, context) {
    return {
      metric: choiceParam(params, "stat", TEAM_SHARE_METRICS, "Runs"),
      team: params.get("team")?.trim() || null,
      season: seasonParam(params),
      round: roundParam(params),
      gameWindow: gameWindowParam(params),
      competition: competitionParam(params, context),
    };
  },
  async render(options, size, context) {
    const season = await resolveSeason(options.season, options.competition, context);
    const rows = selectTeamShareSourceRows(await fetchPlayerStats([season], options.competition));
    const gameWindow = season === CURRENT_GAME_WINDOW_YEAR && options.round === null ? options.gameWindow : null;
    const series = buildTeamShareSeries(forRound(rows, options.round), options.metric, gameWindow);
    let highlight: string | null = null;
    if (options.team) {
      const wanted = slugKey(options.team);
      highlight = series.find((team) => slugKey(team.team) === wanted)?.team
        ?? series.find((team) => slugKey(team.team).includes(wanted))?.team
        ?? null;
      if (!highlight) throw new ChartNotFoundError(`No team matching "${options.team}" in ${season}`);
    }
    const scope = options.round !== null ? `Round ${options.round}` : gameWindow ? `Last ${gameWindow} games` : `${season} season`;
    return renderShareLinesCardSvg({
      ...size,
      series,
      metric: options.metric,
      highlight,
      title: `${options.metric} share by starting position${highlight ? ` · ${highlight}` : ""}`,
      note: `Average share of team ${options.metric.toLowerCase()} by starters · ${scope}`,
    });
  },
};
