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
import type { PlayerStat } from "@/lib/data/types";
import { fetchAvailableYears, fetchPlayerStats, fetchTeamStats, type StatsCompetition } from "@/lib/supabase/queries";
import { renderBarCardSvg, type CardSize } from "./chart-card-svg";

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

export const chartTypes: Record<string, ChartType<never>> = {
  round_by_round: roundByRound as ChartType<never>,
};
