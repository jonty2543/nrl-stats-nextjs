import type { PlayerStat, TeamStat } from "./types";
import { TEAM_STATS } from "./constants";
import { computePercentileRanks, type PercentileResult } from "./transform";

// The Teams view's maths (stats table and two-team compare), worked out on the server so the
// browser never downloads seasons of team game rows (like NBA's /api/stats/teams).

export type TeamPerspective = "For" | "Against";
export type TeamStatsTableGroupBy = "Team" | "Year + Team";
export type TeamStatsTableStatKey = (typeof TEAM_STATS)[number];
type TeamCompetition = "nrl" | "cup" | "international" | "origin";
const MAX_YEARS = 60;

export const INTERNATIONAL_COMPETITIONS = [
  { value: "All Internationals", label: "All", id: null },
  { value: "Pacific Championships", label: "Pacific Champs", id: 195 },
  { value: "RLWC", label: "RLWC", id: 131 },
  { value: "International", label: "International", id: 133 },
] as const;

export function matchesInternationalCompetition(row: TeamStat, selection: string): boolean {
  const option = INTERNATIONAL_COMPETITIONS.find((item) => item.value === selection);
  return option?.id == null || Number(row.competition_id) === option.id;
}

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    const cleaned = value
      .trim()
      .replace(/,/g, "")
      .replace(/%$/, "")
      .replace(/s$/, "");
    if (!cleaned || cleaned === "-") return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function averageNumbers(values: Array<number | null>): number | null {
  const valid = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (valid.length === 0) return null;
  return valid.reduce((sum, value) => sum + value, 0) / valid.length;
}

export function isFinalsGame(row: TeamStat): boolean {
  if (row.Round >= 28) return true;
  const roundLabel = (row.Round_Label ?? "").toString().toUpperCase();
  return roundLabel === "GF" || roundLabel.startsWith("FW") || roundLabel.includes("FINAL");
}

export function filterTeamRowsByYear(rows: TeamStat[], years: string[]): TeamStat[] {
  if (years.length === 0) return rows;
  const set = new Set(years);
  return rows.filter((row) => set.has(row.Year));
}

export function filterTeamRowsByFinals(rows: TeamStat[], mode: "Yes" | "No"): TeamStat[] {
  if (mode === "Yes") return rows;
  return rows.filter((row) => !isFinalsGame(row));
}

export function buildAgainstTeamStats(rows: TeamStat[]): TeamStat[] {
  const rowsByTeamRound = new Map<string, TeamStat>(
    rows.map((row) => [`${row.Year}|${row.Round}|${row.Team}`, row])
  );

  return rows.map((row) => {
    const opponentRow = row.Opponent
      ? rowsByTeamRound.get(`${row.Year}|${row.Round}|${row.Opponent}`)
      : null;
    const againstRow = {
      ...row,
      ...Object.fromEntries(
        (TEAM_STATS as unknown as string[]).map((stat) => [
          stat,
          opponentRow ? (toFiniteNumber(opponentRow[stat]) ?? 0) : 0,
        ])
      ),
    } as TeamStat;

    return againstRow;
  });
}


export interface TeamTableRow {
  key: string;
  year: string | null;
  team: string;
  games: number;
  averages: Partial<Record<TeamStatsTableStatKey, number | null>>;
  totals: Partial<Record<TeamStatsTableStatKey, number | null>>;
}

export interface TeamTableRequest {
  competition: TeamCompetition;
  years: string[];
  international: string;
  groupBy: TeamStatsTableGroupBy;
  team: string;
}

export interface TeamTableResult {
  rows: TeamTableRow[];
  teamOptions: string[];
}

export function buildTeamTable(seasonRows: TeamStat[], request: TeamTableRequest): TeamTableResult {
  const competitionData = request.competition === "international"
    ? seasonRows.filter((row) => matchesInternationalCompetition(row, request.international))
    : seasonRows;
  const sourceRows = filterTeamRowsByYear(competitionData, request.years);
  const teamOptions = ["All Teams", ...Array.from(new Set(sourceRows.map((row) => row.Team))).filter(Boolean).sort()];
  const filteredRows = request.team === "All Teams" ? sourceRows : sourceRows.filter((row) => row.Team === request.team);
  const byGroup = new Map<string, TeamStat[]>();
  for (const row of filteredRows) {
    const key = JSON.stringify(request.groupBy === "Year + Team" ? [row.Year, row.Team] : [row.Team]);
    const rows = byGroup.get(key) ?? [];
    rows.push(row);
    byGroup.set(key, rows);
  }
  const rows = [...byGroup.entries()].map(([key, rows]) => {
    const averages: TeamTableRow["averages"] = {};
    const totals: TeamTableRow["totals"] = {};
    for (const stat of TEAM_STATS) {
      const values = rows.map((row) => toFiniteNumber(row[stat]));
      averages[stat] = averageNumbers(values);
      const valid = values.filter((value): value is number => value !== null && Number.isFinite(value));
      totals[stat] = valid.length > 0 ? valid.reduce((sum, value) => sum + value, 0) : null;
    }
    return {
      key,
      year: request.groupBy === "Year + Team" ? rows[0]?.Year ?? null : null,
      team: rows[0]?.Team ?? "",
      games: rows.length,
      averages,
      totals,
    };
  });
  return { rows, teamOptions };
}

export interface TeamCompareRequest {
  competition: TeamCompetition;
  years: string[];
  /** Every unlocked season, for the full-history plots. */
  historyYears: string[];
  international: string;
  finals: "Yes" | "No";
  team1: string;
  perspective1: TeamPerspective;
  team2: string;
  perspective2: TeamPerspective;
}

export interface TeamCompareResult {
  teamList: string[];
  statList: string[];
  t1Rows: TeamStat[];
  t2Rows: TeamStat[];
  t1PlotRows: TeamStat[];
  t2PlotRows: TeamStat[];
  /** Percentiles for every stat in statList. */
  t1Percentiles: PercentileResult[];
  t2Percentiles: PercentileResult[];
}

/** Mirrors the Teams compare view's client pipeline. */
export function buildTeamCompare(seasonRows: TeamStat[], request: TeamCompareRequest): TeamCompareResult {
  const competitionData = request.competition === "international"
    ? seasonRows.filter((row) => matchesInternationalCompetition(row, request.international))
    : seasonRows;
  const teamDf = filterTeamRowsByFinals(filterTeamRowsByYear(competitionData, request.years), request.finals);
  const plotTeamDf = filterTeamRowsByFinals(filterTeamRowsByYear(competitionData, request.historyYears), request.finals);
  const teamAgainstDf = buildAgainstTeamStats(teamDf);
  const plotTeamAgainstDf = buildAgainstTeamStats(plotTeamDf);
  const teamList = [...new Set(teamDf.map((row) => row.Team))].sort();
  const statList = (TEAM_STATS as unknown as string[]).filter((stat) => teamDf.some((row) => row[stat] !== undefined));
  const effectiveT1 = request.team1 || teamList[0] || "";
  const hasTeam2 = request.team2 !== "None";

  const side = (team: string, perspective: TeamPerspective) => {
    const base = perspective === "Against" ? teamAgainstDf : teamDf;
    const plotBase = perspective === "Against" ? plotTeamAgainstDf : plotTeamDf;
    const rows = base.filter((row) => row.Team === team);
    return {
      rows,
      plotRows: plotBase.filter((row) => row.Team === team),
      percentiles: computePercentileRanks(team, rows as unknown as PlayerStat[], base as unknown as PlayerStat[], statList, "Team"),
    };
  };
  const t1 = side(effectiveT1, request.perspective1);
  const t2 = hasTeam2 ? side(request.team2, request.perspective2) : { rows: [], plotRows: [], percentiles: [] };
  return {
    teamList,
    statList,
    t1Rows: t1.rows,
    t2Rows: t2.rows,
    t1PlotRows: t1.plotRows,
    t2PlotRows: t2.plotRows,
    t1Percentiles: t1.percentiles,
    t2Percentiles: t2.percentiles,
  };
}

const yearList = (value: string | null) => (value ?? "").split(",").filter((year) => /^\d{4}$/.test(year));

export function teamTableQuery(request: TeamTableRequest): string {
  const params = new URLSearchParams({ mode: "table", competition: request.competition, years: request.years.join(","), groupBy: request.groupBy, team: request.team });
  if (request.competition === "international") params.set("international", request.international);
  return params.toString();
}

export function teamCompareQuery(request: TeamCompareRequest): string {
  const params = new URLSearchParams({ mode: "compare", competition: request.competition, years: request.years.join(","), history: request.historyYears.join(",") });
  if (request.competition === "international") params.set("international", request.international);
  params.set("finals", request.finals);
  params.set("t1", request.team1);
  params.set("t1p", request.perspective1);
  params.set("t2", request.team2);
  params.set("t2p", request.perspective2);
  return params.toString();
}

export type ParsedTeamQuery =
  | { mode: "table"; request: Omit<TeamTableRequest, "competition"> }
  | { mode: "compare"; request: Omit<TeamCompareRequest, "competition"> };

export function parseTeamQuery(params: URLSearchParams): ParsedTeamQuery | null {
  const years = yearList(params.get("years"));
  if (years.length === 0 || years.length > MAX_YEARS) return null;
  const international = (params.get("international") ?? "All Internationals").slice(0, 60);
  if (params.get("mode") === "table") {
    const groupBy = params.get("groupBy");
    if (groupBy !== "Team" && groupBy !== "Year + Team") return null;
    return { mode: "table", request: { years, international, groupBy, team: (params.get("team") ?? "All Teams").slice(0, 80) } };
  }
  if (params.get("mode") !== "compare") return null;
  const historyYears = yearList(params.get("history"));
  const finals = params.get("finals");
  const perspective1 = params.get("t1p");
  const perspective2 = params.get("t2p");
  if (historyYears.length > MAX_YEARS || (finals !== "Yes" && finals !== "No")) return null;
  const isPerspective = (value: string | null): value is TeamPerspective => value === "For" || value === "Against";
  if (!isPerspective(perspective1) || !isPerspective(perspective2)) return null;
  return {
    mode: "compare",
    request: {
      years,
      historyYears: historyYears.length > 0 ? historyYears : years,
      international,
      finals,
      team1: (params.get("t1") ?? "").slice(0, 80),
      perspective1,
      team2: (params.get("t2") ?? "None").slice(0, 80),
      perspective2,
    },
  };
}
