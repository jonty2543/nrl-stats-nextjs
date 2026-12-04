"use client"

import { LockedValue } from "@/components/site/ui"

import Link from "next/link"
import { useAuth } from "@clerk/nextjs"
import { useEffect, useMemo, useState } from "react"
import { BillingPageLink } from "@/components/billing/billing-page-link"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { PlayerImageWithFallback } from "@/components/ui/player-image-with-fallback"
import { resolvePlayerImage } from "@/components/views/player-comparison"
import type { Draw2026Data } from "@/lib/draw/types"
import {
  buildFantasyOwnershipDeltaByPlayerId,
  getTopFantasyOwnershipRise,
  type FantasyOwnershipBaselineSnapshot,
  type FantasyPlayerSnapshot,
  type LineupsProjectionSnapshot,
} from "@/lib/fantasy/nrl"
import {
  buildDraftPricingPlayerPool,
  type DraftPricingHistoricalPlayerSd,
  type DraftPricingHistoricalPositionSd,
  type DraftPricingPlayer,
  type DraftPricingPoolPlayer,
} from "@/lib/fantasy/draft-pricing"
import type { PlayerImageRecord } from "@/lib/supabase/queries"

const DRAFT_SLOT_LABELS = ["HOK", "MID", "MID", "MID", "EDG", "EDG", "HLF", "HLF", "CTR", "CTR", "WFB", "WFB", "WFB"] as const
const H2H_BENCH_SLOT_LABELS = ["BEN", "BEN", "BEN", "BEN"] as const
const H2H_SLOT_LABELS = [...DRAFT_SLOT_LABELS, ...H2H_BENCH_SLOT_LABELS] as const
const DRAFT_PRICER_LOCAL_KEY_PREFIX = "fantasy-draft-pricer"
const DRAFT_PRICER_SAVED_TEAMS_LOCAL_KEY_PREFIX = "fantasy-draft-pricer-teams"
const DRAFT_SCREENSHOT_MAX_IMAGE_DATA_URL_LENGTH = 650_000
const DRAFT_SCREENSHOT_SLOTS = [
  { key: "top", label: "Screenshot 1", hint: "Top half with team names and starters." },
  { key: "bottom", label: "Screenshot 2", hint: "Scroll down and capture remaining starters plus bench." },
] as const

type MatchupMode = "draft" | "h2h"
type DraftScreenshotSlot = (typeof DRAFT_SCREENSHOT_SLOTS)[number]["key"]
type CaptainSelections = {
  home: number | null
  away: number | null
}

interface SavedDraftPricerState {
  mode?: MatchupMode
  round: string
  homeLabel: string
  awayLabel: string
  homeSlots: Array<number | null>
  awaySlots: Array<number | null>
  captainSelections: CaptainSelections
  homeAvatarDataUrl?: string | null
  awayAvatarDataUrl?: string | null
}

interface SavedDraftTeamPreset {
  id: string
  name: string
  label: string
  mode?: MatchupMode
  slots: Array<number | null>
  captainId: number | null
  updatedAt: string
}

interface DraftTeamScreenshot {
  id: string
  slot: DraftScreenshotSlot
  name: string
  mediaType: "image/jpeg"
  dataUrl: string
  avatarCrops: {
    home: string | null
    away: string | null
  }
}

interface DraftScreenshotExtractedPlayer {
  name?: unknown
  slot?: unknown
  isBench?: unknown
  isCaptain?: unknown
}

interface DraftScreenshotExtractedTeam {
  teamName?: unknown
  ownerName?: unknown
  players?: unknown
}

interface DraftScreenshotExtractedPayload {
  home?: DraftScreenshotExtractedTeam
  away?: DraftScreenshotExtractedTeam
}

const LEGACY_DEFAULT_TEAM_LABELS = new Set(["Paradisepalms", "Guns 'R' Us"])

function normaliseDraftTeamLabel(value: string): string {
  return LEGACY_DEFAULT_TEAM_LABELS.has(value.trim()) ? "" : value
}

function readDraftScreenshotFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result)
      } else {
        reject(new Error("Unable to read image."))
      }
    }
    reader.onerror = () => reject(new Error("Unable to read image."))
    reader.readAsDataURL(file)
  })
}

function loadDraftScreenshotImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new window.Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error("Unable to load image."))
    image.src = src
  })
}

function cropDraftTeamAvatar(image: HTMLImageElement, side: "home" | "away"): string | null {
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")
  if (!context) return null

  const sourceSize = Math.round(Math.min(image.naturalWidth * 0.115, image.naturalHeight * 0.064))
  if (sourceSize <= 0) return null

  const sourceX = Math.round(image.naturalWidth * (side === "home" ? 0.055 : 0.835))
  const sourceY = Math.round(image.naturalHeight * 0.138)
  canvas.width = 96
  canvas.height = 96
  context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, 96, 96)
  return canvas.toDataURL("image/jpeg", 0.82)
}

async function buildDraftTeamScreenshot(file: File, slot: DraftScreenshotSlot): Promise<DraftTeamScreenshot> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Upload PNG, JPEG, or WebP screenshots.")
  }

  const sourceDataUrl = await readDraftScreenshotFileAsDataUrl(file)
  const image = await loadDraftScreenshotImage(sourceDataUrl)
  const maxWidth = 900
  const canvas = document.createElement("canvas")
  const canvasContext = canvas.getContext("2d")
  if (!canvasContext) {
    throw new Error("Unable to process image.")
  }

  let scale = Math.min(1, maxWidth / image.naturalWidth)
  let dataUrl = ""
  for (const widthScale of [1, 0.82, 0.68, 0.54, 0.42]) {
    const width = Math.max(1, Math.round(image.naturalWidth * scale * widthScale))
    const height = Math.max(1, Math.round(image.naturalHeight * scale * widthScale))
    canvas.width = width
    canvas.height = height
    canvasContext.drawImage(image, 0, 0, width, height)

    for (const quality of [0.78, 0.68, 0.58, 0.48]) {
      dataUrl = canvas.toDataURL("image/jpeg", quality)
      if (dataUrl.length <= DRAFT_SCREENSHOT_MAX_IMAGE_DATA_URL_LENGTH) break
    }

    if (dataUrl.length <= DRAFT_SCREENSHOT_MAX_IMAGE_DATA_URL_LENGTH) break
    scale *= 0.9
  }

  if (dataUrl.length > DRAFT_SCREENSHOT_MAX_IMAGE_DATA_URL_LENGTH) {
    throw new Error("That screenshot is too large. Try cropping it or uploading a clearer, smaller screenshot.")
  }

  return {
    id: `${slot}-${file.name}-${file.size}-${file.lastModified}`,
    slot,
    name: file.name,
    mediaType: "image/jpeg",
    dataUrl,
    avatarCrops: {
      home: cropDraftTeamAvatar(image, "home"),
      away: cropDraftTeamAvatar(image, "away"),
    },
  }
}

function slotLabelsForMode(mode: MatchupMode): readonly string[] {
  return mode === "h2h" ? H2H_SLOT_LABELS : DRAFT_SLOT_LABELS
}

function buildEmptySlots(slotCount: number): Array<number | null> {
  return Array.from({ length: slotCount }, () => null)
}

function resizeSlots(values: Array<number | null>, slotCount: number): Array<number | null> {
  const next = values.slice(0, slotCount).map((value) => (typeof value === "number" ? value : null))
  while (next.length < slotCount) {
    next.push(null)
  }
  return next
}

function inferModeFromSlotCount(slotCount: number): MatchupMode {
  return slotCount > DRAFT_SLOT_LABELS.length ? "h2h" : "draft"
}

function matchesSlotLabel(player: DraftPricingPoolPlayer, slotLabel: string): boolean {
  return slotLabel === "BEN" ? true : player.positionLabels.includes(slotLabel)
}

function formatOdds(value: number | null): string {
  return value == null ? "--" : `$${value.toFixed(2)}`
}

function toRound(value: string): number | null {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : null
}

function defaultRoundFromDraw(draw2026Data: Draw2026Data | null | undefined): number {
  const now = Date.now()
  const upcomingRound = draw2026Data?.rows.find((row) => {
    const kickoff = Date.parse(row.kickoff)
    return Number.isFinite(kickoff) && kickoff >= now
  })?.round

  return upcomingRound ?? draw2026Data?.rows[0]?.round ?? 1
}

function formatCompactPlayerName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length <= 1) return name
  return `${parts[0]?.[0] ?? ""}. ${parts.slice(1).join(" ")}`
}

function buildPlayerOptionLabel(player: DraftPricingPoolPlayer): string {
  return player.name
}

function playerImageSources(
  player: DraftPricingPlayer,
  playerPoolById: Map<number, DraftPricingPoolPlayer>,
  fantasyPlayersById: Map<number, FantasyPlayerSnapshot>,
  playerImages: PlayerImageRecord[],
): string[] {
  const canonicalName = player.id != null ? fantasyPlayersById.get(player.id)?.name ?? player.name : player.name
  const teamHint = player.id != null ? playerPoolById.get(player.id)?.team ?? null : null
  const row = resolvePlayerImage(canonicalName, teamHint, playerImages)
  const out: string[] = []
  const seen = new Set<string>()

  const push = (value: string | null | undefined) => {
    if (!value) return
    const trimmed = value.trim()
    if (!trimmed || seen.has(trimmed)) return
    seen.add(trimmed)
    out.push(trimmed)
  }

  const pushVariants = (value: string | null | undefined) => {
    if (!value) return
    const trimmed = value.trim()
    if (!trimmed) return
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
      if (nested) {
        push(nested.startsWith("http://") ? `https://${nested.slice("http://".length)}` : nested)
      }
    }
    push(trimmed)
  }

  for (const source of [row?.cached_body_image, row?.cached_head_image, row?.body_image, row?.head_image]) {
    pushVariants(source)
  }
  return out
}

function adjustedPlayerProjection(player: DraftPricingPlayer, isCaptain: boolean): number {
  return player.projection + (isCaptain ? player.projection : 0)
}

function effectivePlayerScore(player: DraftPricingPlayer, isCaptain: boolean): number {
  if (player.actualScore != null) {
    return player.actualScore * (isCaptain ? 2 : 1)
  }
  return adjustedPlayerProjection(player, isCaptain)
}

function effectivePlayerVariance(player: DraftPricingPlayer, isCaptain: boolean): number {
  if (player.actualScore != null) return 0
  if (Math.abs(player.projection) <= 0) return 0
  const multiplier = isCaptain ? 2 : 1
  return (player.standardDeviation * multiplier) ** 2
}

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1
  const absX = Math.abs(x)
  const a1 = 0.254829592
  const a2 = -0.284496736
  const a3 = 1.421413741
  const a4 = -1.453152027
  const a5 = 1.061405429
  const p = 0.3275911
  const t = 1 / (1 + p * absX)
  const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX)
  return sign * y
}

function normalCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.sqrt(2)))
}

function fairDecimalOdds(probability: number): number {
  const bounded = Math.min(0.985, Math.max(0.015, probability))
  return Math.round((1 / bounded) * 100) / 100
}

function normalisePlayerLookupValue(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function playerNameSignature(value: string): { initial: string; surname: string; full: string } {
  const full = normalisePlayerLookupValue(value)
  const abbreviated = full.match(/^([a-z])\s+(.+)$/)
  if (abbreviated) {
    return {
      initial: abbreviated[1] ?? "",
      surname: (abbreviated[2] ?? "").replace(/\s+/g, ""),
      full,
    }
  }

  const parts = full.split(" ").filter(Boolean)
  const first = parts[0] ?? ""
  return {
    initial: first.slice(0, 1),
    surname: parts.slice(1).join(""),
    full,
  }
}

function fantasyPlayerNameMatches(extractedName: string, playerName: string): boolean {
  const extracted = playerNameSignature(extractedName)
  const candidate = playerNameSignature(playerName)
  if (!extracted.full || !candidate.full) return false
  if (extracted.full === candidate.full) return true
  if (!extracted.initial || extracted.initial !== candidate.initial) return false
  if (!extracted.surname || !candidate.surname) return false
  return extracted.surname === candidate.surname || candidate.surname.endsWith(extracted.surname)
}

function normaliseExtractedSlot(value: unknown, isBench: unknown): string | null {
  if (isBench === true) return "BEN"
  const slot = typeof value === "string" ? value.toUpperCase().replace(/[^A-Z]/g, "") : ""
  if (slot.includes("BEN")) return "BEN"
  if (slot.includes("HOOK")) return "HOK"
  if (slot.includes("MIDDLE")) return "MID"
  if (slot.includes("EDGE")) return "EDG"
  if (slot.includes("HALF")) return "HLF"
  if (slot.includes("CENTRE") || slot.includes("CENTER")) return "CTR"
  if (slot.includes("WING") || slot.includes("FULLBACK") || slot.includes("FULL")) return "WFB"
  if (["HOK", "MID", "EDG", "HLF", "CTR", "WFB"].includes(slot)) return slot
  return null
}

function resolveCaptainId(
  playerIds: Array<number | null>,
  preferredCaptainId: number | null,
  playerPoolById: Map<number, DraftPricingPoolPlayer>,
): number | null {
  const selectedIds = playerIds.filter((playerId): playerId is number => playerId != null)
  if (selectedIds.length === 0) return null

  if (preferredCaptainId != null && selectedIds.includes(preferredCaptainId)) {
    const preferredPlayer = playerPoolById.get(preferredCaptainId)
    if (preferredPlayer && !preferredPlayer.isBye) {
      return preferredCaptainId
    }
  }

  const bestActive = selectedIds
    .map((playerId) => playerPoolById.get(playerId))
    .filter((player): player is DraftPricingPoolPlayer => player != null)
    .filter((player) => !player.isBye)
    .sort((a, b) => b.projection - a.projection)[0]

  return bestActive?.id ?? selectedIds[0]
}

function buildSlotOptionLists(
  currentSlots: Array<number | null>,
  otherSlots: Array<number | null>,
  playerPool: DraftPricingPoolPlayer[],
  optionLabelById: Map<number, string>,
  slotLabels: readonly string[],
  allowCrossTeamDuplicates = false,
): string[][] {
  // In H2H mode players can appear on both teams, so only deduplicate within
  // the current team's own slots. In draft mode deduplicate globally.
  const ownSelected = new Set<number>(
    currentSlots.filter((playerId): playerId is number => playerId != null)
  )
  const otherSelected = allowCrossTeamDuplicates
    ? new Set<number>()
    : new Set<number>(otherSlots.filter((playerId): playerId is number => playerId != null))

  const globallySelected = new Set<number>([...ownSelected, ...otherSelected])

  return currentSlots.map((currentId, index) =>
    playerPool
      .filter((player) => matchesSlotLabel(player, slotLabels[index] ?? ""))
      .filter((player) => !globallySelected.has(player.id) || player.id === currentId)
      .map((player) => optionLabelById.get(player.id))
      .filter((label): label is string => Boolean(label))
  )
}

function resolveExtractedPlayersToSlots({
  players,
  existingSlots,
  slotLabels,
  playerPool,
}: {
  players: DraftScreenshotExtractedPlayer[]
  existingSlots: Array<number | null>
  slotLabels: readonly string[]
  playerPool: DraftPricingPoolPlayer[]
}): { slots: Array<number | null>; captainId: number | null; matched: number; total: number } {
  const nextSlots = buildEmptySlots(slotLabels.length)
  const usedPlayerIds = new Set<number>()
  let captainId: number | null = null
  let matched = 0
  let total = 0

  for (const extractedPlayer of players) {
    const rawName = typeof extractedPlayer.name === "string" ? extractedPlayer.name.replace(/\s+/g, " ").trim() : ""
    if (!rawName) continue
    total += 1

    const preferredSlot = normaliseExtractedSlot(extractedPlayer.slot, extractedPlayer.isBench)
    if (preferredSlot === "BEN" && !slotLabels.includes("BEN")) continue

    const match = playerPool.find((player) => {
      if (usedPlayerIds.has(player.id)) return false
      if (!fantasyPlayerNameMatches(rawName, player.name)) return false
      return preferredSlot === "BEN" || preferredSlot == null || matchesSlotLabel(player, preferredSlot)
    })
    if (!match) continue

    const preferredIndex = slotLabels.findIndex((slotLabel, index) => {
      if (nextSlots[index] != null) return false
      if (preferredSlot === "BEN") return slotLabel === "BEN"
      return preferredSlot != null ? slotLabel === preferredSlot : matchesSlotLabel(match, slotLabel)
    })
    const fallbackIndex = slotLabels.findIndex((slotLabel, index) => nextSlots[index] == null && matchesSlotLabel(match, slotLabel))
    const slotIndex = preferredIndex >= 0 ? preferredIndex : fallbackIndex
    if (slotIndex < 0) continue

    nextSlots[slotIndex] = match.id
    usedPlayerIds.add(match.id)
    matched += 1
    if (extractedPlayer.isCaptain === true) captainId = match.id
  }

  if (matched === 0) {
    return { slots: resizeSlots(existingSlots, slotLabels.length), captainId: null, matched, total }
  }

  return { slots: nextSlots, captainId, matched, total }
}

function buildBoardPlayer(
  playerId: number | null,
  slotLabel: string,
  playerPoolById: Map<number, DraftPricingPoolPlayer>,
): DraftPricingPlayer | null {
  if (playerId == null) return null
  const player = playerPoolById.get(playerId)
  if (!player) return null

  return {
    id: player.id,
    name: player.name,
    projection: player.projection,
    actualScore: player.actualScore,
    standardDeviation: player.standardDeviation,
    slotLabel,
    isBench: slotLabel === "BEN",
    isBye: player.isBye,
    isEmergency: false,
  }
}

function summariseBoardTeam(players: Array<DraftPricingPlayer | null>, captainId: number | null) {
  const activePlayers = players.filter((player): player is DraftPricingPlayer => Boolean(player && !player.isBye))
  const captain = activePlayers.find((player) => player.id === captainId) ?? null
  const total = activePlayers.reduce(
    (sum, player) => sum + effectivePlayerScore(player, player.id === captain?.id),
    0
  )
  const variance = activePlayers.reduce(
    (sum, player) => sum + effectivePlayerVariance(player, player.id === captain?.id),
    0
  )

  return { total, variance, captain }
}

function teamAvatarSources(
  players: Array<DraftPricingPlayer | null>,
  selectedCaptainId: number | null,
  playerPoolById: Map<number, DraftPricingPoolPlayer>,
  fantasyPlayersById: Map<number, FantasyPlayerSnapshot>,
  playerImages: PlayerImageRecord[],
): string[] {
  const validPlayers = players.filter((player): player is DraftPricingPlayer => player != null)
  const captain = validPlayers.find((player) => player.id === selectedCaptainId)
  const leadPlayer = captain ?? validPlayers[0] ?? null
  if (!leadPlayer) return []
  return playerImageSources(leadPlayer, playerPoolById, fantasyPlayersById, playerImages)
}

function ProjectionPill({
  value,
  tone = "default",
  size = "sm",
  blurred = false,
}: {
  value: number | null
  tone?: "default" | "captain" | "played"
  size?: "sm" | "lg"
  blurred?: boolean
}) {
  return (
    <div
      className={`inline-flex flex-col items-center justify-center rounded-full border font-semibold ${
        size === "lg"
          ? "min-w-[46px] px-1.5 py-1 text-[13px] leading-none md:min-w-[66px] md:px-2.5 md:text-[17px]"
          : "min-w-[32px] px-1 py-0.5 text-[9px] leading-none md:min-w-[40px] md:px-2 md:text-[11px]"
      } ${
        tone === "played"
          ? "border-emerald-400 bg-emerald-500/14 text-emerald-200"
          : tone === "captain"
          ? "border-orange-400 bg-orange-500/14 text-orange-200"
          : "border-violet-400/70 bg-[#20284a] text-violet-200"
      }`}
    >
      {blurred ? <LockedValue label="Pro projection" /> : <span>{value == null ? "—" : Math.round(value)}</span>}
    </div>
  )
}

function TeamHeader({
  side,
  teamLabel,
  onTeamLabelChange,
  players,
  selectedCaptainId,
  totalSlots,
  playerPoolById,
  fantasyPlayersById,
  playerImages,
  avatarDataUrl,
  savedTeams,
  onLoadSavedTeam,
  onSaveCurrentTeam,
  onDeleteSavedTeam,
}: {
  side: "left" | "right"
  teamLabel: string
  onTeamLabelChange: (value: string) => void
  players: Array<DraftPricingPlayer | null>
  selectedCaptainId: number | null
  totalSlots: number
  playerPoolById: Map<number, DraftPricingPoolPlayer>
  fantasyPlayersById: Map<number, FantasyPlayerSnapshot>
  playerImages: PlayerImageRecord[]
  avatarDataUrl?: string | null
  savedTeams: SavedDraftTeamPreset[]
  onLoadSavedTeam: (teamId: string) => void
  onSaveCurrentTeam: () => void
  onDeleteSavedTeam: (teamId: string) => void
}) {
  const selectedPlayers = players.filter((player): player is DraftPricingPlayer => player != null)
  const selectedCount = selectedPlayers.length
  const [selectedSavedTeamId, setSelectedSavedTeamId] = useState("")
  const avatarSources = avatarDataUrl
    ? [avatarDataUrl]
    : teamAvatarSources(
        players,
        selectedCaptainId,
        playerPoolById,
        fantasyPlayersById,
        playerImages
      )
  const alignClass = side === "left" ? "items-start text-left" : "items-end text-right"

  return (
      <div className={`flex flex-col ${alignClass}`}>
      <div className="flex h-8 w-8 items-end justify-center overflow-hidden rounded-full border border-nrl-border bg-[linear-gradient(180deg,#243055,#181f39)] shadow-sm md:h-14 md:w-14">
        <PlayerImageWithFallback sources={avatarSources} alt={teamLabel} className="h-full w-full object-cover object-top" />
      </div>
      <div className="mt-1 text-[9px] font-semibold text-nrl-muted md:mt-2 md:text-xs">{selectedCount}/{totalSlots}</div>
      <input
        value={teamLabel}
        onChange={(event) => onTeamLabelChange(event.target.value)}
        className="mt-1 w-full max-w-[148px] rounded-md border border-nrl-border bg-[#20284a] px-1.5 py-1 text-[10px] font-bold text-nrl-text outline-none focus:border-fuchsia-400 md:mt-2 md:max-w-[240px] md:px-2 md:text-[13px]"
      />
      <div className="mt-1 flex w-full max-w-[148px] flex-col gap-1 md:mt-2 md:max-w-[240px] md:gap-2">
        <select
          value={selectedSavedTeamId}
          onChange={(event) => {
            const selectedId = event.target.value
            setSelectedSavedTeamId(selectedId)
            if (!selectedId) return
            onLoadSavedTeam(selectedId)
          }}
          className="w-full rounded-md border border-nrl-border bg-[#20284a] px-1.5 py-1 text-[9px] text-nrl-muted outline-none focus:border-fuchsia-400 md:px-2 md:text-xs"
        >
          <option value="">Saved teams</option>
          {savedTeams.map((savedTeam) => (
            <option key={savedTeam.id} value={savedTeam.id}>
              {savedTeam.name}
            </option>
          ))}
        </select>
        <div className={`flex gap-1.5 ${side === "right" ? "justify-end" : "justify-start"}`}>
          <button
            type="button"
            onClick={onSaveCurrentTeam}
            className="rounded-md border border-nrl-border bg-[#20284a] px-1.5 py-1 text-[8px] font-semibold uppercase tracking-[0.06em] text-nrl-muted transition-colors hover:border-nrl-accent hover:text-nrl-text md:px-2 md:text-[10px] md:tracking-[0.14em]"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              if (!selectedSavedTeamId) return
              onDeleteSavedTeam(selectedSavedTeamId)
              setSelectedSavedTeamId("")
            }}
            disabled={!selectedSavedTeamId}
            className="rounded-md border border-nrl-border bg-[#20284a] px-1.5 py-1 text-[8px] font-semibold uppercase tracking-[0.06em] text-nrl-muted transition-colors hover:border-rose-400 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50 md:px-2 md:text-[10px] md:tracking-[0.14em]"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}

function SparkAiIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className={className}>
      <path
        d="M23.5 4.5c1.2 8.1 5.9 12.8 14 14-8.1 1.2-12.8 5.9-14 14-1.2-8.1-5.9-12.8-14-14 8.1-1.2 12.8-5.9 14-14Z"
        fill="currentColor"
      />
      <path
        d="M37.5 29c.7 4.3 3.2 6.8 7.5 7.5-4.3.7-6.8 3.2-7.5 7.5-.7-4.3-3.2-6.8-7.5-7.5 4.3-.7 6.8-3.2 7.5-7.5Z"
        fill="currentColor"
        opacity="0.92"
      />
      <path
        d="M38.5 2.5c.6 3.4 2.6 5.4 6 6-3.4.6-5.4 2.6-6 6-.6-3.4-2.6-5.4-6-6 3.4-.6 5.4-2.6 6-6Z"
        fill="currentColor"
        opacity="0.86"
      />
    </svg>
  )
}

function DraftScreenshotAutofillPanel({
  screenshots,
  uploadingSlot,
  isSubmitting,
  error,
  status,
  locked,
  onScreenshotChange,
  onSubmit,
  onClear,
}: {
  screenshots: Record<DraftScreenshotSlot, DraftTeamScreenshot | null>
  uploadingSlot: DraftScreenshotSlot | null
  isSubmitting: boolean
  error: string | null
  status: string | null
  locked: boolean
  onScreenshotChange: (slot: DraftScreenshotSlot, files: FileList | null) => void
  onSubmit: () => void
  onClear: () => void
}) {
  const hasScreenshot = DRAFT_SCREENSHOT_SLOTS.some((slot) => screenshots[slot.key] != null)

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-nrl-accent/35 bg-[linear-gradient(135deg,rgba(0,245,138,0.12),rgba(124,58,237,0.16))]">
      <div className="grid gap-4 p-3 md:grid-cols-[minmax(0,1fr)_auto] md:p-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-black uppercase tracking-[0.16em] text-white">
            <SparkAiIcon className="h-5 w-5 shrink-0 text-nrl-accent" />
            Best way to fill teams
          </div>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-nrl-muted md:text-sm">
            Upload the two matchup screenshots and NRL AI will fill both teams, team names, and profile photos. Manual entry is still below as a fallback.
          </p>
        </div>
        <button
          type="button"
          onClick={onSubmit}
          disabled={locked || !hasScreenshot || isSubmitting || uploadingSlot != null}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-nrl-accent/50 bg-[linear-gradient(135deg,#00f58a,#8b5cf6)] px-4 py-2 text-sm font-black text-[#07131f] transition-opacity disabled:cursor-not-allowed disabled:opacity-45"
        >
          <SparkAiIcon className="h-5 w-5" />
          {isSubmitting ? "Filling teams..." : "Autofill Teams"}
        </button>
      </div>

      <div className="grid gap-3 border-t border-nrl-border/70 bg-nrl-panel/55 p-3 md:grid-cols-2 md:p-4">
        {DRAFT_SCREENSHOT_SLOTS.map((slot) => {
          const screenshot = screenshots[slot.key]
          const uploading = uploadingSlot === slot.key
          return (
            <label
              key={slot.key}
              className="flex min-h-24 cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-nrl-accent/35 bg-[#20284a] p-3 transition-colors hover:border-nrl-accent"
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                disabled={locked || isSubmitting}
                onChange={(event) => {
                  onScreenshotChange(slot.key, event.currentTarget.files)
                  event.currentTarget.value = ""
                }}
              />
              <span className="flex min-w-0 items-center gap-3">
                {screenshot ? (
                  <span className="flex h-20 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border border-nrl-border bg-nrl-panel-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={screenshot.dataUrl}
                      alt={`${slot.label} preview`}
                      className="h-full w-full object-contain"
                    />
                  </span>
                ) : null}
                <span className="min-w-0">
                  <span className="block text-xs font-bold uppercase tracking-wide text-nrl-accent">{slot.label}</span>
                  <span className="mt-1 block text-[10px] leading-4 text-nrl-muted">{slot.hint}</span>
                </span>
              </span>
              <span className="shrink-0 rounded-md border border-nrl-border bg-nrl-panel px-2 py-1.5 text-[11px] font-semibold text-nrl-text">
                {uploading ? "Processing..." : screenshot ? "Replace" : "Upload"}
              </span>
            </label>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-nrl-border/70 px-3 py-2 text-xs md:px-4">
        <div className={error ? "text-rose-200" : "text-nrl-muted"}>
          {error ?? status ?? (hasScreenshot ? "Ready to fill from screenshots." : "Upload both screenshots for the most complete team fill.")}
        </div>
        {hasScreenshot ? (
          <button
            type="button"
            onClick={onClear}
            className="rounded-md border border-nrl-border px-2 py-1 text-[11px] font-semibold text-nrl-muted transition-colors hover:border-nrl-accent hover:text-nrl-text"
          >
            Clear screenshots
          </button>
        ) : null}
      </div>
    </div>
  )
}

function EditableBoardRow({
  slotLabel,
  leftPlayer,
  rightPlayer,
  leftValue,
  rightValue,
  leftOptions,
  rightOptions,
  onLeftChange,
  onRightChange,
  leftCaptainId,
  rightCaptainId,
  onLeftCaptainSelect,
  onRightCaptainSelect,
  blurValues = false,
  playerPoolById,
  fantasyPlayersById,
  playerImages,
}: {
  slotLabel: string
  leftPlayer: DraftPricingPlayer | null
  rightPlayer: DraftPricingPlayer | null
  leftValue: string
  rightValue: string
  leftOptions: string[]
  rightOptions: string[]
  onLeftChange: (value: string) => void
  onRightChange: (value: string) => void
  leftCaptainId: number | null
  rightCaptainId: number | null
  onLeftCaptainSelect: (captainId: number | null) => void
  onRightCaptainSelect: (captainId: number | null) => void
  blurValues?: boolean
  playerPoolById: Map<number, DraftPricingPoolPlayer>
  fantasyPlayersById: Map<number, FantasyPlayerSnapshot>
  playerImages: PlayerImageRecord[]
}) {
  const leftName = leftPlayer ? fantasyPlayersById.get(leftPlayer.id ?? -1)?.name ?? leftPlayer.name : ""
  const rightName = rightPlayer ? fantasyPlayersById.get(rightPlayer.id ?? -1)?.name ?? rightPlayer.name : ""

  return (
    <div className="grid grid-cols-[10px_minmax(0,1fr)_34px_16px_34px_minmax(0,1fr)_10px] items-center gap-1 border-t border-nrl-border px-1 py-1.5 first:border-t-0 md:grid-cols-[16px_minmax(0,1fr)_48px_54px_48px_minmax(0,1fr)_16px] md:gap-1.5 md:px-2">
      <div className="text-center text-[7px] font-bold uppercase tracking-[0.08em] text-nrl-muted [writing-mode:vertical-rl] rotate-180 md:text-[10px] md:tracking-[0.12em]">
        {slotLabel}
      </div>

      <div className="grid grid-cols-[20px_minmax(0,1fr)] items-center gap-1 md:grid-cols-[30px_minmax(0,1fr)] md:gap-1.5">
        <div className={`group relative flex h-5 w-5 items-end justify-center overflow-hidden rounded-full bg-[linear-gradient(180deg,#243055,#181f39)] md:h-8 md:w-8 ${leftPlayer?.id === leftCaptainId ? "border border-orange-400 shadow-[0_0_0_1px_rgba(251,146,60,0.35)]" : ""}`}>
          <PlayerImageWithFallback
            sources={leftPlayer ? playerImageSources(leftPlayer, playerPoolById, fantasyPlayersById, playerImages) : []}
            alt={leftName || "Player"}
            className="h-full w-full object-cover object-top"
          />
        </div>
        <div className="min-w-0 w-full max-w-[126px] md:max-w-[168px]">
          <div className="truncate text-[9px] font-semibold text-nrl-text md:text-[13px]">
            {leftPlayer ? formatCompactPlayerName(leftName) : "-"}
          </div>
          <div className="mt-0.5 grid grid-cols-[minmax(0,1fr)_20px] items-center gap-1 md:grid-cols-[minmax(0,1fr)_24px]">
            <SearchableSelect
              label=""
              value={leftValue}
              options={leftOptions}
              onChange={onLeftChange}
              placeholder={`Select ${slotLabel}`}
              inputClassName="px-1.5 py-0.5 text-[9px] md:px-2 md:py-1 md:text-[10px]"
              dropdownClassName="min-w-[13rem] max-w-[16rem] md:min-w-[16rem] md:max-w-[20rem]"
            />
            <button
              type="button"
              onClick={() => onLeftCaptainSelect(leftPlayer?.id === leftCaptainId ? null : leftPlayer?.id ?? null)}
              disabled={!leftPlayer || leftPlayer.isBye}
              aria-label={leftPlayer?.id === leftCaptainId ? `Unset ${leftName} as captain` : `Set ${leftName || "player"} as captain`}
              className={`h-[24px] rounded-md border text-[9px] font-bold uppercase leading-none transition-colors md:h-[28px] ${
                leftPlayer?.id === leftCaptainId
                  ? "border-orange-400 bg-orange-500/14 text-orange-200"
                : "border-nrl-border bg-[#20284a] text-nrl-muted hover:border-orange-400 hover:text-orange-200"
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              C
            </button>
          </div>
        </div>
      </div>

        <div className="flex justify-center">
          <ProjectionPill
            value={leftPlayer ? effectivePlayerScore(leftPlayer, leftCaptainId === leftPlayer.id) : null}
            blurred={blurValues}
            tone={
              leftPlayer?.actualScore != null
                ? "played"
              : leftPlayer?.id === leftCaptainId
                ? "captain"
                : "default"
          }
        />
      </div>

      <div className="text-center text-[7px] font-bold uppercase tracking-[0.05em] text-nrl-muted md:text-[9px] md:tracking-[0.16em]">vs</div>

        <div className="flex justify-center">
          <ProjectionPill
            value={rightPlayer ? effectivePlayerScore(rightPlayer, rightCaptainId === rightPlayer.id) : null}
            blurred={blurValues}
            tone={
              rightPlayer?.actualScore != null
                ? "played"
              : rightPlayer?.id === rightCaptainId
                ? "captain"
                : "default"
          }
        />
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_20px] items-center gap-1 md:grid-cols-[minmax(0,1fr)_30px] md:gap-1.5">
        <div className="min-w-0 w-full max-w-[126px] justify-self-end text-right md:max-w-[168px]">
          <div className="truncate text-[9px] font-semibold text-nrl-text md:text-[13px]">
            {rightPlayer ? formatCompactPlayerName(rightName) : "-"}
          </div>
          <div className="mt-0.5 grid grid-cols-[20px_minmax(0,1fr)] items-center gap-1 md:grid-cols-[24px_minmax(0,1fr)]">
            <button
              type="button"
              onClick={() => onRightCaptainSelect(rightPlayer?.id === rightCaptainId ? null : rightPlayer?.id ?? null)}
              disabled={!rightPlayer || rightPlayer.isBye}
              aria-label={rightPlayer?.id === rightCaptainId ? `Unset ${rightName} as captain` : `Set ${rightName || "player"} as captain`}
              className={`h-[24px] rounded-md border text-[9px] font-bold uppercase leading-none transition-colors md:h-[28px] ${
                rightPlayer?.id === rightCaptainId
                  ? "border-orange-400 bg-orange-500/14 text-orange-200"
                  : "border-nrl-border bg-[#20284a] text-nrl-muted hover:border-orange-400 hover:text-orange-200"
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              C
            </button>
            <SearchableSelect
              label=""
              value={rightValue}
              options={rightOptions}
              onChange={onRightChange}
              placeholder={`Select ${slotLabel}`}
              inputClassName="px-1.5 py-0.5 text-[9px] md:px-2 md:py-1 md:text-[10px]"
              dropdownClassName="min-w-[13rem] max-w-[16rem] md:min-w-[16rem] md:max-w-[20rem]"
            />
          </div>
        </div>
        <div className={`group relative flex h-5 w-5 items-end justify-center overflow-hidden rounded-full bg-[linear-gradient(180deg,#243055,#181f39)] md:h-8 md:w-8 ${rightPlayer?.id === rightCaptainId ? "border border-orange-400 shadow-[0_0_0_1px_rgba(251,146,60,0.35)]" : ""}`}>
          <PlayerImageWithFallback
            sources={rightPlayer ? playerImageSources(rightPlayer, playerPoolById, fantasyPlayersById, playerImages) : []}
            alt={rightName || "Player"}
            className="h-full w-full object-cover object-top"
          />
        </div>
      </div>

      <div className="text-center text-[7px] font-bold uppercase tracking-[0.08em] text-nrl-muted [writing-mode:vertical-rl] md:text-[9px] md:tracking-[0.1em]">
        {slotLabel}
      </div>
    </div>
  )
}

function EditableMatchupBoard({
  matchupMode,
  slotLabels,
  blurValues = false,
  homeLabel,
  awayLabel,
  homeAvatarDataUrl,
  awayAvatarDataUrl,
  onHomeLabelChange,
  onAwayLabelChange,
  homeSlots,
  awaySlots,
  captainSelections,
  onCaptainSelectionChange,
  onHomeSlotChange,
  onAwaySlotChange,
  fantasyPlayersById,
  playerImages,
  playerPoolById,
  optionLabelById,
  playerIdByOptionLabel,
  homeSlotOptions,
  awaySlotOptions,
  homePrice,
  awayPrice,
  savedTeams,
  onLoadSavedTeamToSide,
  onSaveSideAsTeam,
  onDeleteSavedTeam,
}: {
  matchupMode: MatchupMode
  slotLabels: readonly string[]
  blurValues?: boolean
  homeLabel: string
  awayLabel: string
  homeAvatarDataUrl?: string | null
  awayAvatarDataUrl?: string | null
  onHomeLabelChange: (value: string) => void
  onAwayLabelChange: (value: string) => void
  homeSlots: Array<number | null>
  awaySlots: Array<number | null>
  captainSelections: CaptainSelections
  onCaptainSelectionChange: (teamId: "home" | "away", captainId: number | null) => void
  onHomeSlotChange: (slotIndex: number, playerId: number | null) => void
  onAwaySlotChange: (slotIndex: number, playerId: number | null) => void
  fantasyPlayersById: Map<number, FantasyPlayerSnapshot>
  playerImages: PlayerImageRecord[]
  playerPoolById: Map<number, DraftPricingPoolPlayer>
  optionLabelById: Map<number, string>
  playerIdByOptionLabel: Map<string, number>
  homeSlotOptions: string[][]
  awaySlotOptions: string[][]
  homePrice: number | null
  awayPrice: number | null
  savedTeams: SavedDraftTeamPreset[]
  onLoadSavedTeamToSide: (side: "home" | "away", teamId: string) => void
  onSaveSideAsTeam: (side: "home" | "away") => void
  onDeleteSavedTeam: (teamId: string) => void
}) {
  const homePlayers = slotLabels.map((slotLabel, index) => buildBoardPlayer(homeSlots[index], slotLabel, playerPoolById))
  const awayPlayers = slotLabels.map((slotLabel, index) => buildBoardPlayer(awaySlots[index], slotLabel, playerPoolById))
  const homeSummary = summariseBoardTeam(homePlayers, captainSelections.home)
  const awaySummary = summariseBoardTeam(awayPlayers, captainSelections.away)

  return (
    <article className="overflow-visible rounded-lg border border-nrl-border bg-nrl-panel shadow-[0_18px_45px_rgba(8,12,24,0.22)]">
      <div className="border-b border-nrl-border bg-nrl-panel px-1.5 py-2.5 md:px-4 md:py-5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-start gap-1.5 md:items-center md:gap-3">
          <TeamHeader
            side="left"
            teamLabel={homeLabel}
            onTeamLabelChange={onHomeLabelChange}
            players={homePlayers}
            selectedCaptainId={captainSelections.home}
            totalSlots={slotLabels.length}
            playerPoolById={playerPoolById}
            fantasyPlayersById={fantasyPlayersById}
            playerImages={playerImages}
            avatarDataUrl={homeAvatarDataUrl}
            savedTeams={savedTeams}
            onLoadSavedTeam={(teamId) => onLoadSavedTeamToSide("home", teamId)}
            onSaveCurrentTeam={() => onSaveSideAsTeam("home")}
            onDeleteSavedTeam={onDeleteSavedTeam}
          />

          <div className="flex min-w-[76px] flex-col items-center md:min-w-[168px]">
            <div className="text-[8px] font-semibold uppercase tracking-[0.12em] text-nrl-muted md:text-[10px] md:tracking-[0.18em]">
              Scores
            </div>
            <div className="mt-1.5 flex items-center gap-1 md:mt-2.5 md:gap-2.5">
              <ProjectionPill value={homeSummary.total} size="lg" blurred={blurValues} />
              <ProjectionPill value={awaySummary.total} size="lg" blurred={blurValues} />
            </div>
            <div className="mt-2 text-[8px] font-semibold uppercase tracking-[0.12em] text-nrl-muted md:mt-4 md:text-[10px] md:tracking-[0.18em]">
              Odds
            </div>
            <div className="mt-1.5 flex items-center gap-1 md:mt-2 md:gap-2.5">
              <span className={`rounded-full border border-violet-400/70 bg-[#20284a] px-1.5 py-1 text-[11px] font-bold leading-none text-nrl-text md:px-2.5 md:text-[17px]`}>
                {blurValues ? <LockedValue label="Pro model odds" /> : formatOdds(homePrice)}
              </span>
              <span className={`rounded-full border border-violet-400/70 bg-[#20284a] px-1.5 py-1 text-[11px] font-bold leading-none text-nrl-text md:px-2.5 md:text-[17px]`}>
                {blurValues ? <LockedValue label="Pro model odds" /> : formatOdds(awayPrice)}
              </span>
            </div>
          </div>

          <TeamHeader
            side="right"
            teamLabel={awayLabel}
            onTeamLabelChange={onAwayLabelChange}
            players={awayPlayers}
            selectedCaptainId={captainSelections.away}
            totalSlots={slotLabels.length}
            playerPoolById={playerPoolById}
            fantasyPlayersById={fantasyPlayersById}
            playerImages={playerImages}
            avatarDataUrl={awayAvatarDataUrl}
            savedTeams={savedTeams}
            onLoadSavedTeam={(teamId) => onLoadSavedTeamToSide("away", teamId)}
            onSaveCurrentTeam={() => onSaveSideAsTeam("away")}
            onDeleteSavedTeam={onDeleteSavedTeam}
          />
        </div>
      </div>

      <div className="bg-[#20284a] px-1 py-1 text-[9px] font-semibold text-nrl-muted md:px-3 md:text-[11px]">
        <div className="grid grid-cols-[10px_minmax(0,1fr)_34px_16px_34px_minmax(0,1fr)_10px] items-center gap-1 md:grid-cols-[16px_minmax(0,1fr)_48px_54px_48px_minmax(0,1fr)_16px] md:gap-1.5">
          <div />
          <div>{homeLabel}</div>
          <div className="col-span-3 flex items-center justify-center gap-2 text-[8px] font-semibold uppercase tracking-[0.1em] text-nrl-muted md:text-[10px] md:tracking-[0.16em]">
            <div className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-violet-300" />
              <span>Proj</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-300" />
              <span>Actual</span>
            </div>
          </div>
          <div className="text-right">{awayLabel}</div>
          <div />
        </div>
      </div>

      <div className="overflow-visible bg-nrl-panel">
        {slotLabels.map((slotLabel, index) => (
          <div key={`row-${slotLabel}-${index}`}>
            {matchupMode === "h2h" && index === DRAFT_SLOT_LABELS.length ? (
              <div className="border-y border-fuchsia-400/25 bg-[linear-gradient(90deg,rgba(34,197,94,0.08),rgba(168,85,247,0.08))] px-3 py-2 text-center text-[10px] font-bold uppercase tracking-[0.24em] text-nrl-text md:text-[11px]">
                Bench
              </div>
            ) : null}
            <EditableBoardRow
              slotLabel={slotLabel}
              leftPlayer={homePlayers[index]}
              rightPlayer={awayPlayers[index]}
              leftValue={homeSlots[index] != null ? optionLabelById.get(homeSlots[index] ?? -1) ?? "" : ""}
              rightValue={awaySlots[index] != null ? optionLabelById.get(awaySlots[index] ?? -1) ?? "" : ""}
              leftOptions={homeSlotOptions[index] ?? []}
              rightOptions={awaySlotOptions[index] ?? []}
              onLeftChange={(value) => onHomeSlotChange(index, playerIdByOptionLabel.get(value) ?? null)}
              onRightChange={(value) => onAwaySlotChange(index, playerIdByOptionLabel.get(value) ?? null)}
              leftCaptainId={captainSelections.home}
              rightCaptainId={captainSelections.away}
              onLeftCaptainSelect={(captainId) => onCaptainSelectionChange("home", captainId)}
              onRightCaptainSelect={(captainId) => onCaptainSelectionChange("away", captainId)}
              blurValues={blurValues}
              playerPoolById={playerPoolById}
              fantasyPlayersById={fantasyPlayersById}
              playerImages={playerImages}
            />
          </div>
        ))}
      </div>
    </article>
  )
}

export function FantasyDraftPricingPage({
  playerImages,
  fantasyPlayers,
  coachProjectionsRaw,
  lineupsProjections,
  ownershipBaselineSnapshot = null,
  draw2026Data,
  playerFantasySdRows,
  positionFantasySdRows,
  locked = false,
}: {
  playerImages: PlayerImageRecord[]
  fantasyPlayers: FantasyPlayerSnapshot[]
  coachProjectionsRaw: unknown
  lineupsProjections: LineupsProjectionSnapshot | null
  ownershipBaselineSnapshot?: FantasyOwnershipBaselineSnapshot | null
  draw2026Data: Draw2026Data | null
  playerFantasySdRows: DraftPricingHistoricalPlayerSd[]
  positionFantasySdRows: DraftPricingHistoricalPositionSd[]
  locked?: boolean
}) {
  const { isLoaded, userId } = useAuth()
  const currentRound = defaultRoundFromDraw(draw2026Data)
  const [round, setRound] = useState(String(defaultRoundFromDraw(draw2026Data)))
  const [matchupMode, setMatchupMode] = useState<MatchupMode>("draft")
  const [homeLabel, setHomeLabel] = useState("")
  const [awayLabel, setAwayLabel] = useState("")
  const [homeAvatarDataUrl, setHomeAvatarDataUrl] = useState<string | null>(null)
  const [awayAvatarDataUrl, setAwayAvatarDataUrl] = useState<string | null>(null)
  const [homeSlots, setHomeSlots] = useState<Array<number | null>>(buildEmptySlots(DRAFT_SLOT_LABELS.length))
  const [awaySlots, setAwaySlots] = useState<Array<number | null>>(buildEmptySlots(DRAFT_SLOT_LABELS.length))
  const [captainSelections, setCaptainSelections] = useState<CaptainSelections>({ home: null, away: null })
  const [draftScreenshots, setDraftScreenshots] = useState<Record<DraftScreenshotSlot, DraftTeamScreenshot | null>>({
    top: null,
    bottom: null,
  })
  const [draftScreenshotUploadingSlot, setDraftScreenshotUploadingSlot] = useState<DraftScreenshotSlot | null>(null)
  const [isDraftScreenshotSubmitting, setIsDraftScreenshotSubmitting] = useState(false)
  const [draftScreenshotError, setDraftScreenshotError] = useState<string | null>(null)
  const [draftScreenshotStatus, setDraftScreenshotStatus] = useState<string | null>(null)
  const [savedTeams, setSavedTeams] = useState<SavedDraftTeamPreset[]>([])
  const [hasLoadedSavedState, setHasLoadedSavedState] = useState(false)
  const [isBackPending, setIsBackPending] = useState(false)

  const fantasyPlayersById = useMemo(() => new Map(fantasyPlayers.map((player) => [player.id, player])), [fantasyPlayers])
  const ownershipDeltaByPlayerId = useMemo(
    () => buildFantasyOwnershipDeltaByPlayerId(fantasyPlayers, ownershipBaselineSnapshot),
    [fantasyPlayers, ownershipBaselineSnapshot]
  )
  const topOwnershipRise = useMemo(
    () => getTopFantasyOwnershipRise(ownershipDeltaByPlayerId),
    [ownershipDeltaByPlayerId]
  )
  const fantasyPlayerTeams = useMemo(
    () =>
      Object.fromEntries(
        fantasyPlayers.map((player) => [player.id, resolvePlayerImage(player.name, null, playerImages)?.team ?? null])
      ),
    [fantasyPlayers, playerImages]
  )

  const roundValue = toRound(round)
  const slotLabels = useMemo(() => slotLabelsForMode(matchupMode), [matchupMode])
  const storageKey = useMemo(
    () => `${DRAFT_PRICER_LOCAL_KEY_PREFIX}:${userId ?? "guest"}`,
    [userId]
  )
  const savedTeamsStorageKey = useMemo(
    () => `${DRAFT_PRICER_SAVED_TEAMS_LOCAL_KEY_PREFIX}:${userId ?? "guest"}`,
    [userId]
  )
  const roundOptions = useMemo(() => {
    const fromDraw = [...new Set((draw2026Data?.rows ?? []).map((row) => row.round))]
      .filter((value) => Number.isFinite(value))
      .sort((a, b) => a - b)
    if (fromDraw.length > 0) {
      const currentIndex = Math.max(0, fromDraw.findIndex((value) => value >= currentRound))
      return fromDraw.slice(currentIndex, currentIndex + 3).map(String)
    }
    return Array.from({ length: 3 }, (_, index) => String(currentRound + index))
  }, [currentRound, draw2026Data])

  const playerPool = useMemo(
    () =>
      buildDraftPricingPlayerPool({
        round: roundValue,
        projectionsRaw: coachProjectionsRaw,
        lineupsProjections,
        fantasyPlayers,
        fantasyPlayerTeams,
        draw2026Data,
        ownershipDeltaByPlayerId,
        topOwnershipRise,
        historicalPlayerSdRows: playerFantasySdRows,
        historicalPositionSdRows: positionFantasySdRows,
      }),
    [roundValue, coachProjectionsRaw, lineupsProjections, fantasyPlayers, fantasyPlayerTeams, draw2026Data, ownershipDeltaByPlayerId, topOwnershipRise, playerFantasySdRows, positionFantasySdRows]
  )

  const playerPoolById = useMemo(() => new Map(playerPool.map((player) => [player.id, player])), [playerPool])
  const optionLabelById = useMemo(
    () => new Map(playerPool.map((player) => [player.id, buildPlayerOptionLabel(player)])),
    [playerPool]
  )
  const playerIdByOptionLabel = useMemo(
    () => new Map(playerPool.map((player) => [buildPlayerOptionLabel(player), player.id])),
    [playerPool]
  )

  const isH2h = matchupMode === "h2h"

  const homeSlotOptions = useMemo(
    () => buildSlotOptionLists(homeSlots, awaySlots, playerPool, optionLabelById, slotLabels, isH2h),
    [homeSlots, awaySlots, playerPool, optionLabelById, slotLabels, isH2h]
  )
  const awaySlotOptions = useMemo(
    () => buildSlotOptionLists(awaySlots, homeSlots, playerPool, optionLabelById, slotLabels, isH2h),
    [awaySlots, homeSlots, playerPool, optionLabelById, slotLabels, isH2h]
  )

  const duplicateSelectedIds = useMemo(() => {
    const counts = new Map<number, number>()
    for (const playerId of [...homeSlots, ...awaySlots]) {
      if (playerId == null) continue
      counts.set(playerId, (counts.get(playerId) ?? 0) + 1)
    }
    return new Set([...counts.entries()].filter(([, count]) => count > 1).map(([playerId]) => playerId))
  }, [homeSlots, awaySlots])

  const effectiveCaptainSelections = useMemo(
    () => ({
      home: resolveCaptainId(homeSlots, captainSelections.home, playerPoolById),
      away: resolveCaptainId(awaySlots, captainSelections.away, playerPoolById),
    }),
    [homeSlots, awaySlots, captainSelections.home, captainSelections.away, playerPoolById]
  )

  const homeComplete = homeSlots.every((playerId) => playerId != null)
  const awayComplete = awaySlots.every((playerId) => playerId != null)

  const marketSummary = useMemo(() => {
    // In H2H mode, duplicate players across teams are allowed so don't block odds calculation.
    if (!homeComplete || !awayComplete || (!isH2h && duplicateSelectedIds.size > 0)) return null

    const homePlayers = slotLabels.map((slotLabel, index) => buildBoardPlayer(homeSlots[index], slotLabel, playerPoolById))
    const awayPlayers = slotLabels.map((slotLabel, index) => buildBoardPlayer(awaySlots[index], slotLabel, playerPoolById))
    const homeSummary = summariseBoardTeam(homePlayers, effectiveCaptainSelections.home)
    const awaySummary = summariseBoardTeam(awayPlayers, effectiveCaptainSelections.away)
    const margin = homeSummary.total - awaySummary.total
    const variance = homeSummary.variance + awaySummary.variance

    let homeWinProbability = 0.5
    if (variance <= 0) {
      homeWinProbability = margin > 0 ? 1 : margin < 0 ? 0 : 0.5
    } else {
      homeWinProbability = normalCdf(margin / Math.sqrt(variance))
    }

    return {
      homeOdds: fairDecimalOdds(homeWinProbability),
      awayOdds: fairDecimalOdds(1 - homeWinProbability),
    }
  }, [homeComplete, awayComplete, isH2h, duplicateSelectedIds, homeSlots, awaySlots, playerPoolById, effectiveCaptainSelections.home, effectiveCaptainSelections.away, slotLabels])

  const homePrice = marketSummary?.homeOdds ?? null
  const awayPrice = marketSummary?.awayOdds ?? null

  useEffect(() => {
    if (!isLoaded) return

    try {
      const raw = window.localStorage.getItem(storageKey)
      if (!raw) {
        setHasLoadedSavedState(true)
        return
      }

      const parsed = JSON.parse(raw) as Partial<SavedDraftPricerState>
      const parsedMode = parsed.mode === "h2h" ? "h2h" : "draft"
      const parsedSlotCount = slotLabelsForMode(parsedMode).length
      setMatchupMode(parsedMode)
      if (typeof parsed.round === "string") setRound(parsed.round)
      if (typeof parsed.homeLabel === "string") setHomeLabel(normaliseDraftTeamLabel(parsed.homeLabel))
      if (typeof parsed.awayLabel === "string") setAwayLabel(normaliseDraftTeamLabel(parsed.awayLabel))
      if (typeof parsed.homeAvatarDataUrl === "string") setHomeAvatarDataUrl(parsed.homeAvatarDataUrl)
      if (typeof parsed.awayAvatarDataUrl === "string") setAwayAvatarDataUrl(parsed.awayAvatarDataUrl)
      if (Array.isArray(parsed.homeSlots)) {
        setHomeSlots(resizeSlots(parsed.homeSlots, parsedSlotCount))
      }
      if (Array.isArray(parsed.awaySlots)) {
        setAwaySlots(resizeSlots(parsed.awaySlots, parsedSlotCount))
      }
      if (parsed.captainSelections && typeof parsed.captainSelections === "object") {
        setCaptainSelections({
          home: typeof parsed.captainSelections.home === "number" ? parsed.captainSelections.home : null,
          away: typeof parsed.captainSelections.away === "number" ? parsed.captainSelections.away : null,
        })
      }

      const rawSavedTeams = window.localStorage.getItem(savedTeamsStorageKey)
      if (rawSavedTeams) {
        const parsedSavedTeams = JSON.parse(rawSavedTeams)
        if (Array.isArray(parsedSavedTeams)) {
          setSavedTeams(
            parsedSavedTeams.flatMap((row) => {
              if (!row || typeof row !== "object") return []
              const preset = row as Partial<SavedDraftTeamPreset>
              if (typeof preset.id !== "string" || typeof preset.name !== "string" || typeof preset.label !== "string") return []
              if (!Array.isArray(preset.slots)) return []
              const presetMode = preset.mode === "h2h" ? "h2h" : inferModeFromSlotCount(preset.slots.length)
              return [{
                id: preset.id,
                name: preset.name,
                label: preset.label,
                mode: presetMode,
                slots: resizeSlots(preset.slots, slotLabelsForMode(presetMode).length),
                captainId: typeof preset.captainId === "number" ? preset.captainId : null,
                updatedAt: typeof preset.updatedAt === "string" ? preset.updatedAt : new Date(0).toISOString(),
              }]
            })
          )
        }
      }
    } catch {
      // Ignore bad saved payloads and fall back to defaults.
    } finally {
      setHasLoadedSavedState(true)
    }
  }, [isLoaded, savedTeamsStorageKey, storageKey])

  useEffect(() => {
    if (!hasLoadedSavedState) return

    const payload: SavedDraftPricerState = {
      mode: matchupMode,
      round,
      homeLabel,
      awayLabel,
      homeSlots,
      awaySlots,
      captainSelections,
      homeAvatarDataUrl,
      awayAvatarDataUrl,
    }

    window.localStorage.setItem(storageKey, JSON.stringify(payload))
  }, [hasLoadedSavedState, storageKey, matchupMode, round, homeLabel, awayLabel, homeSlots, awaySlots, captainSelections, homeAvatarDataUrl, awayAvatarDataUrl])

  useEffect(() => {
    if (!hasLoadedSavedState) return
    window.localStorage.setItem(savedTeamsStorageKey, JSON.stringify(savedTeams))
  }, [hasLoadedSavedState, savedTeams, savedTeamsStorageKey])

  useEffect(() => {
    if (roundOptions.length === 0) return
    if (!roundOptions.includes(round)) {
      setRound(roundOptions[0] ?? String(currentRound))
    }
  }, [currentRound, round, roundOptions])

  const handleDraftScreenshotChange = async (slot: DraftScreenshotSlot, files: FileList | null) => {
    const file = files?.[0]
    if (!file) return

    setDraftScreenshotUploadingSlot(slot)
    setDraftScreenshotError(null)
    setDraftScreenshotStatus(null)
    try {
      const screenshot = await buildDraftTeamScreenshot(file, slot)
      setDraftScreenshots((current) => ({ ...current, [slot]: screenshot }))
    } catch (error) {
      setDraftScreenshotError(error instanceof Error ? error.message : "Unable to process screenshot.")
    } finally {
      setDraftScreenshotUploadingSlot(null)
    }
  }

  const handleClearDraftScreenshots = () => {
    setDraftScreenshots({ top: null, bottom: null })
    setDraftScreenshotError(null)
    setDraftScreenshotStatus(null)
  }

  const handleRunDraftScreenshotAutofill = async () => {
    const screenshots = DRAFT_SCREENSHOT_SLOTS
      .map((slot) => draftScreenshots[slot.key])
      .filter((screenshot): screenshot is DraftTeamScreenshot => screenshot != null)
    if (screenshots.length === 0) {
      setDraftScreenshotError("Upload at least one matchup screenshot first.")
      return
    }

    setIsDraftScreenshotSubmitting(true)
    setDraftScreenshotError(null)
    setDraftScreenshotStatus(null)

    try {
      const response = await fetch("/api/fantasy-draft-pricing/screenshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          images: screenshots.map((screenshot) => ({
            name: screenshot.name,
            dataUrl: screenshot.dataUrl,
          })),
        }),
      })

      const contentType = response.headers.get("content-type") ?? ""
      if (!contentType.includes("application/json")) {
        throw new Error("The AI screenshot request returned a sign-in page. Sign in again and retry.")
      }

      const payload = (await response.json().catch(() => null)) as {
        extracted?: DraftScreenshotExtractedPayload
        error?: string
        details?: string
      } | null
      if (!response.ok) {
        throw new Error(payload?.error ?? "Unable to fill teams from screenshots.")
      }

      const extracted = payload?.extracted
      const homePlayers = Array.isArray(extracted?.home?.players)
        ? (extracted.home.players as DraftScreenshotExtractedPlayer[])
        : []
      const awayPlayers = Array.isArray(extracted?.away?.players)
        ? (extracted.away.players as DraftScreenshotExtractedPlayer[])
        : []
      const nextSlotLabels = slotLabelsForMode(matchupMode)
      const homeResolved = resolveExtractedPlayersToSlots({
        players: homePlayers,
        existingSlots: homeSlots,
        slotLabels: nextSlotLabels,
        playerPool,
      })
      const awayResolved = resolveExtractedPlayersToSlots({
        players: awayPlayers,
        existingSlots: awaySlots,
        slotLabels: nextSlotLabels,
        playerPool,
      })

      const extractedHomeLabel = typeof extracted?.home?.teamName === "string" ? extracted.home.teamName.trim() : ""
      const extractedAwayLabel = typeof extracted?.away?.teamName === "string" ? extracted.away.teamName.trim() : ""
      if (extractedHomeLabel) setHomeLabel(extractedHomeLabel)
      if (extractedAwayLabel) setAwayLabel(extractedAwayLabel)

      setHomeSlots(homeResolved.slots)
      setAwaySlots(awayResolved.slots)
      setCaptainSelections((current) => ({
        home: homeResolved.captainId ?? current.home,
        away: awayResolved.captainId ?? current.away,
      }))

      const avatarSource = screenshots.find((screenshot) => screenshot.avatarCrops.home || screenshot.avatarCrops.away)
      if (avatarSource?.avatarCrops.home) setHomeAvatarDataUrl(avatarSource.avatarCrops.home)
      if (avatarSource?.avatarCrops.away) setAwayAvatarDataUrl(avatarSource.avatarCrops.away)

      setDraftScreenshotStatus(
        `Filled ${homeResolved.matched}/${homeResolved.total || homePlayers.length} left players and ${awayResolved.matched}/${awayResolved.total || awayPlayers.length} right players.`
      )
    } catch (error) {
      setDraftScreenshotError(error instanceof Error ? error.message : "Unable to fill teams from screenshots.")
    } finally {
      setIsDraftScreenshotSubmitting(false)
    }
  }

  const saveSideAsTeam = (side: "home" | "away") => {
    const sourceSlots = side === "home" ? homeSlots : awaySlots
    const sourceLabel = side === "home" ? homeLabel : awayLabel
    const sourceCaptainId = side === "home" ? effectiveCaptainSelections.home : effectiveCaptainSelections.away
    const selectedCount = sourceSlots.filter((playerId) => playerId != null).length
    if (selectedCount === 0) return

    const suggestedName = sourceLabel.trim() || `${side === "home" ? "Home" : "Away"} Team`
    const rawName = window.prompt("Save draft team as", suggestedName)
    const name = rawName?.trim()
    if (!name) return

    setSavedTeams((current) => {
      const existing = current.find((team) => team.name.toLowerCase() === name.toLowerCase())
      const nextPreset: SavedDraftTeamPreset = {
        id: existing?.id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        label: sourceLabel.trim() || name,
        mode: matchupMode,
        slots: [...sourceSlots],
        captainId: sourceCaptainId,
        updatedAt: new Date().toISOString(),
      }

      const next = existing
        ? current.map((team) => (team.id === existing.id ? nextPreset : team))
        : [nextPreset, ...current]

      return [...next].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    })
  }

  const loadSavedTeamToSide = (side: "home" | "away", teamId: string) => {
    const preset = savedTeams.find((team) => team.id === teamId)
    if (!preset) return
    const nextSlots = resizeSlots(preset.slots, slotLabels.length)

    if (side === "home") {
      setHomeLabel(preset.label)
      setHomeAvatarDataUrl(null)
      setHomeSlots(nextSlots)
      setCaptainSelections((current) => ({ ...current, home: preset.captainId }))
      return
    }

    setAwayLabel(preset.label)
    setAwayAvatarDataUrl(null)
    setAwaySlots(nextSlots)
    setCaptainSelections((current) => ({ ...current, away: preset.captainId }))
  }

  const deleteSavedTeam = (teamId: string) => {
    const preset = savedTeams.find((team) => team.id === teamId)
    if (!preset) return
    if (!window.confirm(`Delete saved team "${preset.name}"?`)) return
    setSavedTeams((current) => current.filter((team) => team.id !== teamId))
  }

  return (
      <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/fantasy"
          onClick={() => setIsBackPending(true)}
          aria-label="Back to Fantasy Dashboard"
          title="Back to Fantasy Dashboard"
          className="inline-grid h-9 w-10 place-items-center rounded-md border border-nrl-border bg-nrl-panel text-lg font-bold leading-none text-nrl-muted transition-colors hover:border-nrl-accent/40 hover:text-nrl-accent"
        >
          {isBackPending ? (
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-nrl-accent/25 border-t-nrl-accent" />
          ) : (
            <span aria-hidden="true">←</span>
          )}
        </Link>
      </div>

      <section className="rounded-xl border border-nrl-border bg-nrl-panel p-3 md:p-4">
        <div className="mb-3 flex flex-col gap-3 xl:mb-4 xl:flex-row xl:items-center xl:justify-between xl:gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-[11px] font-bold uppercase tracking-wide text-nrl-accent xl:text-xs xl:leading-none">Draft / H2H Projection and Odds</div>
            <div className="inline-flex rounded-full border border-nrl-border bg-[#20284a] p-1">
              {([
                ["draft", "Draft"],
                ["h2h", "H2H"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => {
                    const nextSlotLabels = slotLabelsForMode(value)
                    setMatchupMode(value)
                    setHomeSlots((current) => resizeSlots(current, nextSlotLabels.length))
                    setAwaySlots((current) => resizeSlots(current, nextSlotLabels.length))
                  }}
                  className={`rounded-full px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] transition-colors md:px-3 md:text-[10px] md:tracking-[0.14em] ${
                    matchupMode === value
                      ? "bg-[linear-gradient(135deg,rgba(34,197,94,0.18),rgba(168,85,247,0.22))] text-nrl-text"
                      : "text-nrl-muted hover:text-nrl-text"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {locked ? (
              <BillingPageLink
                className="rounded-full border border-[rgba(0,245,138,0.28)] bg-[linear-gradient(135deg,rgba(91,61,173,0.28),rgba(12,93,74,0.24))] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.12em] text-white transition-colors hover:border-nrl-accent md:px-3 md:text-[10px] md:tracking-[0.16em]"
              >
                Pro $5/month
              </BillingPageLink>
            ) : null}
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[136px] flex-col md:min-w-[160px]">
              <select
                value={round}
                onChange={(event) => setRound(event.target.value)}
                className="rounded-md border border-nrl-border bg-nrl-panel-2 px-2.5 py-1.5 text-[13px] text-nrl-text outline-none focus:border-nrl-accent md:px-3 md:py-2 md:text-sm"
              >
                {roundOptions.map((option) => (
                  <option key={option} value={option}>
                    Round {option}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={() => {
                setHomeSlots(buildEmptySlots(slotLabels.length))
                setAwaySlots(buildEmptySlots(slotLabels.length))
                setHomeAvatarDataUrl(null)
                setAwayAvatarDataUrl(null)
                setCaptainSelections({ home: null, away: null })
              }}
              className="rounded-md border border-nrl-border bg-nrl-panel-2 px-2.5 py-1.5 text-[13px] font-semibold text-nrl-muted transition-colors hover:border-nrl-accent hover:text-nrl-text md:px-3 md:py-2 md:text-sm"
            >
              Clear
            </button>
          </div>
        </div>

        <DraftScreenshotAutofillPanel
          screenshots={draftScreenshots}
          uploadingSlot={draftScreenshotUploadingSlot}
          isSubmitting={isDraftScreenshotSubmitting}
          error={draftScreenshotError}
          status={draftScreenshotStatus}
          locked={locked}
          onScreenshotChange={(slot, files) => {
            void handleDraftScreenshotChange(slot, files)
          }}
          onSubmit={() => {
            void handleRunDraftScreenshotAutofill()
          }}
          onClear={handleClearDraftScreenshots}
        />

        <EditableMatchupBoard
          matchupMode={matchupMode}
          slotLabels={slotLabels}
          blurValues={locked}
          homeLabel={homeLabel}
          awayLabel={awayLabel}
          homeAvatarDataUrl={homeAvatarDataUrl}
          awayAvatarDataUrl={awayAvatarDataUrl}
          onHomeLabelChange={setHomeLabel}
          onAwayLabelChange={setAwayLabel}
          homeSlots={homeSlots}
          awaySlots={awaySlots}
          captainSelections={effectiveCaptainSelections}
          onCaptainSelectionChange={(teamId, captainId) =>
            setCaptainSelections((current) => ({ ...current, [teamId]: captainId }))
          }
          onHomeSlotChange={(slotIndex, playerId) =>
            setHomeSlots((current) => current.map((value, index) => (index === slotIndex ? playerId : value)))
          }
          onAwaySlotChange={(slotIndex, playerId) =>
            setAwaySlots((current) => current.map((value, index) => (index === slotIndex ? playerId : value)))
          }
          fantasyPlayersById={fantasyPlayersById}
          playerImages={playerImages}
          playerPoolById={playerPoolById}
          optionLabelById={optionLabelById}
          playerIdByOptionLabel={playerIdByOptionLabel}
          homeSlotOptions={homeSlotOptions}
          awaySlotOptions={awaySlotOptions}
          homePrice={homePrice}
          awayPrice={awayPrice}
          savedTeams={savedTeams}
          onLoadSavedTeamToSide={loadSavedTeamToSide}
          onSaveSideAsTeam={saveSideAsTeam}
          onDeleteSavedTeam={deleteSavedTeam}
        />

      </section>
    </div>
  )
}
