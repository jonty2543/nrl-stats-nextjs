"use client"

import { useStatsNavigation } from "@/components/site/use-stats-navigation"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { ImageWithFallback } from "@/components/ui/image-with-fallback"
import { StatsFilterBar } from "@/components/filters/stats-filter-bar";
import { CompetitionToggle } from "@/components/ui/competition-toggle"
import { PillRadio } from "@/components/ui/pill-radio"
import { PlayerImageWithFallback } from "@/components/ui/player-image-with-fallback"
import { Select } from "@/components/ui/select"
import { SeasonSelect } from "@/components/filters/season-select"
import { playerSlug } from "@/lib/data/player-slug"
import type { TeamStat } from "@/lib/data/types"
import { buildTeamRankings, playerRankingQuery, type RankingEntry, INTERNATIONAL_COMPETITIONS, matchesInternationalCompetition, STAT_OPTIONS, TEAM_STAT_OPTIONS, type FormWindow, type SortDirection, type StatOption, type ValueMode } from "@/lib/data/rankings"

interface RankingsDashboardProps {
  initialCompetition?: RankingCompetition
  syncUrl?: boolean
  initialSort?: string | null
  initialSortDirection?: SortDirection
  selectedYear: string
  teamRows: TeamStat[]
  teamLogos: Record<string, string>
  availableYears: string[]
  cupAvailableYears: string[]
  internationalAvailableYears: string[]
  originAvailableYears: string[]
  canAccessCup: boolean
}

interface CompetitionRows {
  teamRows?: TeamStat[]
}

type RankingView = "players" | "teams"
type RankingSection = "rankings" | "form"
type RankingCompetition = "nrl" | "cup" | "international" | "origin"

interface RankingDiscoveryOption {
  id: string
  sentence: string
  category: string
  view: RankingView
  section: RankingSection
  statKey: string
  perStatKey: string
  position: string
  formWindow: FormWindow
  mode: ValueMode
}

const POSITION_ORDER = ["Fullback", "Winger", "Centre", "Half", "Edge", "Middle", "Hooker"]
const POSITION_FILTERS = ["All Positions", ...POSITION_ORDER]

const RANKING_SEARCH_STOP_WORDS = new Set(["a", "an", "and", "are", "by", "for", "has", "have", "i", "in", "is", "me", "of", "rank", "ranking", "rankings", "show", "the", "to", "want", "which", "who"])

function normaliseRankingSearch(value: string): string {
  return value.toLowerCase().replace(/meters/g, "metres").replace(/[^a-z0-9]+/g, " ").trim()
}

function rankingSearchTokens(value: string): string[] {
  return normaliseRankingSearch(value).split(/\s+/).filter((token) => token && !RANKING_SEARCH_STOP_WORDS.has(token))
}

function statSearchAliases(option: StatOption): string[] {
  const aliases = [option.key, option.label]
  if (option.key === "All Run Metres") aliases.push("run metre", "run metres", "running metres")
  if (option.key === "All Runs") aliases.push("run", "runs", "carry", "carries")
  if (option.key === "Post Contact Metres") aliases.push("post contact metres", "post-contact metres", "pcm")
  if (option.key === "Mins Played") aliases.push("minute", "minutes", "mins")
  if (option.key === "Fantasy") aliases.push("fantasy points", "fantasy score")
  if (option.key === "Tackles Made") aliases.push("tackle", "tackles")
  return aliases.map(normaliseRankingSearch)
}

function findRankingStat(query: string, options: StatOption[]): string | null {
  const normalized = ` ${normaliseRankingSearch(query)} `
  let match: { key: string; length: number } | null = null
  for (const option of options) {
    for (const alias of statSearchAliases(option)) {
      if (normalized.includes(` ${alias} `) && (!match || alias.length > match.length)) {
        match = { key: option.key, length: alias.length }
      }
    }
  }
  return match?.key ?? null
}

function findRankingPosition(query: string): string {
  const normalized = ` ${normaliseRankingSearch(query)} `
  const aliases: Array<{ position: string; values: string[] }> = [
    { position: "Fullback", values: ["fullback", "fullbacks"] },
    { position: "Winger", values: ["wing", "winger", "wingers"] },
    { position: "Centre", values: ["centre", "centres", "center", "centers"] },
    { position: "Half", values: ["half", "halves", "halfback", "five eighth"] },
    { position: "Edge", values: ["edge", "edges", "second row"] },
    { position: "Middle", values: ["middle", "middles", "prop", "props", "lock"] },
    { position: "Hooker", values: ["hooker", "hookers", "dummy half"] },
  ]
  return aliases.find(({ values }) => values.some((value) => normalized.includes(` ${value} `)))?.position ?? "All Positions"
}

function perStatUnitLabel(key: string, options: StatOption[]): string {
  const special: Record<string, string> = {
    "All Runs": "run",
    Passes: "pass",
    Receipts: "receipt",
    "Mins Played": "minute",
    Kicks: "kick",
    "Play The Ball": "play the ball",
  }
  return special[key] ?? statLabel(key, options).toLowerCase()
}

function rankingSuggestionSentence(option: Omit<RankingDiscoveryOption, "id" | "sentence" | "category">): string {
  const options = option.view === "teams" ? TEAM_STAT_OPTIONS : STAT_OPTIONS
  const primary = statLabel(option.statKey, options)
  const per = option.perStatKey ? ` per ${perStatUnitLabel(option.perStatKey, options)}` : ""
  const subject = option.view === "teams" ? "teams" : option.position === "All Positions" ? "players" : `${option.position.toLowerCase()}s`
  if (option.section === "form") return `Which ${subject} improved their L${option.formWindow} ${primary.toLowerCase()}${per} most?`
  return `Rank ${subject} by ${option.mode === "total" && !option.perStatKey ? "total " : ""}${primary.toLowerCase()}${per}.`
}

function buildRankingSuggestions(query: string): RankingDiscoveryOption[] {
  const normalized = normaliseRankingSearch(query)
  if (!normalized) return []
  const view: RankingView = /\bteam|teams\b/.test(normalized) ? "teams" : "players"
  const section: RankingSection = /\bform|recent|improv|increase|l3|l5\b/.test(normalized) ? "form" : "rankings"
  const formWindow: FormWindow = /\bl5\b|last 5|last five/.test(normalized) ? 5 : 3
  const mode: ValueMode = /\btotal|totals\b/.test(normalized) ? "total" : "average"
  const position = view === "players" ? findRankingPosition(query) : "All Positions"
  const options = view === "teams" ? TEAM_STAT_OPTIONS : STAT_OPTIONS
  const perParts = normalized.split(/\bper\b/)
  const explicitPrimary = findRankingStat(perParts[0] ?? normalized, options)
  const explicitPer = perParts.length > 1 ? findRankingStat(perParts.slice(1).join(" "), options) : null
  const queryTokens = rankingSearchTokens(query)
  const candidates = explicitPrimary
    ? [explicitPrimary]
    : options
        .map((option) => ({
          key: option.key,
          score: rankingSearchTokens(`${option.key} ${option.label}`).filter((token) => queryTokens.some((queryToken) => token.startsWith(queryToken) || queryToken.startsWith(token))).length,
        }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(({ key }) => key)

  const primaryKeys = candidates.length > 0 ? candidates : ["All Run Metres", "Fantasy", "Try Assists"]
  return primaryKeys.map((primaryKey) => {
    const base = { view, section, statKey: primaryKey, perStatKey: explicitPer ?? "", position, formWindow, mode }
    return {
      ...base,
      id: `${view}-${section}-${primaryKey}-${explicitPer ?? "none"}-${position}-${formWindow}`,
      sentence: rankingSuggestionSentence(base),
      category: `${view === "teams" ? "Teams" : "Players"} · ${section === "form" ? "Form" : "Rankings"}`,
    }
  })
}

function initialisedPlayerName(value: string): string {
  const parts = value.trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return value.trim()
  return `${parts[0].charAt(0).toUpperCase()}. ${parts.slice(1).join(" ")}`
}

function statLabel(key: string, options = STAT_OPTIONS): string {
  return options.find((option) => option.key === key)?.label ?? key
}

function statInitials(key: string, options = STAT_OPTIONS): string {
  const label = statLabel(key, options)
  const special: Record<string, string> = {
    "1 Point Field Goals": "1FG",
    "2 Point Field Goals": "2FG",
    "40/20s": "40/20",
    "20/40s": "20/40",
  }
  if (special[label]) return special[label]
  return label
    .replace(/\bAll\b/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("")
}

function formatRankingValue(value: number, isRatio: boolean): string {
  if (!Number.isFinite(value)) return "-"
  if (isRatio) return value.toFixed(2)
  if (Math.abs(value) < 10) return value.toFixed(1)
  return Math.round(value).toLocaleString()
}

function formatCountValue(value: number): string {
  if (!Number.isFinite(value)) return "-"
  return Math.round(value).toLocaleString()
}

function formatFormChange(value: number, isRatio: boolean): string {
  const formatted = formatRankingValue(Math.abs(value), isRatio)
  if (formatted === "-") return formatted
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatted}`
}

const LOWER_IS_BETTER_RANKING_STATS = new Set([
  "Errors",
  "Handling Errors",
  "Missed Tackles",
  "Ineffective Tackles",
  "One on One Lost",
  "Penalties",
  "Ruck Infringements",
  "Inside 10 Metres",
  "Kicked Dead",
  "On Report",
  "Sin Bins",
  "Send Offs",
])

function formChangeClass(value: number, statKey: string): string {
  const improvement = LOWER_IS_BETTER_RANKING_STATS.has(statKey) ? -value : value
  if (improvement > 0) return "text-nrl-accent"
  if (improvement < 0) return "text-rose-300"
  return "text-nrl-muted"
}



export function RankingsDashboard({ initialCompetition = "nrl", syncUrl = false, initialSort = null, initialSortDirection = "desc", selectedYear, teamRows, teamLogos, availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears, canAccessCup }: RankingsDashboardProps) {
  const navigateStats = useStatsNavigation()
  const [competition, setCompetition] = useState<RankingCompetition>(initialCompetition)
  const [activeYear, setActiveYear] = useState(selectedYear)
  const [activeTeamRows, setActiveTeamRows] = useState<TeamStat[]>(teamRows)
  const [competitionLoading, setCompetitionLoading] = useState(false)
  // Team rows only: player rankings come ranked from /api/stats/rankings.
  const competitionRowsRef = useRef(new Map<string, CompetitionRows>(
    teamRows.length > 0 ? [[`${initialCompetition}:${selectedYear}`, { teamRows }]] : []
  ))
  const urlStateKey = `${initialCompetition}:${selectedYear}`
  const [appliedUrlState, setAppliedUrlState] = useState(urlStateKey)
  if (syncUrl && appliedUrlState !== urlStateKey) {
    setAppliedUrlState(urlStateKey)
    setCompetition(initialCompetition)
    setActiveYear(selectedYear)
    setActiveTeamRows(teamRows)
  }
  const competitionRequestsRef = useRef(new Map<string, Promise<CompetitionRows | null>>())
  const [view, setView] = useState<RankingView>("players")
  const [section, setSection] = useState<RankingSection>("rankings")
  const [mode, setMode] = useState<ValueMode>("average")
  const [formWindow, setFormWindow] = useState<FormWindow>(3)
  const [minPriorGames, setMinPriorGames] = useState(5)
  const [statKey, setStatKey] = useState(initialSort?.startsWith("stat:") && STAT_OPTIONS.some((option) => option.key === initialSort.slice(5)) ? initialSort.slice(5) : "All Run Metres")
  const [perStatKey, setPerStatKey] = useState("")
  const [minGames, setMinGames] = useState(4)
  const [minMinutes, setMinMinutes] = useState(40)
  const [positionFilter, setPositionFilter] = useState("All Positions")
  const [cupLeague, setCupLeague] = useState("All Cup")
  const [internationalCompetition, setInternationalCompetition] = useState("All Internationals")
  const [valueSortDirection, setValueSortDirection] = useState<SortDirection>(initialSortDirection)
  const urlSortKey = `${initialSort}:${initialSortDirection}`
  const [appliedUrlSort, setAppliedUrlSort] = useState(urlSortKey)
  if (syncUrl && appliedUrlSort !== urlSortKey) {
    setAppliedUrlSort(urlSortKey)
    setStatKey(initialSort?.startsWith("stat:") && STAT_OPTIONS.some((option) => option.key === initialSort.slice(5)) ? initialSort.slice(5) : "All Run Metres")
    setValueSortDirection(initialSortDirection)
  }

  const [filtersOpen, setFiltersOpen] = useState(false)
  const [rankingFinderOpen, setRankingFinderOpen] = useState(false)
  const [rankingFinderQuery, setRankingFinderQuery] = useState("")
  const rankingFinderRef = useRef<HTMLDivElement>(null)
  const rankingFinderInputRef = useRef<HTMLInputElement>(null)
  const activeStatOptions = view === "teams" ? TEAM_STAT_OPTIONS : STAT_OPTIONS
  const effectiveStatKey = activeStatOptions.some((option) => option.key === statKey) ? statKey : "All Run Metres"
  const effectivePerStatKey = perStatKey && activeStatOptions.some((option) => option.key === perStatKey) ? perStatKey : ""
  const activeFormWindow = section === "form" ? formWindow : null
  const effectiveMode = section === "form" ? "average" : mode
  const rankingFinderSuggestions = useMemo(() => buildRankingSuggestions(rankingFinderQuery), [rankingFinderQuery])

  const yearsForCompetition = useCallback((nextCompetition: RankingCompetition) => {
    if (nextCompetition === "cup") return cupAvailableYears
    if (nextCompetition === "international") return internationalAvailableYears
    if (nextCompetition === "origin") return originAvailableYears
    return availableYears
  }, [availableYears, cupAvailableYears, internationalAvailableYears, originAvailableYears])

  const loadCompetitionRows = useCallback((nextCompetition: RankingCompetition, nextYear: string, targetView: RankingView) => {
    const key = `${nextCompetition}:${nextYear}`
    const cachedRows = competitionRowsRef.current.get(key)
    if (targetView !== "teams" || cachedRows?.teamRows) return Promise.resolve(cachedRows ?? {})

    const existingRequest = competitionRequestsRef.current.get(key)
    if (existingRequest) return existingRequest

    const query = new URLSearchParams({ years: nextYear, competition: nextCompetition })
    const request: Promise<CompetitionRows | null> = fetch(`/api/team-stats?${query.toString()}`)
      .then(async (response) => {
        if (!response.ok) return null
        const rows = { ...(cachedRows ?? {}), teamRows: await response.json() as TeamStat[] }
        competitionRowsRef.current.set(key, rows)
        return rows
      })
      .finally(() => competitionRequestsRef.current.delete(key))

    competitionRequestsRef.current.set(key, request)
    return request
  }, [])

  const changeCompetition = async (nextCompetition: RankingCompetition) => {
    if (competitionLoading) return
    if (nextCompetition === competition) return
    if (nextCompetition !== "nrl" && !canAccessCup) return
    if (syncUrl) { navigateStats({ competition: nextCompetition, season: null }); return }
    const yearOptions = yearsForCompetition(nextCompetition)
    const preferredYear = nextCompetition === "international" ? "2025" : selectedYear
    const nextYear = yearOptions.includes(preferredYear) ? preferredYear : yearOptions[0] ?? preferredYear
    setCompetition(nextCompetition)
    setActiveYear(nextYear)
    const shortCompetition = nextCompetition === "international" || nextCompetition === "origin"
    setMinGames(shortCompetition ? 1 : 4)
    setMinPriorGames(shortCompetition ? 1 : 5)
    setFormWindow(shortCompetition ? 1 : 3)
    const cachedRows = competitionRowsRef.current.get(`${nextCompetition}:${nextYear}`)
    if (view === "players" || cachedRows?.teamRows) {
      setActiveTeamRows(cachedRows?.teamRows ?? [])
      return
    }

    setActiveTeamRows([])
    setCompetitionLoading(true)
    try {
      const rows = await loadCompetitionRows(nextCompetition, nextYear, view)
      if (!rows) return
      setActiveTeamRows(rows.teamRows ?? [])
    } finally {
      setCompetitionLoading(false)
    }
  }

  useEffect(() => {
    // Requests are de-duplicated in loadCompetitionRows, so this does not wait on competitionLoading
    // (depending on it made the effect cancel its own request).
    if (!activeYear || view === "players") return
    const cachedRows = competitionRowsRef.current.get(`${competition}:${activeYear}`)
    if (activeTeamRows.length > 0 || cachedRows?.teamRows) return

    let cancelled = false
    setCompetitionLoading(true)
    loadCompetitionRows(competition, activeYear, view)
      .then((rows) => {
        if (cancelled || !rows) return
        setActiveTeamRows(rows.teamRows ?? [])
      })
      .finally(() => {
        if (!cancelled) setCompetitionLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [activeTeamRows.length, activeYear, competition, loadCompetitionRows, view])

  useEffect(() => {
    if (!rankingFinderOpen) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (!rankingFinderRef.current?.contains(event.target as Node)) setRankingFinderOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setRankingFinderOpen(false)
    }
    document.addEventListener("pointerdown", closeOnOutsideClick)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [rankingFinderOpen])

  const filteredTeamRows = useMemo(
    () => competition === "international"
      ? activeTeamRows.filter((row) => matchesInternationalCompetition(row, internationalCompetition))
      : activeTeamRows,
    [activeTeamRows, competition, internationalCompetition]
  )
  // The server ranks players from its cached game rows (/api/stats/rankings), like NBA's
  // stats routes; the browser receives only the ranked list.
  const rankingQuery = useMemo(() => view === "players" && activeYear ? playerRankingQuery({
    competition, years: activeYear.split(","), cupLeague, international: internationalCompetition, mode: effectiveMode,
    stat: effectiveStatKey, perStat: effectivePerStatKey, minGames, minMinutes, position: positionFilter,
    direction: valueSortDirection, formWindow: activeFormWindow, minPriorGames,
  }) : null, [activeFormWindow, activeYear, competition, cupLeague, effectiveMode, effectivePerStatKey, effectiveStatKey, internationalCompetition, minGames, minMinutes, minPriorGames, positionFilter, valueSortDirection, view])
  const [rankingResults, setRankingResults] = useState<Record<string, RankingEntry[]>>({})
  const [rankingAttempt, setRankingAttempt] = useState(0)
  const [rankingFailed, setRankingFailed] = useState<string | null>(null)
  useEffect(() => {
    if (!rankingQuery || rankingResults[rankingQuery]) return
    const controller = new AbortController()
    fetch(`/api/stats/rankings?${rankingQuery}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Rankings request failed (${response.status})`)
        const entries = await response.json() as RankingEntry[]
        setRankingResults((current) => ({ ...current, [rankingQuery]: entries }))
        setRankingFailed(null)
      })
      .catch(() => { if (!controller.signal.aborted) setRankingFailed(rankingQuery) })
    return () => controller.abort()
  }, [rankingAttempt, rankingQuery, rankingResults])
  const fetchedRankings = rankingQuery ? rankingResults[rankingQuery] : undefined
  // Keep the previous list on screen while the next one loads.
  const [shownRankings, setShownRankings] = useState<RankingEntry[]>([])
  if (fetchedRankings && fetchedRankings !== shownRankings) setShownRankings(fetchedRankings)
  const playerRankings = fetchedRankings ?? shownRankings
  const rankingsLoading = competitionLoading || (rankingQuery !== null && !fetchedRankings && rankingFailed !== rankingQuery)
  const teamRankings = useMemo(
    () => buildTeamRankings(filteredTeamRows, teamLogos, effectiveMode, effectiveStatKey, effectivePerStatKey, minGames, valueSortDirection, activeFormWindow, minPriorGames),
    [filteredTeamRows, teamLogos, effectiveMode, effectiveStatKey, effectivePerStatKey, minGames, valueSortDirection, activeFormWindow, minPriorGames]
  )
  const statHeading = effectivePerStatKey
    ? `${statInitials(effectiveStatKey, activeStatOptions)} / ${statInitials(effectivePerStatKey, activeStatOptions)}`
    : statInitials(effectiveStatKey, activeStatOptions)
  const valueHeading = section === "form" ? "Change" : statHeading
  const totalHeading = section === "form" || effectivePerStatKey ? (section === "form" ? "Prior" : statInitials(effectiveStatKey, activeStatOptions)) : "Total"
  const toggleValueSortDirection = () => {
    if (syncUrl) { navigateStats({ sort: `stat:${effectiveStatKey}`, dir: valueSortDirection === "desc" ? "asc" : "desc" }); return }
    setValueSortDirection((current) => current === "desc" ? "asc" : "desc")
  }
  const hasEntries =
    view === "teams"
      ? teamRankings.length > 0
      : playerRankings.length > 0
  const ratioRanking = Boolean(effectivePerStatKey)
  const rankingTitle = `${statLabel(effectiveStatKey, activeStatOptions)}${effectivePerStatKey ? ` per ${perStatUnitLabel(effectivePerStatKey, activeStatOptions)}` : ""} — ${view === "teams" ? "Teams" : positionFilter === "All Positions" ? "All players" : positionFilter}${section === "form" ? ` · L${formWindow} form` : ""}`
  const loadingLabel = `Loading ${competition === "nrl" ? "NRL" : competition === "cup" ? "Cup" : competition === "origin" ? "Origin" : "International"} rankings`
  const changeView = (value: string) => {
    const [nextView, nextSection] = value.split("_") as [RankingView, RankingSection]
    setView(nextView)
    setSection(nextSection)
    if (nextView === "teams") setPositionFilter("All Positions")
    const nextStat = nextView === "teams" && !TEAM_STAT_OPTIONS.some((option) => option.key === effectiveStatKey) ? TEAM_STAT_OPTIONS[0]?.key ?? "Points" : effectiveStatKey
    setStatKey(nextStat)
    setValueSortDirection("desc")
    if (syncUrl) navigateStats({ sort: `stat:${nextStat}`, dir: "desc" })
  }
  const selectRankingSuggestion = (option: RankingDiscoveryOption) => {
    setView(option.view)
    setSection(option.section)
    setStatKey(option.statKey)
    if (syncUrl) navigateStats({ sort: `stat:${option.statKey}`, dir: "desc" })
    setPerStatKey(option.perStatKey)
    setPositionFilter(option.view === "players" ? option.position : "All Positions")
    setFormWindow(option.formWindow)
    setMode(option.mode)
    setValueSortDirection("desc")
    setRankingFinderOpen(false)
    setRankingFinderQuery("")
  }

  return (
    <div className="space-y-4">

      <div className="flex min-w-0 items-end sm:col-span-2">
          <CompetitionToggle
            value={competition}
            onChange={(value) => void changeCompetition(value)}
            canAccessCup={canAccessCup}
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
<StatsFilterBar primary={<><div className="min-w-0 ">
          <Select
            label="View"

            value={`${view}_${section}`}
            options={[
              { label: "Players", options: [{ value: "players_rankings", label: "Player stats" }, { value: "players_form", label: "Player form" }] },
              { label: "Teams", options: [{ value: "teams_rankings", label: "Team stats" }, { value: "teams_form", label: "Team form" }] },
            ]}
            onChange={changeView}
          />
        </div>
<div className="w-40 shrink-0">
            <Select label="Stat" compact value={effectiveStatKey} options={activeStatOptions.map((option) => ({ value: option.key, label: option.label }))} onChange={(value) => { setStatKey(value); if (syncUrl) navigateStats({ sort: `stat:${value}`, dir: valueSortDirection }); }} />
          </div>
{syncUrl ? <div className="w-40"><SeasonSelect value={activeYear.split(",")} options={yearsForCompetition(competition)} onChange={(years) => navigateStats({ season: years.join(",") })} /></div> : null}</>} open={filtersOpen} onOpenChange={setFiltersOpen} summary={[view === "players" && positionFilter !== "All Positions" && positionFilter, effectivePerStatKey && `per ${perStatUnitLabel(effectivePerStatKey, activeStatOptions)}`, minGames !== 4 && `${minGames}+ games`, view === "players" && minMinutes !== 40 && `${minMinutes}+ min`]} onReset={() => { setPositionFilter("All Positions"); setMinGames(competition === "origin" || competition === "international" ? 1 : 4); setMinMinutes(40); setMinPriorGames(competition === "origin" || competition === "international" ? 1 : 5); setPerStatKey(""); setMode("average"); setCupLeague("All Cup"); }}>
<div className="w-40 shrink-0">
            <Select label="Per stat" compact value={effectivePerStatKey} options={[{ value: "", label: "Add per stat" }, ...activeStatOptions.map((option) => ({ value: option.key, label: option.label }))]} onChange={setPerStatKey} />
          </div>
{view === "players" ? <div className="w-32 shrink-0"><Select label="Position" compact value={positionFilter} options={POSITION_FILTERS} onChange={setPositionFilter} /></div> : null}
{competition === "cup" && view === "players" ? (
            <div className="w-24 shrink-0"><Select label="Cup" compact value={cupLeague} options={["All Cup", "NSW Cup", "QLD Cup"]} onChange={setCupLeague} /></div>
          ) : null}
{competition === "international" ? (
            <div className="w-32 shrink-0"><Select label="Competition" compact value={internationalCompetition} options={INTERNATIONAL_COMPETITIONS.map((option) => ({ value: option.value, label: option.label }))} onChange={setInternationalCompetition} /></div>
          ) : null}
<div className="flex shrink-0 flex-col gap-0.5">
            <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">{section === "form" ? "Form sample" : "Values"}</span>
            <PillRadio
              variant="outline"
              options={section === "form" ? competition === "international" || competition === "origin" ? ["L1", "L3"] : ["L3", "L5"] : ["Average", "Total"]}
              value={section === "form" ? `L${formWindow}` : mode === "average" ? "Average" : "Total"}
              onChange={(value) => section === "form" ? setFormWindow(value === "L1" ? 1 : value === "L5" ? 5 : 3) : setMode(value === "Total" ? "total" : "average")}
            />
          </div>
<label className="flex w-24 shrink-0 flex-col gap-0.5">
              <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min games</span>
              <input type="number" min={1} max={30} value={minGames} onChange={(event) => setMinGames(Math.max(1, Number(event.target.value) || 1))} className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent" />
            </label>
{section === "form" ? (
              <label className="flex w-24 shrink-0 flex-col gap-0.5">
                <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min prior games</span>
                <input type="number" min={1} max={20} value={minPriorGames} onChange={(event) => setMinPriorGames(Math.min(20, Math.max(1, Number(event.target.value) || 1)))} className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent" />
              </label>
            ) : null}
{view === "players" ? (
              <label className="flex w-24 shrink-0 flex-col gap-0.5">
                <span className="text-[8px] font-semibold uppercase tracking-wide text-nrl-muted">Min minutes</span>
                <input type="number" min={0} max={80} value={minMinutes} onChange={(event) => setMinMinutes(Math.max(0, Number(event.target.value) || 0))} className="h-8 rounded-md border border-nrl-border bg-nrl-panel px-2.5 text-[10px] text-nrl-text outline-none focus:border-nrl-accent" />
              </label>
            ) : null}
<div ref={rankingFinderRef} className="stats-filter-wide relative min-w-0 sm:col-start-2 sm:row-start-2">
          <label htmlFor="ranking-finder-input" className="sr-only">Find a ranking</label>
          <input
            ref={rankingFinderInputRef}
            id="ranking-finder-input"
            type="text"
            value={rankingFinderQuery}
            onFocus={() => setRankingFinderOpen(true)}
            onChange={(event) => {
              setRankingFinderQuery(event.target.value)
              setRankingFinderOpen(true)
            }}
            placeholder="Describe the ranking you want…"
            autoComplete="off"
            className="h-8 w-full rounded-xl border border-nrl-border bg-nrl-panel-2 px-3 text-[10px] text-nrl-text outline-none placeholder:text-nrl-muted/70 focus:border-nrl-accent"
          />
          {rankingFinderOpen && rankingFinderQuery.trim() ? (
            <div className="absolute inset-x-0 top-[calc(100%+0.35rem)] z-50 rounded-2xl border border-nrl-border bg-nrl-panel p-3 shadow-[0_18px_48px_rgba(2,6,23,0.48)]">
              <div className="space-y-1">
                {rankingFinderSuggestions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => selectRankingSuggestion(option)}
                    className="block w-full rounded-xl border border-transparent px-2.5 py-2 text-left transition-colors hover:border-nrl-border hover:bg-nrl-panel-2 focus-visible:border-nrl-accent focus-visible:bg-nrl-panel-2 focus-visible:outline-none"
                  >
                    <span className="block text-[8px] font-bold uppercase tracking-[0.1em] text-nrl-muted">{option.category}</span>
                    <span className="mt-0.5 block text-[11px] font-semibold leading-snug text-nrl-text">{option.sentence}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
</StatsFilterBar>

      <section className="relative overflow-hidden rounded-2xl border border-nrl-border bg-nrl-panel shadow-[0_18px_42px_rgba(0,0,0,0.18)]" aria-busy={rankingsLoading}>


        <div className="flex items-center justify-between gap-3 border-b border-nrl-border px-4 py-3 sm:px-5">
          <h1 className="min-w-0 truncate text-sm font-black text-nrl-text sm:text-base">{rankingTitle}</h1>

        </div>

        {rankingFailed && rankingFailed === rankingQuery ? <div role="alert" className="p-4 text-sm">Rankings could not load. <button type="button" className="text-nrl-accent underline" onClick={() => { setRankingFailed(null); setRankingAttempt((value) => value + 1) }}>Retry</button></div> : null}
        {rankingsLoading ? (
          <div className="border-b border-nrl-border bg-nrl-panel-2 px-4 py-2 sm:px-5">
            <div className="flex items-center justify-between gap-3">
              <div className="text-[10px] font-black uppercase tracking-[0.14em] text-nrl-accent">{loadingLabel}</div>
              <div className="text-[10px] font-semibold text-nrl-muted">{activeYear || "Latest"}</div>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-nrl-border/70">
              <div className="h-full w-1/3 animate-[ranking-load_1.1s_ease-in-out_infinite] rounded-full bg-nrl-accent" />
            </div>
          </div>
        ) : null}



        <div className={rankingsLoading ? "pointer-events-none opacity-45 transition-opacity" : "transition-opacity"}>
        {!hasEntries && !rankingsLoading ? (
          <div className="p-8 text-center text-xs font-bold text-nrl-muted">No {view} match the current {section} filters.</div>
        ) : view === "teams" ? (

          <div className="overflow-x-auto px-3 sm:px-0">
            <table className="w-full min-w-[370px] border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-[#111733]">
                <tr className="border-b border-nrl-border text-[7px] font-black uppercase tracking-[0.1em] text-nrl-muted sm:text-[9px] sm:tracking-[0.14em]">
                  <th className="w-8 px-2 py-1.5 sm:w-12 sm:px-4 sm:py-2">#</th>
                  <th className="px-1.5 py-1.5 sm:px-2 sm:py-2">Team</th>
                  <th className="w-12 px-1.5 py-1.5 text-right sm:w-16 sm:px-2 sm:py-2">Games</th>
                  <th className="w-14 px-1.5 py-1.5 text-right sm:w-20 sm:px-2 sm:py-2">{totalHeading}</th>
                  {section === "form" || effectivePerStatKey ? (
                    <th className="w-12 px-1.5 py-1.5 text-right sm:w-20 sm:px-2 sm:py-2">{section === "form" ? `L${formWindow}` : statInitials(effectivePerStatKey, activeStatOptions)}</th>
                  ) : null}
                  <th className="w-16 px-2 py-1.5 text-right sm:w-28 sm:px-4 sm:py-2" aria-sort={valueSortDirection === "desc" ? "descending" : "ascending"}>
                    <button
                      type="button"
                      onClick={toggleValueSortDirection}
                      className="ml-auto flex flex-col items-end gap-0.5 text-right font-black uppercase tracking-[0.14em] text-nrl-muted transition-colors hover:text-white"
                    >
                      <span>{valueHeading}</span>
                      <span className="text-[6px] sm:text-[8px]">{valueSortDirection}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {teamRankings.map((entry, index) => (
                  <tr key={entry.name} className="border-b border-nrl-border/70 odd:bg-transparent even:bg-white/[0.018] last:border-b-0">
                    <td className="px-2 py-1.5 text-[10px] font-black text-nrl-muted sm:px-4 sm:py-2 sm:text-xs">{index + 1}</td>
                    <td className="px-1.5 py-1.5 sm:px-2 sm:py-2">
                      <div className="flex min-w-0 items-center gap-2 sm:gap-3">
                        <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded border border-nrl-border bg-nrl-panel-2 p-1 sm:h-11 sm:w-11">
                          <ImageWithFallback
                            sources={entry.imageSources}
                            alt={entry.name}
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <div className="truncate text-[10px] font-black text-nrl-text sm:text-xs">{entry.name}</div>
                      </div>
                    </td>
                    <td className="px-1.5 py-1.5 text-right text-[10px] font-bold text-nrl-muted sm:px-2 sm:py-2 sm:text-xs">{entry.games}</td>
                    <td className="px-1.5 py-1.5 text-right text-[10px] font-bold text-nrl-muted sm:px-2 sm:py-2 sm:text-xs">
                      {section === "form" ? formatRankingValue(entry.priorValue ?? 0, ratioRanking) : formatCountValue(entry.statValue)}
                    </td>
                    {section === "form" || effectivePerStatKey ? (
                      <td className="px-1.5 py-1.5 text-right text-[10px] font-bold text-nrl-muted sm:px-2 sm:py-2 sm:text-xs">
                        {section === "form" ? formatRankingValue(entry.recentValue ?? 0, ratioRanking) : formatCountValue(entry.perStatValue ?? 0)}
                      </td>
                    ) : null}
                    <td className={`px-2 py-1.5 text-right text-[12px] font-black sm:px-4 sm:py-2 sm:text-sm ${section === "form" ? formChangeClass(entry.value, effectiveStatKey) : "text-nrl-text"}`}>
                      {section === "form" ? formatFormChange(entry.value, ratioRanking) : formatRankingValue(entry.value, ratioRanking)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      ) : (
          <div className="overflow-x-hidden px-3 sm:px-0">
            <table className="w-full min-w-0 table-fixed border-collapse text-left sm:min-w-[370px] sm:table-auto">
              <thead className="sticky top-0 z-10 bg-[#111733]">
                <tr className="border-b border-nrl-border text-[7px] font-black uppercase tracking-[0.1em] text-nrl-muted sm:text-[9px] sm:tracking-[0.14em]">
                  <th className="w-9 py-1.5 pl-3 pr-1 sm:w-12 sm:px-4 sm:py-2">#</th>
                  <th className="py-1.5 px-1 sm:px-2 sm:py-2">Player</th>
                  <th className="w-11 px-1 py-1.5 text-right sm:w-16 sm:px-2 sm:py-2">Games</th>
                  <th className="w-12 px-1 py-1.5 text-right sm:w-20 sm:px-2 sm:py-2">{totalHeading}</th>
                  {section === "form" || effectivePerStatKey ? (
                    <th className="w-11 px-1 py-1.5 text-right sm:w-20 sm:px-2 sm:py-2">{section === "form" ? `L${formWindow}` : statInitials(effectivePerStatKey, activeStatOptions)}</th>
                  ) : null}
                  <th className="w-16 px-1 py-1.5 text-right sm:w-28 sm:px-4 sm:py-2" aria-sort={valueSortDirection === "desc" ? "descending" : "ascending"}>
                    <button
                      type="button"
                      onClick={toggleValueSortDirection}
                      className="ml-auto flex flex-col items-end gap-0.5 text-right font-black uppercase tracking-[0.14em] text-nrl-muted transition-colors hover:text-white"
                    >
                      <span>{valueHeading}</span>
                      <span className="text-[6px] sm:text-[8px]">{valueSortDirection}</span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {playerRankings.map((entry, index) => (
                  <tr key={entry.name} className="border-b border-nrl-border/70 odd:bg-transparent even:bg-white/[0.018] last:border-b-0">
                    <td className="py-1.5 pl-3 pr-1 text-[11px] font-black text-nrl-muted sm:px-4 sm:py-2 sm:text-xs">{index + 1}</td>
                    <td className="overflow-hidden px-1 py-1.5 sm:px-2 sm:py-2">
                      <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
                        <div className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-nrl-border bg-nrl-panel-2 sm:h-11 sm:w-11">
                          <PlayerImageWithFallback
                            sources={entry.imageSources}
                            alt={`${entry.name} player image`}
                            className="h-full w-full object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/stats/player/${playerSlug(entry.name)}${competition !== "nrl" ? `?competition=${competition}` : ""}`}
                            className="block truncate text-[12px] font-black text-nrl-text transition-colors hover:text-nrl-accent sm:text-xs"
                            title={entry.name}
                          >
                            <span className="sm:hidden">{initialisedPlayerName(entry.name)}</span>
                            <span className="hidden sm:inline">{entry.name}</span>
                          </Link>
                          <div className="mt-0.5 truncate text-[10px] font-semibold text-nrl-muted sm:text-[10px]">
                            {entry.team || "-"}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-1 py-1.5 text-right text-[11px] font-bold text-nrl-muted sm:px-2 sm:py-2 sm:text-xs">{entry.games}</td>
                    <td className="px-1 py-1.5 text-right text-[11px] font-bold text-nrl-muted sm:px-2 sm:py-2 sm:text-xs">
                      {section === "form" ? formatRankingValue(entry.priorValue ?? 0, ratioRanking) : formatCountValue(entry.statValue)}
                    </td>
                    {section === "form" || effectivePerStatKey ? (
                      <td className="px-1 py-1.5 text-right text-[11px] font-bold text-nrl-muted sm:px-2 sm:py-2 sm:text-xs">
                        {section === "form" ? formatRankingValue(entry.recentValue ?? 0, ratioRanking) : formatCountValue(entry.perStatValue ?? 0)}
                      </td>
                    ) : null}
                    <td className={`px-1 py-1.5 text-right text-[13px] font-black sm:px-4 sm:py-2 sm:text-sm ${section === "form" ? formChangeClass(entry.value, effectiveStatKey) : "text-nrl-text"}`}>
                      {section === "form" ? formatFormChange(entry.value, ratioRanking) : formatRankingValue(entry.value, ratioRanking)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
      )}
        </div>
      </section>
      <style jsx>{`
        @keyframes ranking-load {
          0% { transform: translateX(-120%); }
          50% { transform: translateX(110%); }
          100% { transform: translateX(320%); }
        }
      `}</style>
    </div>
  )
}
