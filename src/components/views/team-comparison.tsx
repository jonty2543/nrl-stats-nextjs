"use client";

import { statAbbreviation } from "@/lib/data/stat-abbreviations";
import "./player-stats-page.css";

import { StatsFilterBar } from "@/components/filters/stats-filter-bar";
import { DataState } from "@/components/site/ui";
import { useStatsNavigation } from "@/components/site/use-stats-navigation";

import { useAuth, useUser } from "@clerk/nextjs";
import { useMemo, useState, useCallback, useEffect, useRef } from "react";
import type { PlayerStat, TeamStat } from "@/lib/data/types";
import { TEAM_STATS } from "@/lib/data/constants";
import {
  computeSummary,
  computePercentileRanks,
  computeRecentForm,
} from "@/lib/data/transform";
import { FilterBar } from "@/components/filters/filter-bar";
import { TeamSelectors } from "@/components/filters/team-selectors";
import { Select } from "@/components/ui/select";
import { SeasonSelect } from "@/components/filters/season-select";
import { SummaryPanel } from "@/components/summary/summary-panel";
import { ChartPanelGrid } from "@/components/charts/chart-panel-grid";
import { ScatterCorrelation } from "@/components/charts/scatter-correlation";
import { KDEDistribution } from "@/components/charts/kde-distribution";
import { OpponentAverageHeatmap } from "@/components/charts/opponent-average-heatmap";
import { FantasyGameLogTrendBrush } from "@/components/charts/fantasy-game-log-trend-brush";
import { hasProPlotAccess } from "@/lib/access/pro-access";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { resolveTeamLogoUrl } from "@/components/views/player-comparison";
import { CompetitionToggle } from "@/components/ui/competition-toggle";
import {
  INTERNATIONAL_COMPETITIONS,
  buildAgainstTeamStats,
  filterTeamRowsByFinals,
  filterTeamRowsByYear,
  matchesInternationalCompetition,
  teamCompareQuery,
  teamTableQuery,
  toFiniteNumber,
  averageNumbers,
  type TeamCompareResult,
  type TeamTableResult,
} from "@/lib/data/team-stats-view";

interface TeamComparisonProps {
  initialCompetition?: StatsCompetition;
  initialSort?: string | null;
  initialSortDirection?: "asc" | "desc";
  comparisonMode?: boolean;
  syncUrl?: boolean;
  initialData: TeamStat[];
  availableYears: string[];
  cupAvailableYears: string[];
  internationalAvailableYears: string[];
  originAvailableYears: string[];
  defaultYears: string[];
  teamLogos: Record<string, string>;
  canBypassPlotGate?: boolean;
  canAccessCup?: boolean;
}

type TeamPerspective = "For" | "Against";
type StatsCompetition = "nrl" | "cup" | "international" | "origin";
type TeamStatsTableSortDirection = "asc" | "desc";
type TeamStatsTableValueMode = "Average" | "Total";
const TEAM_STATS_TABLE_ENABLED = true;
type TeamStatsTableGroupBy = "Team" | "Year + Team";
type TeamStatsTableStatKey = (typeof TEAM_STATS)[number];
type TeamStatsTableSortKey = "year" | "team" | "games" | `stat:${TeamStatsTableStatKey}`;

interface TeamStatsTableRow {
  key: string;
  year: string | null;
  team: string;
  logoUrl: string | null;
  games: number;
  averages: Partial<Record<TeamStatsTableStatKey, number | null>>;
  totals: Partial<Record<TeamStatsTableStatKey, number | null>>;
}

const TEAM_STATS_TABLE_COLUMNS = TEAM_STATS;
const TEAM_STATS_TABLE_GROUP_OPTIONS: TeamStatsTableGroupBy[] = ["Team", "Year + Team"];
const TEAM_STATS_TABLE_BASE_COLUMNS: Array<{ key: TeamStatsTableSortKey; label: string; align?: "left" | "center" | "right" }> = [
  { key: "team", label: "Team", align: "left" },
  { key: "games", label: "Games", align: "center" },
];
const TEAM_STATS_TABLE_YEAR_COLUMN: { key: TeamStatsTableSortKey; label: string; align?: "left" | "center" | "right" } = {
  key: "year",
  label: "Year",
  align: "center",
};

const DEFAULT_TEAM_1_CANDIDATES = ["Broncos", "Brisbane Broncos"];
const DEFAULT_TEAM_2_CANDIDATES = ["Storm", "Melbourne Storm"];
const EMPTY_TEAM_ROWS: TeamStat[] = [];
const EMPTY_STRINGS: string[] = [];
const statsResultCache = new Map<string, unknown>();

/** Fetches a cached /api/stats/teams result, keeping the last one on screen while the next loads. */
function useTeamStatsResult<T>(key: string | null) {
  const [results, setResults] = useState<Record<string, T>>({});
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = key ? results[key] ?? (statsResultCache.get(key) as T | undefined) : undefined;
  const [shown, setShown] = useState<T | null>(null);
  if (current && current !== shown) setShown(current);
  useEffect(() => {
    if (!key || statsResultCache.has(key)) return;
    const controller = new AbortController();
    fetch(`/api/stats/teams?${key}`, { signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<T>) : Promise.reject(new Error(`teams ${res.status}`))))
      .then((result) => {
        statsResultCache.set(key, result);
        setResults((prev) => ({ ...prev, [key]: result }));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailedKey(key);
      });
    return () => controller.abort();
  }, [attempt, key]);
  return {
    current,
    shown,
    failed: key !== null && failedKey === key && !current,
    retry: () => { setFailedKey(null); setAttempt((count) => count + 1); },
  };
}

function formatTableNumber(value: number | null, digits = 1): string {
  if (value === null || !Number.isFinite(value)) return "-";
  return Number.isInteger(value) ? String(value) : value.toFixed(digits);
}

export function TeamComparison({
  initialCompetition = "nrl",
  initialSort = null,
  initialSortDirection = "desc",
  comparisonMode = false,
  syncUrl = false,
  initialData,
  availableYears,
  cupAvailableYears,
  internationalAvailableYears,
  originAvailableYears,
  defaultYears,
  teamLogos,
  canBypassPlotGate = false,
  canAccessCup = false,
}: TeamComparisonProps) {
  const navigateStats = useStatsNavigation();
  const { userId } = useAuth();
  const { user } = useUser();
  const canAccessLoginSeason = Boolean(userId);
  const hasClientProPlotAccess =
    canBypassPlotGate || hasProPlotAccess(userId, user?.publicMetadata);
  const hasClientCupAccess = canAccessCup;
  const [competition, setCompetition] = useState<StatsCompetition>(initialCompetition);
  const activeAvailableYears = competition === "cup" ? cupAvailableYears : competition === "international" ? internationalAvailableYears : competition === "origin" ? originAvailableYears : availableYears;
  const [internationalCompetition, setInternationalCompetition] = useState("All Internationals");
  const [allData, setAllData] = useState<TeamStat[]>(initialData);
  const unlockedYears = useMemo(
    () =>
      activeAvailableYears.filter((year) =>
        isAccessibleSeason(year, canAccessLoginSeason, "stats", hasClientProPlotAccess)
      ),
    [activeAvailableYears, canAccessLoginSeason, hasClientProPlotAccess]
  );
  const initialYears = useMemo(() => {
    const validDefaultYears = defaultYears.filter((year) => unlockedYears.includes(year));
    if (validDefaultYears.length > 0) return validDefaultYears;
    return unlockedYears.slice(0, 1);
  }, [defaultYears, unlockedYears]);
  const [selectedYears, setSelectedYears] = useState<string[]>(initialYears);
  const [teamStatsTableYears, setTeamStatsTableYears] = useState<string[]>(initialYears);
  const [teamStatsTableTeam, setTeamStatsTableTeam] = useState("All Teams");
  const [teamStatsTableGroupBy, setTeamStatsTableGroupBy] = useState<TeamStatsTableGroupBy>(initialSort === "year" ? "Year + Team" : "Team");
  const urlSort: { column: TeamStatsTableSortKey; direction: "asc" | "desc" } = {
    column: initialSort && (["year", "team", "games", ...TEAM_STATS.map((stat) => `stat:${stat}`)] as string[]).includes(initialSort)
      ? initialSort as TeamStatsTableSortKey : "stat:Points",
    direction: initialSortDirection,
  };
  const [teamStatsTableSort, setTeamStatsTableSort] = useState<{
    column: TeamStatsTableSortKey;
    direction: TeamStatsTableSortDirection;
  }>(urlSort);
  const [teamStatsTableValueMode, setTeamStatsTableValueMode] = useState<TeamStatsTableValueMode>("Average");
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(
    initialData.length === 0 && initialYears.length > 0
  );
  const hasBootstrappedFetch = useRef(false);
  const urlStateKey = `${initialCompetition}:${defaultYears.join(",")}:${initialSort}:${initialSortDirection}`;
  const [appliedUrlState, setAppliedUrlState] = useState(urlStateKey);
  if (syncUrl && appliedUrlState !== urlStateKey) {
    setAppliedUrlState(urlStateKey);
    setCompetition(initialCompetition);
    setSelectedYears(defaultYears);
    setTeamStatsTableYears(defaultYears);
    setTeamStatsTableSort(urlSort);
    if (initialSort === "year") setTeamStatsTableGroupBy("Year + Team");
    if (appliedUrlState.split(":").slice(0, 2).join(":") !== urlStateKey.split(":").slice(0, 2).join(":")) setAllData(initialData);
  }

  const filterUnlockedYears = useCallback(
    (years: string[]) => years.filter((year) => unlockedYears.includes(year)),
    [unlockedYears]
  );
  const ensureAtLeastOneUnlockedYear = useCallback(
    (years: string[]) => (years.length > 0 ? years : unlockedYears.slice(0, 1)),
    [unlockedYears]
  );

  const loadAllUnlockedYears = useCallback(async () => {
    if (unlockedYears.length === 0) {
      setAllData([]);
      return;
    }
    setLoading(allData.length === 0);
    setLoadError(false);
    try {
      const params = new URLSearchParams({ years: unlockedYears.join(",") });
      if (competition !== "nrl") params.set("competition", competition);
      const res = await fetch(`/api/team-stats?${params.toString()}`);
      if (!res.ok) throw new Error("Unable to load team stats");
      {
        const data = await res.json();
        setAllData(data);
      }
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [allData.length, competition, unlockedYears]);

  const loadTeamYears = useCallback(async (years: string[]) => {
    const validYears = ensureAtLeastOneUnlockedYear(filterUnlockedYears(years));
    if (validYears.length === 0) return;

    const loadedYears = new Set(allData.map((row) => String(row.Year ?? "")));
    const missingYears = validYears.filter((year) => !loadedYears.has(year));
    if (missingYears.length === 0) return;

    setLoading(allData.length === 0);
    setLoadError(false);
    try {
      const params = new URLSearchParams({ years: missingYears.join(",") });
      if (competition !== "nrl") params.set("competition", competition);
      const res = await fetch(`/api/team-stats?${params.toString()}`);
      if (!res.ok) throw new Error("Unable to load team stats");
      const data = (await res.json()) as TeamStat[];
      const fetchedYears = new Set(missingYears);
      setAllData((prev) => [
        ...prev.filter((row) => !fetchedYears.has(String(row.Year ?? ""))),
        ...data,
      ]);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [allData, competition, ensureAtLeastOneUnlockedYear, filterUnlockedYears]);

  const handleYearsChange = useCallback(async (years: string[]) => {
    const validYears = ensureAtLeastOneUnlockedYear(filterUnlockedYears(years));
    if (syncUrl) { navigateStats({ season: validYears.join(",") }); return; }
    await loadTeamYears(validYears);
    setSelectedYears(validYears);
  }, [syncUrl, navigateStats, ensureAtLeastOneUnlockedYear, filterUnlockedYears, loadTeamYears]);
  const handleTeamStatsTableYearsChange = useCallback(async (years: string[]) => {
    const validYears = ensureAtLeastOneUnlockedYear(filterUnlockedYears(years));
    if (syncUrl) { navigateStats({ season: validYears.join(",") }); return; }
    await loadTeamYears(validYears);
    setTeamStatsTableYears(validYears);
  }, [syncUrl, navigateStats, ensureAtLeastOneUnlockedYear, filterUnlockedYears, loadTeamYears]);
  const handleCompetitionChange = useCallback(async (nextCompetition: StatsCompetition) => {
    if (nextCompetition === competition) return;
    if (nextCompetition === "cup" && !hasClientCupAccess) return;
    if (syncUrl) { navigateStats({ competition: nextCompetition, season: null, sort: null, dir: null }); return; }
    const yearOptions = nextCompetition === "cup" ? cupAvailableYears : nextCompetition === "international" ? internationalAvailableYears : nextCompetition === "origin" ? originAvailableYears : availableYears;
    const nextUnlockedYears = yearOptions.filter((year) =>
      isAccessibleSeason(year, canAccessLoginSeason, "stats", hasClientProPlotAccess)
    );
    const preferredYears = nextCompetition === "international" ? ["2025"] : defaultYears;
    const nextDefaultYears = preferredYears.filter((year) => nextUnlockedYears.includes(year));
    const nextYears = nextDefaultYears.length > 0 ? nextDefaultYears : nextUnlockedYears.slice(0, 1);
    setCompetition(nextCompetition);
    setSelectedYears(nextYears);
    setTeamStatsTableYears(nextYears);
    setTeamStatsTableTeam("All Teams");
    if (nextCompetition === "nrl") {
      setAllData(initialData);
      return;
    }
    if (nextYears.length === 0) {
      setAllData([]);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ years: nextYears.join(","), competition: nextCompetition });
      const res = await fetch(`/api/team-stats?${params.toString()}`);
      if (res.ok) setAllData((await res.json()) as TeamStat[]);
    } finally {
      setLoading(false);
    }
  }, [syncUrl, navigateStats, availableYears, canAccessLoginSeason, competition, cupAvailableYears, defaultYears, hasClientCupAccess, hasClientProPlotAccess, initialData, internationalAvailableYears, originAvailableYears]);
  const [finalsMode, setFinalsMode] = useState("Yes");
  const [minMinutes, setMinMinutes] = useState(0);
  const [minutesMode, setMinutesMode] = useState("All");
  const [comparisonFiltersOpen, setComparisonFiltersOpen] = useState(false);

  const [team1, setTeam1] = useState("Broncos");
  const [team2, setTeam2] = useState("Storm");
  const [team1Perspective, setTeam1Perspective] = useState<TeamPerspective>("For");
  const [team2Perspective, setTeam2Perspective] = useState<TeamPerspective>("For");
  const [stat1, setStat1] = useState("Points");
  const [stat2, setStat2] = useState("All Run Metres");

  // Server-backed Teams (like NBA's /api/stats/teams): the table and the comparison come from
  // /api/stats/teams, so the browser never downloads seasons of team game rows.
  const serverTeams = syncUrl;
  const teamTableKey = useMemo(
    () => serverTeams && !comparisonMode && teamStatsTableYears.length > 0
      ? teamTableQuery({ competition, years: teamStatsTableYears, international: internationalCompetition, groupBy: teamStatsTableGroupBy, team: teamStatsTableTeam })
      : null,
    [comparisonMode, competition, internationalCompetition, serverTeams, teamStatsTableGroupBy, teamStatsTableTeam, teamStatsTableYears]
  );
  const teamCompareKey = useMemo(
    () => serverTeams && comparisonMode && selectedYears.length > 0
      ? teamCompareQuery({
          competition,
          years: selectedYears,
          historyYears: unlockedYears.length > 0 ? unlockedYears : selectedYears,
          international: internationalCompetition,
          finals: finalsMode === "No" ? "No" : "Yes",
          team1,
          perspective1: team1Perspective,
          team2,
          perspective2: team2Perspective,
        })
      : null,
    [comparisonMode, competition, finalsMode, internationalCompetition, selectedYears, serverTeams, team1, team1Perspective, team2, team2Perspective, unlockedYears]
  );
  const serverTable = useTeamStatsResult<TeamTableResult>(teamTableKey);
  const serverCompare = useTeamStatsResult<TeamCompareResult>(teamCompareKey);
  const serverResult = comparisonMode ? serverCompare : serverTable;
  const viewLoading = serverTeams ? !serverResult.shown && !serverResult.failed : loading;
  const viewLoadError = serverTeams ? serverResult.failed : loadError;
  const retryLoad = serverTeams ? serverResult.retry : () => void loadAllUnlockedYears();

  const competitionData = useMemo(
    () => serverTeams ? EMPTY_TEAM_ROWS : competition === "international" ? allData.filter((row) => matchesInternationalCompetition(row, internationalCompetition)) : allData,
    [allData, competition, internationalCompetition, serverTeams]
  );
  const dfYear = useMemo(
    () => filterTeamRowsByYear(competitionData, selectedYears),
    [competitionData, selectedYears]
  );
  const dfYearFinals = useMemo(
    () => filterTeamRowsByFinals(dfYear, finalsMode as "Yes" | "No"),
    [dfYear, finalsMode]
  );
  const plotDfYear = useMemo(
    () => filterTeamRowsByYear(competitionData, unlockedYears),
    [competitionData, unlockedYears]
  );
  const plotDfYearFinals = useMemo(
    () => filterTeamRowsByFinals(plotDfYear, finalsMode as "Yes" | "No"),
    [plotDfYear, finalsMode]
  );
  const teamDf = useMemo(() => dfYearFinals, [dfYearFinals]);
  const plotTeamDf = useMemo(() => plotDfYearFinals, [plotDfYearFinals]);
  const teamAgainstDf = useMemo(() => buildAgainstTeamStats(teamDf), [teamDf]);
  const plotTeamAgainstDf = useMemo(() => buildAgainstTeamStats(plotTeamDf), [plotTeamDf]);

  const localTeamList = useMemo(
    () => [...new Set(teamDf.map((r) => r.Team))].sort(),
    [teamDf]
  );
  const teamList = serverTeams ? serverCompare.shown?.teamList ?? EMPTY_STRINGS : localTeamList;

  const localStatList = useMemo(
    () =>
      (TEAM_STATS as unknown as string[]).filter((s) =>
        teamDf.some((r) => r[s] !== undefined)
      ),
    [teamDf]
  );
  const statList = serverTeams ? serverCompare.shown?.statList ?? EMPTY_STRINGS : localStatList;

  const teamStatsTableSourceRows = useMemo(
    () => filterTeamRowsByYear(competitionData, teamStatsTableYears),
    [competitionData, teamStatsTableYears]
  );

  const localTeamStatsTableTeamOptions = useMemo(
    () => ["All Teams", ...Array.from(new Set(teamStatsTableSourceRows.map((row) => row.Team))).filter(Boolean).sort()],
    [teamStatsTableSourceRows]
  );
  const teamStatsTableTeamOptions = serverTeams ? serverTable.shown?.teamOptions ?? ["All Teams"] : localTeamStatsTableTeamOptions;

  const teamStatsTableRows = useMemo<TeamStatsTableRow[]>(() => {
    if (serverTeams) {
      return (serverTable.shown?.rows ?? []).map((row) => ({ ...row, logoUrl: resolveTeamLogoUrl(row.team, teamLogos) }));
    }
    const filteredRows =
      teamStatsTableTeam === "All Teams"
        ? teamStatsTableSourceRows
        : teamStatsTableSourceRows.filter((row) => row.Team === teamStatsTableTeam);
    const byGroup = new Map<string, TeamStat[]>();

    for (const row of filteredRows) {
      const key = JSON.stringify(teamStatsTableGroupBy === "Year + Team" ? [row.Year, row.Team] : [row.Team]);
      const rows = byGroup.get(key) ?? [];
      rows.push(row);
      byGroup.set(key, rows);
    }

    return [...byGroup.entries()].map(([key, rows]) => {
      const team = rows[0]?.Team ?? "";
      const averages: Partial<Record<TeamStatsTableStatKey, number | null>> = {};
      const totals: Partial<Record<TeamStatsTableStatKey, number | null>> = {};
      for (const stat of TEAM_STATS_TABLE_COLUMNS) {
        const values = rows.map((row) => toFiniteNumber(row[stat]));
        averages[stat] = averageNumbers(values);
        const validValues = values.filter((value): value is number => value !== null && Number.isFinite(value));
        totals[stat] = validValues.length > 0 ? validValues.reduce((sum, value) => sum + value, 0) : null;
      }

      return {
        key,
        year: teamStatsTableGroupBy === "Year + Team" ? rows[0]?.Year ?? null : null,
        team,
        logoUrl: resolveTeamLogoUrl(team, teamLogos),
        games: rows.length,
        averages,
        totals,
      };
    });
  }, [serverTable.shown, serverTeams, teamLogos, teamStatsTableGroupBy, teamStatsTableSourceRows, teamStatsTableTeam]);

  const teamStatsTableBaseColumns = useMemo(
    () =>
      teamStatsTableGroupBy === "Year + Team"
        ? [TEAM_STATS_TABLE_YEAR_COLUMN, ...TEAM_STATS_TABLE_BASE_COLUMNS]
        : TEAM_STATS_TABLE_BASE_COLUMNS,
    [teamStatsTableGroupBy]
  );

  const sortedTeamStatsTableRows = useMemo(() => {
    const getSortValue = (row: TeamStatsTableRow): number | string | null => {
      if (teamStatsTableSort.column === "year") return row.year;
      if (teamStatsTableSort.column === "team") return row.team.toLowerCase();
      if (teamStatsTableSort.column === "games") return row.games;

      const statKey = teamStatsTableSort.column.slice("stat:".length) as TeamStatsTableStatKey;
      return teamStatsTableValueMode === "Total" ? row.totals[statKey] ?? null : row.averages[statKey] ?? null;
    };

    return [...teamStatsTableRows].sort((a, b) => {
      const aValue = getSortValue(a);
      const bValue = getSortValue(b);
      if (aValue === null && bValue === null) return a.team.localeCompare(b.team);
      if (aValue === null) return 1;
      if (bValue === null) return -1;

      const direction = teamStatsTableSort.direction === "asc" ? 1 : -1;
      if (typeof aValue === "number" && typeof bValue === "number") {
        if (aValue !== bValue) return (aValue - bValue) * direction;
        return a.team.localeCompare(b.team) || String(a.year ?? "").localeCompare(String(b.year ?? ""));
      }

      const valueComparison = String(aValue).localeCompare(String(bValue), undefined, { numeric: true, sensitivity: "base" }) * direction;
      return valueComparison || a.team.localeCompare(b.team) || String(a.year ?? "").localeCompare(String(b.year ?? ""));
    });
  }, [teamStatsTableRows, teamStatsTableSort, teamStatsTableValueMode]);

  const toggleTeamStatsTableSort = useCallback((column: TeamStatsTableSortKey) => {
    if (syncUrl) { navigateStats({ sort: column, dir: teamStatsTableSort.column === column && teamStatsTableSort.direction === "desc" ? "asc" : "desc" }); return; }
    setTeamStatsTableSort((current) => ({
      column,
      direction: current.column === column && current.direction === "desc" ? "asc" : "desc",
    }));
  }, [syncUrl, navigateStats, teamStatsTableSort]);


  useEffect(() => {
    if (teamList.length === 0) return;

    const hasTeam = (value: string) => teamList.some((team) => team === value);

    const findTeam = (candidates: string[]) => {
      for (const candidate of candidates) {
        const exact = teamList.find(
          (team) => team.toLowerCase() === candidate.toLowerCase()
        );
        if (exact) return exact;
      }

      for (const candidate of candidates) {
        const partial = teamList.find((team) =>
          team.toLowerCase().includes(candidate.toLowerCase())
        );
        if (partial) return partial;
      }

      return null;
    };

    const defaultTeam1 = findTeam(DEFAULT_TEAM_1_CANDIDATES) ?? teamList[0];

    if (!team1 || !hasTeam(team1)) {
      setTeam1(defaultTeam1);
    }

    if (team2 === "None") {
      const defaultTeam2 = findTeam(DEFAULT_TEAM_2_CANDIDATES);
      if (defaultTeam2 && defaultTeam2 !== defaultTeam1) {
        setTeam2(defaultTeam2);
      }
      return;
    }

    if (!hasTeam(team2) || team2 === defaultTeam1) {
      const defaultTeam2 = findTeam(DEFAULT_TEAM_2_CANDIDATES);
      if (defaultTeam2 && defaultTeam2 !== defaultTeam1) {
        setTeam2(defaultTeam2);
      } else {
        setTeam2("None");
      }
    }
  }, [team1, team2, teamList]);

  useEffect(() => {
    if (selectedYears.length > 0 || unlockedYears.length === 0) return;
    setSelectedYears(unlockedYears.slice(0, 1));
  }, [selectedYears.length, unlockedYears]);

  useEffect(() => {
    if (teamStatsTableYears.length > 0 || unlockedYears.length === 0) return;
    setTeamStatsTableYears(unlockedYears.slice(0, 1));
  }, [teamStatsTableYears.length, unlockedYears]);

  useEffect(() => {
    if (teamStatsTableGroupBy === "Year + Team" || teamStatsTableSort.column !== "year") return;
    setTeamStatsTableSort({ column: "team", direction: "asc" });
  }, [teamStatsTableGroupBy, teamStatsTableSort.column]);

  useEffect(() => {
    if (serverTeams || hasBootstrappedFetch.current) return;
    if (initialData.length > 0 || allData.length > 0) {
      hasBootstrappedFetch.current = true;
      return;
    }
    if (unlockedYears.length === 0) return;
    hasBootstrappedFetch.current = true;
    void loadAllUnlockedYears();
  }, [allData.length, initialData.length, loadAllUnlockedYears, serverTeams, unlockedYears.length]);

  useEffect(() => {
    const validYears = selectedYears.filter((year) => unlockedYears.includes(year));
    const hasChanged =
      validYears.length !== selectedYears.length ||
      validYears.some((year, index) => year !== selectedYears[index]);
    if (!hasChanged) return;
    void handleYearsChange(validYears);
  }, [handleYearsChange, selectedYears, unlockedYears]);

  useEffect(() => {
    const validYears = teamStatsTableYears.filter((year) => unlockedYears.includes(year));
    const hasChanged =
      validYears.length !== teamStatsTableYears.length ||
      validYears.some((year, index) => year !== teamStatsTableYears[index]);
    if (!hasChanged) return;
    void handleTeamStatsTableYearsChange(validYears);
  }, [handleTeamStatsTableYearsChange, teamStatsTableYears, unlockedYears]);

  useEffect(() => {
    if (serverTeams) return;
    const loadedYears = [...new Set(allData.map((row) => row.Year))];
    const missingUnlockedYear = unlockedYears.some((year) => !loadedYears.includes(year));
    const hasLockedYearLoaded = loadedYears.some((year) => !unlockedYears.includes(year));
    if (!missingUnlockedYear && !hasLockedYearLoaded) return;
    void loadAllUnlockedYears();
  }, [allData, loadAllUnlockedYears, serverTeams, unlockedYears]);

  const effectiveT1 = team1 || teamList[0] || "";
  const hasCompareData = serverTeams ? teamList.length > 0 : competitionData.length > 0;
  const effectiveT1Label = team1Perspective === "Against" ? `${effectiveT1} Against` : effectiveT1;
  const effectiveT2Label = team2Perspective === "Against" ? `${team2} Against` : team2;
  const t1BaseRows = team1Perspective === "Against" ? teamAgainstDf : teamDf;
  const t2BaseRows = team2Perspective === "Against" ? teamAgainstDf : teamDf;
  const t1PlotBaseRows = team1Perspective === "Against" ? plotTeamAgainstDf : plotTeamDf;
  const t2PlotBaseRows = team2Perspective === "Against" ? plotTeamAgainstDf : plotTeamDf;

  const shownTeamCompare = serverCompare.shown;
  const t1Rows = useMemo(
    () => serverTeams ? shownTeamCompare?.t1Rows ?? EMPTY_TEAM_ROWS : t1BaseRows.filter((r) => r.Team === effectiveT1),
    [effectiveT1, serverTeams, shownTeamCompare, t1BaseRows]
  );
  const t2Rows = useMemo(
    () => serverTeams ? (team2 !== "None" ? shownTeamCompare?.t2Rows ?? EMPTY_TEAM_ROWS : EMPTY_TEAM_ROWS) : (team2 !== "None" ? t2BaseRows.filter((r) => r.Team === team2) : []),
    [serverTeams, shownTeamCompare, t2BaseRows, team2]
  );
  const t1PlotRows = useMemo(
    () => serverTeams ? shownTeamCompare?.t1PlotRows ?? EMPTY_TEAM_ROWS : t1PlotBaseRows.filter((r) => r.Team === effectiveT1),
    [effectiveT1, serverTeams, shownTeamCompare, t1PlotBaseRows]
  );
  const t2PlotRows = useMemo(
    () => serverTeams ? (team2 !== "None" ? shownTeamCompare?.t2PlotRows ?? EMPTY_TEAM_ROWS : EMPTY_TEAM_ROWS) : (team2 !== "None" ? t2PlotBaseRows.filter((r) => r.Team === team2) : []),
    [serverTeams, shownTeamCompare, t2PlotBaseRows, team2]
  );

  const statsToShow = useMemo(
    () => [stat1, ...(stat2 !== "None" ? [stat2] : [])],
    [stat1, stat2]
  );

  const summaryRows = useMemo(() => {
    const rows = computeSummary(effectiveT1Label, t1Rows as unknown as PlayerStat[], statsToShow);
    if (team2 !== "None") {
      rows.push(...computeSummary(effectiveT2Label, t2Rows as unknown as PlayerStat[], statsToShow));
    }
    return rows;
  }, [effectiveT1Label, effectiveT2Label, t1Rows, team2, t2Rows, statsToShow]);

  const entities = useMemo(() => {
    const e = [{ name: effectiveT1Label, rows: t1Rows as (PlayerStat | TeamStat)[] }];
    if (team2 !== "None") e.push({ name: effectiveT2Label, rows: t2Rows as (PlayerStat | TeamStat)[] });
    return e;
  }, [effectiveT1Label, effectiveT2Label, t1Rows, team2, t2Rows]);

  const percentileResults = useMemo(() => {
    if (serverTeams) {
      const pick = (results: TeamCompareResult["t1Percentiles"], entity: string) =>
        statsToShow.flatMap((stat) => results.filter((r) => r.stat === stat).map((r) => ({ ...r, entity })));
      return [
        ...pick(shownTeamCompare?.t1Percentiles ?? [], effectiveT1Label),
        ...(team2 !== "None" ? pick(shownTeamCompare?.t2Percentiles ?? [], effectiveT2Label) : []),
      ];
    }
    const results = computePercentileRanks(
      effectiveT1,
      t1Rows as unknown as PlayerStat[],
      t1BaseRows as unknown as PlayerStat[],
      statsToShow,
      "Team"
    ).map((result) => ({ ...result, entity: effectiveT1Label }));
    if (team2 !== "None") {
      results.push(
        ...computePercentileRanks(
          team2,
          t2Rows as unknown as PlayerStat[],
          t2BaseRows as unknown as PlayerStat[],
          statsToShow,
          "Team"
        ).map((result) => ({ ...result, entity: effectiveT2Label }))
      );
    }
    return results;
  }, [effectiveT1, effectiveT1Label, effectiveT2Label, t1Rows, t1BaseRows, t2BaseRows, team2, t2Rows, statsToShow, serverTeams, shownTeamCompare]);

  const recentFormResults = useMemo(() => {
    const results = computeRecentForm(effectiveT1Label, t1Rows as unknown as PlayerStat[], statsToShow);
    if (team2 !== "None") {
      results.push(...computeRecentForm(effectiveT2Label, t2Rows as unknown as PlayerStat[], statsToShow));
    }
    return results;
  }, [effectiveT1Label, effectiveT2Label, t1Rows, team2, t2Rows, statsToShow]);

  const chartPanels = useMemo(() => {
    const panels: { id: string; title: string; content: React.ReactNode; wide?: boolean }[] = [];
    const hasTwoTeams = team2 !== "None";
    const hasTwoStats = stat2 !== "None";

    if (hasTwoStats) {
      panels.push({
        id: "corr-t1",
        title: `${effectiveT1Label}: ${stat1} vs ${stat2}`,
        content: (
          <ScatterCorrelation
            rows={t1Rows as unknown as PlayerStat[]}
            statX={stat1}
            statY={stat2}
            title={`${effectiveT1Label} \u2014 ${stat1} vs ${stat2}`}
            label={effectiveT1Label}
          />
        ),
      });
      if (hasTwoTeams) {
        panels.push({
          id: "corr-t2",
          title: `${effectiveT2Label}: ${stat1} vs ${stat2}`,
          content: (
            <ScatterCorrelation
              rows={t2Rows as unknown as PlayerStat[]}
              statX={stat1}
              statY={stat2}
              title={`${effectiveT2Label} \u2014 ${stat1} vs ${stat2}`}
              label={effectiveT2Label}
            />
          ),
        });
      }
    }

    panels.push({
      id: "dist-1",
      title: `${stat1} Distribution`,
      content: (
          <KDEDistribution
            title={`${stat1} Distribution`}
            stat={stat1}
            series={[
              { label: effectiveT1Label, values: t1Rows.map((r) => toFiniteNumber(r[stat1])).filter((v): v is number => v !== null) },
              ...(hasTwoTeams
                ? [{ label: effectiveT2Label, values: t2Rows.map((r) => toFiniteNumber(r[stat1])).filter((v): v is number => v !== null), color: "var(--color-chart-secondary)" }]
                : []),
            ]}
          />
      ),
    });
    if (hasTwoStats) {
      panels.push({
        id: "dist-2",
        title: `${stat2} Distribution`,
        content: (
          <KDEDistribution
            title={`${stat2} Distribution`}
            stat={stat2}
            series={[
              { label: effectiveT1Label, values: t1Rows.map((r) => toFiniteNumber(r[stat2])).filter((v): v is number => v !== null) },
              ...(hasTwoTeams
                ? [{ label: effectiveT2Label, values: t2Rows.map((r) => toFiniteNumber(r[stat2])).filter((v): v is number => v !== null), color: "var(--color-chart-secondary)" }]
                : []),
            ]}
          />
        ),
      });
    }

    panels.push({
      id: "rolling-t1",
      title: `${effectiveT1Label}: ${stat1} Rolling Average`,
      wide: true,
      content: (
        <FantasyGameLogTrendBrush
          rows={t1PlotRows}
          headerTitle="Rolling Average Plot"
          valueLabel={stat1}
          primarySeriesLabel={effectiveT1Label}
          valueAccessor={(row) => toFiniteNumber(row[stat1]) ?? 0}
        />
      ),
    });
    if (hasTwoTeams) {
      panels.push({
        id: "rolling-t2",
        title: `${effectiveT2Label}: ${stat1} Rolling Average`,
        wide: true,
        content: (
          <FantasyGameLogTrendBrush
            rows={t2PlotRows}
            headerTitle="Rolling Average Plot"
            valueLabel={stat1}
            primarySeriesLabel={effectiveT2Label}
            primaryBarColor="rgba(180, 112, 255, 0.42)"
            valueAccessor={(row) => toFiniteNumber(row[stat1]) ?? 0}
          />
        ),
      });
    }
    if (hasTwoStats) {
      panels.push({
        id: "rolling-t1-stat2",
        title: `${effectiveT1Label}: ${stat2} Rolling Average`,
        wide: true,
        content: (
          <FantasyGameLogTrendBrush
            rows={t1PlotRows}
            headerTitle="Rolling Average Plot"
            valueLabel={stat2}
            primarySeriesLabel={effectiveT1Label}
            valueAccessor={(row) => toFiniteNumber(row[stat2]) ?? 0}
          />
        ),
      });
      if (hasTwoTeams) {
        panels.push({
          id: "rolling-t2-stat2",
          title: `${effectiveT2Label}: ${stat2} Rolling Average`,
          wide: true,
          content: (
            <FantasyGameLogTrendBrush
              rows={t2PlotRows}
              headerTitle="Rolling Average Plot"
              valueLabel={stat2}
              primarySeriesLabel={effectiveT2Label}
              primaryBarColor="rgba(180, 112, 255, 0.42)"
              valueAccessor={(row) => toFiniteNumber(row[stat2]) ?? 0}
            />
          ),
        });
      }
    }

    panels.push({
      id: "opp-t1",
      title: `${effectiveT1Label}: ${stat1} Avg vs Opponent`,
      wide: true,
      content: <OpponentAverageHeatmap rows={t1PlotRows} stat={stat1} />,
    });
    if (hasTwoTeams) {
      panels.push({
        id: "opp-t2",
        title: `${effectiveT2Label}: ${stat1} Avg vs Opponent`,
        wide: true,
        content: <OpponentAverageHeatmap rows={t2PlotRows} stat={stat1} />,
      });
    }
    if (hasTwoStats) {
      panels.push({
        id: "opp-t1-stat2",
        title: `${effectiveT1Label}: ${stat2} Avg vs Opponent`,
        wide: true,
        content: <OpponentAverageHeatmap rows={t1PlotRows} stat={stat2} />,
      });
      if (hasTwoTeams) {
        panels.push({
          id: "opp-t2-stat2",
          title: `${effectiveT2Label}: ${stat2} Avg vs Opponent`,
          wide: true,
          content: <OpponentAverageHeatmap rows={t2PlotRows} stat={stat2} />,
        });
      }
    }

    return panels;
  }, [
    effectiveT1Label, effectiveT2Label, team2, stat1, stat2, t1Rows, t2Rows, t1PlotRows, t2PlotRows,
  ]);

  const filteredChartPanels = useMemo(
    () => chartPanels.filter((panel) => !/Rolling Average|Avg vs Opponent/i.test(panel.title)),
    [chartPanels]
  );

  const historyChartPanels = useMemo(
    () => chartPanels.filter((panel) => /Rolling Average|Avg vs Opponent/i.test(panel.title)),
    [chartPanels]
  );

  return (
    <div className="team-stats-page space-y-4">
      <div className="flex items-end gap-3">
        <CompetitionToggle
          value={competition}
          onChange={(value) => void handleCompetitionChange(value)}
          canAccessCup={hasClientCupAccess}
          showInternational
          showOrigin
          hideLabel
          className="stats-competition"
          logoOverrides={{
            cup: ["/images/competitions/nsw-cup.png"],
            origin: ["/images/competitions/origin-transparent.png"],
            international: ["/images/competitions/international.png"],
          }}
        />
      </div>
      {competition === "international" ? (
        <div className="w-40"><Select label="Competition" value={internationalCompetition} options={INTERNATIONAL_COMPETITIONS.map((option) => ({ value: option.value, label: option.label }))} onChange={setInternationalCompetition} /></div>
      ) : null}
      {viewLoadError ? <DataState onRetry={retryLoad}>Team stats could not load.</DataState> : null}
      {TEAM_STATS_TABLE_ENABLED && !comparisonMode && (
        <>
          <StatsFilterBar primary={<><SeasonSelect value={teamStatsTableYears} options={activeAvailableYears} onChange={(values) => void handleTeamStatsTableYearsChange(values)} />
<Select label="Team" value={teamStatsTableTeam} options={teamStatsTableTeamOptions} onChange={setTeamStatsTableTeam} />
<Select label="Values" value={teamStatsTableValueMode} options={["Average", "Total"]} onChange={(value) => setTeamStatsTableValueMode(value as TeamStatsTableValueMode)} /></>} summary={[teamStatsTableGroupBy !== "Team" && teamStatsTableGroupBy]} onReset={() => { setTeamStatsTableTeam("All Teams"); setTeamStatsTableGroupBy("Team"); setTeamStatsTableValueMode("Average"); }}>
<Select
                label="Group"
                value={teamStatsTableGroupBy}
                options={[...TEAM_STATS_TABLE_GROUP_OPTIONS]}
                onChange={(value) => {
                  setTeamStatsTableGroupBy(value as TeamStatsTableGroupBy);
                  if (syncUrl && teamStatsTableSort.column === "year" && value !== "Year + Team") navigateStats({ sort: "team", dir: "asc" });
                }}
              />
</StatsFilterBar>
        <section className="team-stats-table overflow-hidden rounded-xl border border-nrl-border bg-nrl-panel shadow-[0_18px_42px_rgba(0,0,0,0.18)]">
          <div className="relative h-[396px] overflow-auto pb-3">
            {sortedTeamStatsTableRows.length === 0 ? (
              <div className="pointer-events-none absolute left-0 right-0 top-12 z-[7] flex h-24 items-center justify-center px-4 text-center text-sm font-black text-nrl-accent sm:top-14">
                No teams match the selected filters.
              </div>
            ) : null}
            <table className="min-w-[2200px] border-collapse text-left text-xs sm:min-w-[2400px]">
              <thead>
                <tr>
                  {teamStatsTableBaseColumns.map((column) => {
                    const active = teamStatsTableSort.column === column.key;
                    return (
                      <th
                        key={column.key}
                        className={`sticky top-0 border-b border-r border-nrl-border bg-nrl-inset h-[46px] px-[14px] py-0 font-[family-name:var(--font-table-mono)] text-[9px] font-medium uppercase leading-none tracking-[0.07em] last:border-r-0 sm:px-2.5 sm:tracking-[0.07em] ${active ? "z-[6] bg-nrl-inset text-nrl-accent shadow-[-10px_0_18px_rgba(0,0,0,0.26)]" : "z-[2] text-nrl-text"} ${column.key === "year" ? "w-20 min-w-20 max-w-20 sm:w-[5.5rem] sm:min-w-[5.5rem] sm:max-w-[5.5rem]" : ""} ${column.key === "team" ? "team-stats-identity left-0 !z-[8]" : ""} ${column.key === "games" ? "w-16 min-w-16 max-w-16 sm:w-[5rem] sm:min-w-[5rem] sm:max-w-[5rem]" : ""} ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : "text-left"}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleTeamStatsTableSort(column.key)}
                          className={`inline-flex w-full cursor-pointer items-center gap-1 whitespace-nowrap hover:text-nrl-accent ${column.align === "right" ? "justify-end" : column.align === "center" ? "justify-center" : "justify-start"}`}
                          title={`Sort by ${column.label}`}
                        >
                          <span>{column.label}</span>
                          <span aria-hidden="true" className={active ? "text-nrl-accent" : "text-nrl-muted/70"}>{active ? (teamStatsTableSort.direction === "asc" ? "↑" : "↓") : "↕"}</span>
                        </button>
                      </th>
                    );
                  })}
                  {TEAM_STATS_TABLE_COLUMNS.map((stat) => {
                    const key = `stat:${stat}` as TeamStatsTableSortKey;
                    const active = teamStatsTableSort.column === key;
                    return (
                      <th
                        key={stat}
                        className={`sticky top-0 border-b border-r border-nrl-border bg-nrl-inset px-3 py-3 text-center text-[10px] font-black uppercase tracking-[0.16em] last:border-r-0 sm:px-4 sm:text-[11px] ${active ? "z-[6] bg-nrl-inset text-nrl-accent shadow-[-10px_0_18px_rgba(0,0,0,0.26)]" : "z-[2] text-nrl-text"}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleTeamStatsTableSort(key)}
                          className="inline-flex w-full cursor-pointer items-center justify-center gap-1 whitespace-nowrap hover:text-nrl-accent"
                          title={`${stat} — sort`}
                          aria-label={`Sort by ${stat}`}
                        >
                          <span>{statAbbreviation(stat)}</span>
                          <span aria-hidden="true" className={active ? "text-nrl-accent" : "text-nrl-muted/70"}>{active ? (teamStatsTableSort.direction === "asc" ? "↑" : "↓") : "↕"}</span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {sortedTeamStatsTableRows.length === 0 ? (
                  <tr>
                    <td colSpan={teamStatsTableBaseColumns.length + TEAM_STATS_TABLE_COLUMNS.length} className="h-24 px-3 py-6"><DataState loading={viewLoading} onRetry={retryLoad}>{viewLoading ? "Loading team stats…" : "No team stats match these filters. Try another season or team."}</DataState></td>
                  </tr>
                ) : (
                  sortedTeamStatsTableRows.map((row) => (
                    <tr key={row.key} className="border-b border-nrl-border/70 transition-colors hover:bg-nrl-panel-2/60">
                      {teamStatsTableGroupBy === "Year + Team" ? (
                        <td className={`text-center tabular-nums ${teamStatsTableSort.column === "year" ? "bg-nrl-panel-2 text-nrl-accent" : "text-[#cfd6e8]"}`}>{row.year ?? "-"}</td>
                      ) : null}
                      <td className="team-stats-identity sticky left-0 z-[3] border-r border-nrl-border bg-nrl-panel">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="grid h-7 w-7 shrink-0 place-items-center overflow-hidden rounded-full border border-nrl-border bg-nrl-panel-2">
                            {row.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={row.logoUrl} alt="" className="h-6 w-6 object-contain" loading="lazy" />
                            ) : <span className="text-[9px] font-bold">{row.team.slice(0, 2)}</span>}
                          </div>
                          <span className="min-w-0 truncate font-[family-name:var(--font-table-sans)] text-xs font-bold leading-none text-nrl-text" title={row.team}>{row.team}</span>
                        </div>
                      </td>
                      <td className={`w-16 min-w-16 max-w-16 sm:w-[5rem] sm:min-w-[5rem] sm:max-w-[5rem] px-3 py-2 border-r border-nrl-border/60 text-right font-[family-name:var(--font-table-mono)] text-[12px] font-medium leading-none tabular-nums whitespace-nowrap sm:px-4 ${teamStatsTableSort.column === "games" ? "z-[4] bg-nrl-panel-2 text-nrl-accent shadow-[-10px_0_18px_rgba(0,0,0,0.22)]" : "text-[#cfd6e8]"}`}>
                        {row.games}
                      </td>
                      {TEAM_STATS_TABLE_COLUMNS.map((stat) => {
                        const active = teamStatsTableSort.column === `stat:${stat}`;
                        return (
                          <td
                            key={`${row.key}-${stat}`}
                            className={`px-3 py-2 border-r border-nrl-border/60 text-right font-[family-name:var(--font-table-mono)] text-[12px] font-medium leading-none tabular-nums whitespace-nowrap last:border-r-0 sm:px-4 ${active ? "z-[4] bg-nrl-panel-2 text-nrl-accent shadow-[-10px_0_18px_rgba(0,0,0,0.22)]" : "text-[#cfd6e8]"}`}
                          >
                            {formatTableNumber(
                              teamStatsTableValueMode === "Total" ? row.totals[stat] ?? null : row.averages[stat] ?? null
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
        </>
      )}
      {comparisonMode ? <>
      <TeamSelectors
            teamList={teamList}
            team1={effectiveT1}
            onTeam1Change={setTeam1}
            team1Perspective={team1Perspective}
            onTeam1PerspectiveChange={setTeam1Perspective}
            team2={team2}
            onTeam2Change={setTeam2}
            team2Perspective={team2Perspective}
            onTeam2PerspectiveChange={setTeam2Perspective}
            statList={statList}
            stat1={stat1}
            onStat1Change={setStat1}
            stat2={stat2}
            onStat2Change={setStat2}
          filters={<FilterBar
              years={activeAvailableYears}
              selectedYears={selectedYears}
              onYearsChange={handleYearsChange}
              finalsMode={finalsMode}
              onFinalsModeChange={setFinalsMode}
              minutesThreshold={minMinutes}
              onMinutesThresholdChange={setMinMinutes}
              minutesMode={minutesMode}
              onMinutesModeChange={setMinutesMode}
              showPosition={false}
              showMinutes={false}
            />} filtersOpen={comparisonFiltersOpen} onFiltersOpenChange={setComparisonFiltersOpen} summary={[selectedYears.join(", "), finalsMode !== "Yes" && finalsMode]} />
      {viewLoading && (
        <div className="flex justify-center py-6 md:py-8">
          <span
            aria-label="Loading"
            role="status"
            className="h-10 w-10 animate-spin rounded-full border-[3px] border-nrl-accent/25 border-t-nrl-accent"
          />
        </div>
      )}
      {!viewLoading && !viewLoadError && !hasCompareData && (
        <div className="rounded-lg border border-nrl-border bg-nrl-panel p-6 text-center text-nrl-muted">
          <div>No data available for the selected season.</div>
        </div>
      )}
      {hasCompareData && (
        <>
          <SummaryPanel
            entities={entities}
            entity="team"
            summaryRows={summaryRows}
            percentileResults={percentileResults}
            recentFormResults={recentFormResults}
            rankingMode="rank"
          />

          <ChartPanelGrid panels={filteredChartPanels} unlockAll={hasClientProPlotAccess} />

          {historyChartPanels.length > 0 ? (
            <div className="rounded-lg border border-nrl-border bg-nrl-panel p-4">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-nrl-accent">
                Full History Plots
              </div>
              <div className="mt-4 text-xs text-nrl-muted">
                Rolling average and avg vs opponent use the full unlocked-year history rather than the filters above.
              </div>
              <ChartPanelGrid panels={historyChartPanels} unlockAll={hasClientProPlotAccess} />
            </div>
          ) : null}
        </>
      )}
      </> : null}
    </div>
  );
}
