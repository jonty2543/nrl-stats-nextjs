import { ARCHETYPE_PERIODS, ARCHETYPE_POSITIONS, archetypePlotFile, loadArchetypeFigure, type ArchetypePeriod, type ArchetypePosition } from "./archetypes-data";
import { isHighlighted, renderArchetypesCardSvg } from "./archetypes-card-svg";
import { ChartNotFoundError, ChartParamError, choiceParam, slugKey, type ChartType } from "./chart-param-utils";

// type=archetypes: the cluster plots on the Archetypes page. Same files the
// page loads, same controls: competition, Production / Team Share, era or
// recent window, minimum games. Extras for graphics: year and player highlight,
// and drop=<axis> for the page's 2D projection.

interface ArchetypesOptions {
  competition: "nrl" | "cup";
  position: ArchetypePosition;
  teamShare: boolean;
  period: ArchetypePeriod;
  minGames: number;
  year: number | null;
  player: string | null;
  drop: string | null;
}

const POSITION_LABELS: Record<ArchetypePosition, string> = {
  fullback: "Fullback", winger: "Winger", centre: "Centre", half: "Half", hooker: "Hooker", edge: "Edge", middle: "Middle",
};
const PERIOD_LABELS: Record<ArchetypePeriod, string> = {
  "2020s": "2020s", "2010s": "2010s", "2000s": "2000s", all: "All eras", l3: "Last 3 games", l5: "Last 5 games", l10: "Last 10 games",
};

export const archetypesChartType: ChartType<ArchetypesOptions> = {
  parse(params, context) {
    const competition = choiceParam(params, "competition", ["nrl", "cup"] as const, "nrl");
    if (competition === "cup" && !context.privileged) throw new ChartParamError("competition=cup is Pro data and needs a valid key");
    const year = params.get("year");
    if (year && !/^\d{4}$/.test(year)) throw new ChartParamError("year must be a season, e.g. 2025");
    return {
      competition,
      position: choiceParam(params, "position", ARCHETYPE_POSITIONS, "fullback"),
      teamShare: choiceParam(params, "mode", ["production", "team_share"] as const, "production") === "team_share",
      period: choiceParam(params, "period", ARCHETYPE_PERIODS, "2020s"),
      minGames: Number(choiceParam(params, "min_games", ["5", "10", "15", "20"] as const, "5")),
      year: year ? Number(year) : null,
      player: params.get("player")?.trim() || null,
      drop: params.get("drop")?.trim() || null,
    };
  },
  async render(options, size) {
    const file = archetypePlotFile(options.competition, options.position, options.teamShare, options.period);
    const figure = await loadArchetypeFigure(file);
    if (!figure) throw new ChartNotFoundError(`No archetype plot for ${options.position} · ${options.period}`);
    let drop: 0 | 1 | 2 | null = null;
    if (options.drop) {
      const wanted = slugKey(options.drop);
      const index = figure.axes.findIndex((axis, axisIndex) => slugKey(axis) === wanted || ["x", "y", "z"][axisIndex] === wanted);
      if (index === -1) throw new ChartParamError(`drop must be one of ${figure.axes.map((axis) => axis.toLowerCase().replace(/[^a-z0-9]+/g, "_")).join(", ")}`);
      drop = index as 0 | 1 | 2;
    }
    // The page only applies the minimum-games filter to the full-season views.
    const minimum = options.period.startsWith("l") ? 1 : options.minGames;
    const points = figure.points.filter((point) => point.games >= minimum);
    let player: string | null = null;
    if (options.player) {
      const wanted = slugKey(options.player);
      const match = points.find((point) => slugKey(point.label.replace(/\s*\(\d{4}\)\s*$/, "")) === wanted);
      if (!match) throw new ChartNotFoundError(`No ${POSITION_LABELS[options.position].toLowerCase()} season for "${options.player}" in this plot`);
      player = match.label.replace(/\s*\(\d{4}\)\s*$/, "").toLowerCase();
    }
    const highlight = { year: options.year, player };
    const highlighted = points.filter((point) => isHighlighted(point, highlight));
    if ((options.year !== null || player) && !highlighted.length) throw new ChartNotFoundError("No player seasons match that year/player in this plot");
    const competitionLabel = options.competition === "cup" ? "Cup " : "";
    const modeLabel = options.teamShare ? "Team share" : "Production";
    const focus = player ? ` · ${highlighted[0].label.replace(/\s*\(\d{4}\)\s*$/, "")}` : "";
    const yearLabel = options.year !== null ? ` · ${options.year}` : "";
    return renderArchetypesCardSvg({
      ...size,
      figure,
      points,
      drop,
      highlight,
      title: `${competitionLabel}${POSITION_LABELS[options.position]} archetypes${focus}${yearLabel}`,
      note: `${modeLabel} · ${PERIOD_LABELS[options.period]} · ${points.length} player seasons${minimum > 1 ? ` · ${minimum}+ games` : ""}${drop !== null ? ` · ${figure.axes.filter((_, index) => index !== drop).join(" vs ")}` : ""}`,
    });
  },
};
