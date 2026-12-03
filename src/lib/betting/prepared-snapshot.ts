import type { BettingOddsSnapshot } from "./types";
import type { BettingPageSummary, PlayerImageRecord } from "@/lib/supabase/queries";
import { selectBettingMatchContext } from "./page-context";

export interface PreparedBettingSnapshot {
  version: 1;
  preparedAt: string;
  odds: BettingOddsSnapshot;
  summary: BettingPageSummary;
  playerImages: PlayerImageRecord[];
  teamLogos: Record<string, string>;
}

const normalise = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function prepareBettingSnapshot(
  odds: BettingOddsSnapshot,
  summary: BettingPageSummary,
  playerImages: PlayerImageRecord[],
  teamLogos: Record<string, string>,
  preparedAt = new Date().toISOString(),
): PreparedBettingSnapshot {
  const dates = new Set([odds.h2h, odds.line, odds.margin, odds.total, odds.tryscorer].flatMap(
    (rows) => rows.map((row) => row.date)
  ));
  const players = new Set(odds.tryscorer.map((row) => normalise(row.result)));
  return {
    version: 1,
    preparedAt,
    odds,
    summary: {
      ...summary,
      games: summary.games.filter((game) => dates.has(game.matchDate)),
      tryscorerFormByPlayer: Object.fromEntries(Object.entries(summary.tryscorerFormByPlayer).filter(
        ([key, form]) => players.has(normalise(key)) || players.has(normalise(form.player))
      )),
      tryscorerLastFiveVsOpponentByMatch: selectBettingMatchContext(summary.tryscorerLastFiveVsOpponentByMatch, dates),
      tryscorerKickoffsByMatch: selectBettingMatchContext(summary.tryscorerKickoffsByMatch, dates),
      lineupPlayersByMatch: selectBettingMatchContext(summary.lineupPlayersByMatch, dates),
      teamLastFiveByMatch: selectBettingMatchContext(summary.teamLastFiveByMatch, dates),
    },
    playerImages: playerImages.filter((row) => players.has(normalise(row.player))),
    teamLogos,
  };
}

export function isPreparedBettingSnapshot(value: unknown): value is PreparedBettingSnapshot {
  if (!value || typeof value !== "object") return false;
  const data = value as PreparedBettingSnapshot;
  return data.version === 1 && Number.isFinite(Date.parse(data.preparedAt)) &&
    Boolean(data.odds && [data.odds.h2h, data.odds.line, data.odds.margin, data.odds.total, data.odds.tryscorer].every(Array.isArray)) &&
    Boolean(data.summary && Array.isArray(data.summary.games) && data.summary.lineupPlayersByMatch) &&
    Array.isArray(data.playerImages) && Boolean(data.teamLogos);
}

export function bettingSnapshotIsStale(preparedAt: string, sourceAt: string, now = Date.now()): boolean {
  const threshold = 30 * 60_000;
  return [preparedAt, sourceAt].some((date) => !Number.isFinite(Date.parse(date)) || now - Date.parse(date) > threshold);
}
