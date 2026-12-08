import { auth } from "@clerk/nextjs/server";
import Link from "next/link";
import { ArrowIcon } from "@/components/site/ui";
import { notFound } from "next/navigation";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";
import { isAccessibleSeason } from "@/lib/access/season-access";
import { playerSlug as toPlayerSlug } from "@/lib/data/player-slug";
import type { PlayerStat } from "@/lib/data/types";
import {
  fetchAvailableYears,
  fetchMatches,
  fetchPlayerImagesForPlayer,
  fetchTeamLogos,
  fetchPlayerStatsForPlayerName,
  fetchTeammateLookupRows,
  type PlayerImageRecord,
} from "@/lib/supabase/queries";
import { ImageWithFallback } from "@/components/ui/image-with-fallback";
import { StatsPlayerProfile } from "@/components/views/stats-player-profile";
import { profileGameKey, type ProfileGame } from "@/lib/data/profile-game";
import { fantasyPlayerSlug } from "@/lib/fantasy/player-slug";
import { normaliseTeamKey } from "@/lib/draw/load-draw-2026";
import type { Match } from "@/lib/data/types";
import "@/components/views/stats-player-profile.css";

export const dynamic = "force-dynamic";

interface PlayerGameLogPageProps {
  params: Promise<{
    playerSlug: string;
  }>;
  searchParams?: Promise<{
    competition?: string;
  }>;
}

function profileGames(rows: PlayerStat[], matches: Match[], logos: Record<string, string>): Record<string, ProfileGame> {
  const matchByTeamRound = new Map<string, Match>();
  for (const match of matches) {
    matchByTeamRound.set(`${match.Year}|${match.Round}|${normaliseTeamKey(match.Home)}`, match);
    matchByTeamRound.set(`${match.Year}|${match.Round}|${normaliseTeamKey(match.Away)}`, match);
  }
  const logoFor = (team: string | null) => (team ? logos[normaliseTeamKey(team)] ?? logos[team] ?? null : null);
  const games: Record<string, ProfileGame> = {};
  for (const row of rows) {
    const match = matchByTeamRound.get(`${row.Year}|${row.Round}|${normaliseTeamKey(row.Team)}`);
    let result: string | null = null;
    if (match) {
      const isHome = normaliseTeamKey(match.Home) === normaliseTeamKey(row.Team);
      const own = isHome ? match.Home_Score : match.Away_Score;
      const other = isHome ? match.Away_Score : match.Home_Score;
      result = `${own > other ? "W" : own < other ? "L" : "D"} ${own}-${other}`;
    }
    games[profileGameKey(row)] = { date: match?.Date ?? null, result, opponentLogo: logoFor(row.Opponent) };
  }
  return games;
}

function latestTeam(rows: PlayerStat[]): string | null {
  return rows[0]?.Team ?? null;
}

function latestPosition(rows: PlayerStat[]): string | null {
  return rows[0]?.Position ?? null;
}

function playerImageSources(playerName: string, team: string | null, playerImages: PlayerImageRecord[]): string[] {
  const normalise = (value: string | null | undefined) =>
    String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const target = normalise(playerName);
  const teamKey = normalise(team);
  const row = playerImages
    .filter((image) => normalise(image.player) === target)
    .sort((a, b) => {
      const aTeamMatch = teamKey && normalise(a.team) === teamKey;
      const bTeamMatch = teamKey && normalise(b.team) === teamKey;
      if (aTeamMatch !== bTeamMatch) return aTeamMatch ? -1 : 1;
      return (b.last_seen_match_date ?? "").localeCompare(a.last_seen_match_date ?? "");
    })[0];

  return row ? [row.body_image, row.head_image].filter((source): source is string => Boolean(source)) : [];
}

function playerNameFromSlug(slug: string): string {
  return slug
    .replace(/-/g, " ")
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

export default async function PlayerGameLogPage({ params, searchParams }: PlayerGameLogPageProps) {
  const [{ playerSlug }, resolvedSearchParams, { userId }] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<{ competition?: string }>({}),
    auth(),
  ]);
  const decodedSlug = decodeURIComponent(playerSlug);
  let competition: "nrl" | "cup" | "international" | "origin" =
    resolvedSearchParams.competition === "cup" || resolvedSearchParams.competition === "international" || resolvedSearchParams.competition === "origin"
      ? resolvedSearchParams.competition
      : "nrl";
  const canAccessLoginSeason = Boolean(userId);
  const [canBypassPlotGate, initialAvailableYears] = await Promise.all([
    getServerProPlotAccess(userId),
    fetchAvailableYears(competition),
  ]);
  if (competition !== "nrl" && !canBypassPlotGate) {
    notFound();
  }

  let availableYears = initialAvailableYears;
  let accessibleYears = availableYears.filter((year) =>
    isAccessibleSeason(year, canAccessLoginSeason, "stats", canBypassPlotGate)
  );
  let yearPool = accessibleYears.length > 0 ? accessibleYears : availableYears.slice(0, 1);
  let playerName = playerNameFromSlug(decodedSlug);
  let [rows, playerImages] = await Promise.all([
    fetchPlayerStatsForPlayerName(playerName, yearPool, competition),
    fetchPlayerImagesForPlayer(playerName, competition),
  ]);

  if (rows.length === 0 && competition === "nrl") {
    const lookupName = Array.from(new Set((await fetchTeammateLookupRows(yearPool)).map((row) => row.Name))).find(
      (name) => toPlayerSlug(name) === decodedSlug
    );
    if (lookupName && lookupName !== playerName) {
      playerName = lookupName;
      [rows, playerImages] = await Promise.all([
        fetchPlayerStatsForPlayerName(playerName, yearPool, competition),
        fetchPlayerImagesForPlayer(playerName, competition),
      ]);
    }
  }

  if (rows.length === 0 && canBypassPlotGate && competition === "nrl") {
    competition = "cup";
    availableYears = await fetchAvailableYears(competition);
    accessibleYears = availableYears.filter((year) =>
      isAccessibleSeason(year, canAccessLoginSeason, "stats", canBypassPlotGate)
    );
    yearPool = accessibleYears.length > 0 ? accessibleYears : availableYears.slice(0, 1);
    playerName = playerNameFromSlug(decodedSlug);
    [rows, playerImages] = await Promise.all([
      fetchPlayerStatsForPlayerName(playerName, yearPool, competition),
      fetchPlayerImagesForPlayer(playerName, competition),
    ]);
  }

  if (rows.length === 0 || yearPool.length === 0) {
    notFound();
  }

  rows.sort(
    (a, b) => b.Year.localeCompare(a.Year) || b.Round - a.Round
  );

  if (rows.length === 0) {
    notFound();
  }

  const team = latestTeam(rows);
  const position = latestPosition(rows);
  const imageSources = [...new Set([
    ...rows.flatMap((row) => [row.body_image, row.head_image]).filter((source): source is string => typeof source === "string" && source.length > 0),
    ...playerImageSources(playerName, team, playerImages),
  ])];
  const [teammateRows, matches, teamLogos] = await Promise.all([
    competition === "nrl" ? fetchTeammateLookupRows(yearPool) : Promise.resolve([]),
    competition === "nrl" ? fetchMatches(yearPool).catch(() => []) : Promise.resolve([]),
    fetchTeamLogos().catch(() => ({} as Record<string, string>)),
  ]);
  const seasons = [...new Set(rows.map((row) => row.Year))];

  return (
    <div>
      <div className="player-profile-back">
        <Link href="/stats" className="site-text-action">
          <ArrowIcon direction="left" /> Player stats
        </Link>
        {competition === "nrl" ? (
          <Link href={`/fantasy/player/${encodeURIComponent(fantasyPlayerSlug(playerName))}`} className="site-text-action">
            Fantasy profile <ArrowIcon />
          </Link>
        ) : null}
      </div>

      <section className="player-profile-hero">
        <div className="player-profile-photo">
          <ImageWithFallback
            sources={imageSources}
            alt={playerName}
            loading="eager"
            fetchPriority="high"
          />
        </div>
        <div className="min-w-0">
          <p className="player-profile-kicker">{[team, position, "Stats profile"].filter(Boolean).join(" · ")}</p>
          <h1>{playerName}</h1>
          <p className="player-profile-meta">
            {seasons.length > 1 ? `${seasons[seasons.length - 1]}–${seasons[0]}` : seasons[0]} · {rows.length} {rows.length === 1 ? "game" : "games"}
          </p>
        </div>
      </section>

      <StatsPlayerProfile rows={rows} games={profileGames(rows, matches, teamLogos)} playerName={playerName} teammateRows={teammateRows} />
    </div>
  );
}
