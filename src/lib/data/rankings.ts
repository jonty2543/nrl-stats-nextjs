// Player and team rankings, shared by the Rankings page (browser) and
// /api/stats/rankings (server), which runs them on cached game rows.
import type { PlayerStat, TeamStat } from "@/lib/data/types"
import type { PlayerImageRecord } from "@/lib/supabase/queries"

export type ValueMode = "average" | "total"

export type FormWindow = 1 | 3 | 5

export type SortDirection = "asc" | "desc"

export interface StatOption {
  key: string
  label: string
}

export interface RankingEntry {
  name: string
  team: string
  games: number
  value: number
  statValue: number
  perStatValue: number | null
  seasonValue: number
  priorValue: number | null
  recentValue: number | null
  imageSources: string[]
}

export interface RankingGame {
  round: number
  value: number
  perValue: number | null
}

export const INTERNATIONAL_COMPETITIONS = [
  { value: "All Internationals", label: "All", id: null },
  { value: "Pacific Championships", label: "Pacific Champs", id: 195 },
  { value: "RLWC", label: "RLWC", id: 131 },
  { value: "International", label: "International", id: 133 },
] as const

export function matchesInternationalCompetition(row: PlayerStat | TeamStat, selection: string): boolean {
  const option = INTERNATIONAL_COMPETITIONS.find((item) => item.value === selection)
  return option?.id == null || Number(row.competition_id) === option.id
}

export const RANKING_EXCLUDED_STAT_KEYS = new Set([
  "Average Play The Ball Speed",
  "Passes To Run Ratio",
  "Tackle Efficiency",
])

export const RAW_STAT_OPTIONS: StatOption[] = [
  { key: "Mins Played", label: "Minutes" },
  { key: "Points", label: "Points" },
  { key: "Tries", label: "Tries" },
  { key: "Conversions", label: "Conversions" },
  { key: "Conversion Attempts", label: "Conversion Attempts" },
  { key: "Penalty Goals", label: "Penalty Goals" },
  { key: "1 Point Field Goals", label: "1 Point Field Goals" },
  { key: "2 Point Field Goals", label: "2 Point Field Goals" },
  { key: "Fantasy", label: "Fantasy" },
  { key: "All Run Metres", label: "Run Metres" },
  { key: "All Runs", label: "Runs" },
  { key: "Post Contact Metres", label: "Post Contact Metres" },
  { key: "Kick Return Metres", label: "Kick Return Metres" },
  { key: "Line Breaks", label: "Line Breaks" },
  { key: "Line Break Assists", label: "Line Break Assists" },
  { key: "Try Assists", label: "Try Assists" },
  { key: "Tackle Breaks", label: "Tackle Breaks" },
  { key: "Hit Ups", label: "Hit Ups" },
  { key: "Play The Ball", label: "Play The Ball" },
  { key: "Average Play The Ball Speed", label: "Average PTB Speed" },
  { key: "Dummy Half Runs", label: "Dummy Half Runs" },
  { key: "Dummy Half Run Metres", label: "Dummy Half Run Metres" },
  { key: "One on One Steal", label: "One on One Steals" },
  { key: "Offloads", label: "Offloads" },
  { key: "Dummy Passes", label: "Dummy Passes" },
  { key: "Passes", label: "Passes" },
  { key: "Receipts", label: "Receipts" },
  { key: "Passes To Run Ratio", label: "Passes To Run Ratio" },
  { key: "Tackle Efficiency", label: "Tackle Efficiency" },
  { key: "Tackles Made", label: "Tackles Made" },
  { key: "Missed Tackles", label: "Missed Tackles" },
  { key: "Ineffective Tackles", label: "Ineffective Tackles" },
  { key: "Intercepts", label: "Intercepts" },
  { key: "Kicks Defused", label: "Kicks Defused" },
  { key: "Kicks", label: "Kicks" },
  { key: "Kicking Metres", label: "Kicking Metres" },
  { key: "Forced Drop Outs", label: "Forced Drop Outs" },
  { key: "Bomb Kicks", label: "Bomb Kicks" },
  { key: "Grubbers", label: "Grubbers" },
  { key: "40/20", label: "40/20s" },
  { key: "20/40", label: "20/40s" },
  { key: "Cross Field Kicks", label: "Cross Field Kicks" },
  { key: "Kicked Dead", label: "Kicked Dead" },
  { key: "Errors", label: "Errors" },
  { key: "Handling Errors", label: "Handling Errors" },
  { key: "One on One Lost", label: "One on One Lost" },
  { key: "Penalties", label: "Penalties" },
  { key: "Ruck Infringements", label: "Ruck Infringements" },
  { key: "Inside 10 Metres", label: "Inside 10 Metres" },
  { key: "On Report", label: "On Report" },
  { key: "Sin Bins", label: "Sin Bins" },
  { key: "Send Offs", label: "Send Offs" },
]

export const STAT_OPTIONS = RAW_STAT_OPTIONS.filter((option) => !RANKING_EXCLUDED_STAT_KEYS.has(option.key))

export const TEAM_STAT_OPTIONS = STAT_OPTIONS.filter(
  (option) => !["Mins Played", "Fantasy"].includes(option.key)
)

export function normalisePersonName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim()
}

export function normaliseTeamKey(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/-/g, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

export function parsePersonName(value: string): { first: string; last: string } {
  const parts = normalisePersonName(value).split(" ").filter(Boolean)
  if (parts.length === 0) return { first: "", last: "" }
  return { first: parts[0], last: parts[parts.length - 1] }
}

export function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "string") {
    const parsed = Number(value.trim().replace(/,/g, ""))
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function normaliseRemoteImageCandidates(value: string | null | undefined): string[] {
  if (!value || typeof value !== "string") return []
  const trimmed = value.trim()
  if (!trimmed) return []

  const out: string[] = []
  const seen = new Set<string>()
  const push = (candidate: string | null | undefined) => {
    if (!candidate) return
    const normalised = candidate.trim()
    if (!normalised || seen.has(normalised)) return
    seen.add(normalised)
    out.push(normalised)
  }

  if (trimmed.startsWith("http://")) {
    push(`https://${trimmed.slice("http://".length)}`)
  }
  if (trimmed.includes("/remote.axd?http://")) {
    push(trimmed.replace("/remote.axd?http://", "/remote.axd?https://"))
  }
  const marker = "/remote.axd?"
  const markerIndex = trimmed.indexOf(marker)
  if (markerIndex >= 0) {
    const nested = trimmed.slice(markerIndex + marker.length)
    push(nested.startsWith("http://") ? `https://${nested.slice("http://".length)}` : nested)
  }
  push(trimmed)
  return out
}

export function buildPlayerImageSources(playerName: string, teamHint: string, rows: PlayerImageRecord[]): string[] {
  const targetNorm = normalisePersonName(playerName)
  const targetParsed = parsePersonName(playerName)
  const teamNorm = normalisePersonName(teamHint)

  const candidates = rows.filter((row) => {
    const rowName = row.player ?? ""
    if (!rowName) return false
    const rowNorm = normalisePersonName(rowName)
    if (rowNorm === targetNorm) return true
    const parsed = parsePersonName(rowName)
    return (
      parsed.last &&
      parsed.last === targetParsed.last &&
      parsed.first[0] &&
      parsed.first[0] === targetParsed.first[0]
    )
  })

  const sorted = [...candidates].sort((a, b) => {
    const aTeamMatch = a.team ? normalisePersonName(a.team) === teamNorm : false
    const bTeamMatch = b.team ? normalisePersonName(b.team) === teamNorm : false
    if (aTeamMatch !== bTeamMatch) return aTeamMatch ? -1 : 1

    const aHasBody = Boolean(a.cached_body_image || a.body_image)
    const bHasBody = Boolean(b.cached_body_image || b.body_image)
    if (aHasBody !== bHasBody) return aHasBody ? -1 : 1

    return (b.last_seen_match_date ?? "").localeCompare(a.last_seen_match_date ?? "")
  })

  return sorted.flatMap((row) =>
    [row.cached_head_image, row.head_image, row.cached_body_image, row.body_image].flatMap((source) =>
      normaliseRemoteImageCandidates(source)
    )
  )
}

export function buildTeamLogoSources(teamName: string, teamLogos: Record<string, string>): string[] {
  const key = normaliseTeamKey(teamName)
  if (!key) return []
  const aliases: Record<string, string[]> = {
    broncos: ["brisbane broncos"],
    bulldogs: ["canterbury bulldogs", "canterbury bankstown bulldogs"],
    raiders: ["canberra raiders"],
    sharks: ["cronulla sharks", "cronulla sutherland sharks"],
    titans: ["gold coast titans"],
    "sea eagles": ["manly sea eagles", "manly warringah sea eagles"],
    storm: ["melbourne storm"],
    knights: ["newcastle knights"],
    cowboys: ["north queensland cowboys"],
    eels: ["parramatta eels"],
    panthers: ["penrith panthers"],
    rabbitohs: ["south sydney rabbitohs"],
    dragons: ["st george illawarra dragons", "st george dragons"],
    roosters: ["sydney roosters", "eastern suburbs roosters"],
    warriors: ["new zealand warriors"],
    tigers: ["wests tigers"],
    dolphins: ["the dolphins", "dolphins"],
  }

  return [
    teamLogos[teamName],
    teamLogos[key],
    ...((aliases[key] ?? []).map((alias) => teamLogos[alias])),
    Object.entries(teamLogos).find(([logoKey]) => normaliseTeamKey(logoKey).includes(key))?.[1],
  ].filter((source): source is string => Boolean(source))
}

export function getStatValue(row: PlayerStat | TeamStat, key: string): number | null {
  return toFiniteNumber(row[key])
}

export function compareRankingEntries(direction: SortDirection) {
  return (a: RankingEntry, b: RankingEntry) => {
    const valueCompare = direction === "desc" ? b.value - a.value : a.value - b.value
    return valueCompare || a.name.localeCompare(b.name)
  }
}

export function positionGroup(value: string): string {
  const key = value.trim().toUpperCase()
  if (["FB", "FULLBACK"].includes(key)) return "Fullback"
  if (["WG", "W", "WING", "WINGER"].includes(key)) return "Winger"
  if (["WFB"].includes(key)) return "Winger"
  if (["CE", "C", "CTR", "CENTRE", "CENTER"].includes(key)) return "Centre"
  if (["FE", "FIVE-EIGHTH", "FIVE EIGHTH", "HB", "HLF", "HALFBACK", "HALF"].includes(key)) return "Half"
  if (["SR", "2RF", "EDG", "2ND ROW", "2ND-ROW", "SECOND ROW", "SECOND-ROW", "EDGE"].includes(key)) return "Edge"
  if (["PR", "PROP", "LK", "LOCK", "MID", "MIDDLE"].includes(key)) return "Middle"
  if (["HK", "HOK", "HOOKER"].includes(key)) return "Hooker"
  return ""
}

export function buildPlayerRankings(
  rows: PlayerStat[],
  images: PlayerImageRecord[],
  mode: ValueMode,
  statKey: string,
  perStatKey: string,
  minGames: number,
  minMinutes: number,
  positionFilter: string,
  sortDirection: SortDirection,
  formWindow: FormWindow | null,
  minPriorGames: number
): RankingEntry[] {
  const byPlayer = new Map<string, { team: string; games: RankingGame[]; total: number; perTotal: number; latestRound: number; imageSources: string[] }>()

  for (const row of rows) {
    const name = typeof row.Name === "string" ? row.Name.trim() : ""
    if (!name) continue
    const rawPosition = typeof row.Position === "string" ? row.Position.trim() : ""
    const position = rawPosition ? positionGroup(rawPosition) : ""
    if (positionFilter !== "All Positions" && position !== positionFilter) continue
    if ((toFiniteNumber(row["Mins Played"]) ?? 0) < minMinutes) continue

    const value = getStatValue(row, statKey)
    if (value == null) continue
    const perValue = perStatKey ? getStatValue(row, perStatKey) : null
    const current = byPlayer.get(name) ?? {
      team: typeof row.Team === "string" ? row.Team : "",
      games: [],
      total: 0,
      perTotal: 0,
      latestRound: 0,
      imageSources: [],
    }

    current.games.push({ round: toFiniteNumber(row.Round) ?? 0, value, perValue })
    current.total += value
    current.perTotal += perValue ?? 0
    current.imageSources.push(
      ...[row.cached_head_image, row.head_image, row.cached_body_image, row.body_image].flatMap((source) =>
        normaliseRemoteImageCandidates(typeof source === "string" ? source : null)
      )
    )

    const round = toFiniteNumber(row.Round) ?? 0
    if (round >= current.latestRound) {
      current.latestRound = round
      current.team = typeof row.Team === "string" ? row.Team : current.team
    }

    byPlayer.set(name, current)
  }

  return [...byPlayer.entries()]
    .map(([name, aggregate]) => {
      if (aggregate.games.length < minGames || (formWindow && aggregate.games.length < formWindow + minPriorGames)) return null
      if (perStatKey && aggregate.perTotal <= 0) return null

      const seasonValue = perStatKey
        ? aggregate.total / aggregate.perTotal
        : mode === "average"
          ? aggregate.total / aggregate.games.length
          : aggregate.total
      const orderedGames = formWindow ? [...aggregate.games].sort((a, b) => b.round - a.round) : []
      const recentGames = formWindow ? orderedGames.slice(0, formWindow) : []
      const priorGames = formWindow ? orderedGames.slice(formWindow) : []
      const recentStatTotal = recentGames.reduce((sum, game) => sum + game.value, 0)
      const recentPerTotal = recentGames.reduce((sum, game) => sum + (game.perValue ?? 0), 0)
      const priorStatTotal = priorGames.reduce((sum, game) => sum + game.value, 0)
      const priorPerTotal = priorGames.reduce((sum, game) => sum + (game.perValue ?? 0), 0)
      if (formWindow && perStatKey && (recentPerTotal <= 0 || priorPerTotal <= 0)) return null
      const recentValue = formWindow
        ? perStatKey
          ? recentStatTotal / recentPerTotal
          : recentStatTotal / recentGames.length
        : null
      const priorValue = formWindow
        ? perStatKey
          ? priorStatTotal / priorPerTotal
          : priorStatTotal / priorGames.length
        : null
      const value = recentValue == null || priorValue == null ? seasonValue : recentValue - priorValue

      return {
        name,
        team: aggregate.team,
        games: aggregate.games.length,
        value,
        statValue: aggregate.total,
        perStatValue: perStatKey ? aggregate.perTotal : null,
        seasonValue,
        priorValue,
        recentValue,
        imageSources: [...new Set([...aggregate.imageSources, ...buildPlayerImageSources(name, aggregate.team, images)])],
      }
    })
    .filter((entry): entry is RankingEntry => entry !== null)
    .sort(compareRankingEntries(sortDirection))
}

export function buildTeamRankings(
  rows: TeamStat[],
  teamLogos: Record<string, string>,
  mode: ValueMode,
  statKey: string,
  perStatKey: string,
  minGames: number,
  sortDirection: SortDirection,
  formWindow: FormWindow | null,
  minPriorGames: number
): RankingEntry[] {
  const byTeam = new Map<string, { games: RankingGame[]; total: number; perTotal: number }>()

  for (const row of rows) {
    const team = typeof row.Team === "string" ? row.Team.trim() : ""
    if (!team) continue

    const value = getStatValue(row, statKey)
    if (value == null) continue
    const perValue = perStatKey ? getStatValue(row, perStatKey) : null
    const current = byTeam.get(team) ?? { games: [], total: 0, perTotal: 0 }

    current.games.push({ round: toFiniteNumber(row.Round) ?? 0, value, perValue })
    current.total += value
    current.perTotal += perValue ?? 0
    byTeam.set(team, current)
  }

  return [...byTeam.entries()]
    .map(([name, aggregate]) => {
      if (aggregate.games.length < minGames || (formWindow && aggregate.games.length < formWindow + minPriorGames)) return null
      if (perStatKey && aggregate.perTotal <= 0) return null

      const seasonValue = perStatKey
        ? aggregate.total / aggregate.perTotal
        : mode === "average"
          ? aggregate.total / aggregate.games.length
          : aggregate.total
      const orderedGames = formWindow ? [...aggregate.games].sort((a, b) => b.round - a.round) : []
      const recentGames = formWindow ? orderedGames.slice(0, formWindow) : []
      const priorGames = formWindow ? orderedGames.slice(formWindow) : []
      const recentStatTotal = recentGames.reduce((sum, game) => sum + game.value, 0)
      const recentPerTotal = recentGames.reduce((sum, game) => sum + (game.perValue ?? 0), 0)
      const priorStatTotal = priorGames.reduce((sum, game) => sum + game.value, 0)
      const priorPerTotal = priorGames.reduce((sum, game) => sum + (game.perValue ?? 0), 0)
      if (formWindow && perStatKey && (recentPerTotal <= 0 || priorPerTotal <= 0)) return null
      const recentValue = formWindow
        ? perStatKey
          ? recentStatTotal / recentPerTotal
          : recentStatTotal / recentGames.length
        : null
      const priorValue = formWindow
        ? perStatKey
          ? priorStatTotal / priorPerTotal
          : priorStatTotal / priorGames.length
        : null
      const value = recentValue == null || priorValue == null ? seasonValue : recentValue - priorValue

      return {
        name,
        team: "",
        games: aggregate.games.length,
        value,
        statValue: aggregate.total,
        perStatValue: perStatKey ? aggregate.perTotal : null,
        seasonValue,
        priorValue,
        recentValue,
        imageSources: buildTeamLogoSources(name, teamLogos),
      }
    })
    .filter((entry): entry is RankingEntry => entry !== null)
    .sort(compareRankingEntries(sortDirection))
}

/** Everything the player Rankings table lets a visitor change. */
export type PlayerRankingRequest = {
  competition: "nrl" | "cup" | "international" | "origin"
  years: string[]
  cupLeague: string
  international: string
  mode: ValueMode
  stat: string
  perStat: string
  minGames: number
  minMinutes: number
  position: string
  direction: SortDirection
  formWindow: FormWindow | null
  minPriorGames: number
}

const RANKING_POSITIONS = ["All Positions", "Fullback", "Winger", "Centre", "Half", "Edge", "Middle", "Hooker"]

export function playerRankingQuery(request: PlayerRankingRequest): string {
  return new URLSearchParams({
    competition: request.competition, years: request.years.join(","), cupLeague: request.cupLeague, international: request.international,
    mode: request.mode, stat: request.stat, perStat: request.perStat, minGames: String(request.minGames), minMinutes: String(request.minMinutes),
    position: request.position, dir: request.direction, formWindow: request.formWindow === null ? "none" : String(request.formWindow),
    minPriorGames: String(request.minPriorGames),
  }).toString()
}

function whole(value: string | null, min: number, max: number): number | null {
  const parsed = Number(value)
  return value !== null && Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null
}

export function parsePlayerRankingQuery(params: URLSearchParams): PlayerRankingRequest | null {
  const competition = params.get("competition") ?? "nrl"
  const years = (params.get("years") ?? "").split(",").filter(Boolean)
  const statKeys = STAT_OPTIONS.map((option) => option.key)
  const stat = params.get("stat") ?? ""
  const perStat = params.get("perStat") ?? ""
  const mode = params.get("mode")
  const direction = params.get("dir")
  const formWindowParam = params.get("formWindow")
  const minGames = whole(params.get("minGames"), 0, 200)
  const minMinutes = whole(params.get("minMinutes"), 0, 100)
  const minPriorGames = whole(params.get("minPriorGames"), 0, 200)
  const position = params.get("position") ?? ""
  const cupLeague = params.get("cupLeague") ?? "All Cup"
  const international = params.get("international") ?? "All Internationals"
  if (!["nrl", "cup", "international", "origin"].includes(competition) || !years.length || years.length > 12 || years.some((year) => !/^\d{4}$/.test(year))
    || !statKeys.includes(stat) || (perStat !== "" && !statKeys.includes(perStat)) || (mode !== "average" && mode !== "total")
    || (direction !== "asc" && direction !== "desc") || !["none", "1", "3", "5"].includes(formWindowParam ?? "")
    || minGames === null || minMinutes === null || minPriorGames === null || !RANKING_POSITIONS.includes(position)
    || !["All Cup", "NSW Cup", "QLD Cup"].includes(cupLeague) || !INTERNATIONAL_COMPETITIONS.some((option) => option.value === international)) return null
  return {
    competition: competition as PlayerRankingRequest["competition"], years, cupLeague, international, mode, stat, perStat, minGames, minMinutes, position, direction,
    formWindow: formWindowParam === "none" ? null : Number(formWindowParam) as FormWindow, minPriorGames,
  }
}

/** The same competition filters and ranking the page used to run in the browser. */
export function rankPlayers(rows: PlayerStat[], images: PlayerImageRecord[], request: PlayerRankingRequest): RankingEntry[] {
  const filtered = request.competition === "international"
    ? rows.filter((row) => matchesInternationalCompetition(row, request.international))
    : request.competition === "cup"
      ? rows.filter((row) => {
          const league = String(row.cup_competition ?? "").toLowerCase()
          return request.cupLeague === "All Cup" || league.includes(request.cupLeague === "NSW Cup" ? "nsw" : "qld")
        })
      : rows
  return buildPlayerRankings(filtered, images, request.mode, request.stat, request.perStat, request.minGames, request.minMinutes, request.position, request.direction, request.formWindow, request.minPriorGames)
}
