/** A self-contained match identity keeps shared URLs valid across rounds and seasons. */
export interface MatchRoute {
  year: number;
  competition: string;
  round: string;
  matchId: string;
}
const COMPETITIONS = ["nrl", "origin", "nswCup", "qldCup", "international", "pacificChampionship", "rlwc"];

export function matchHref(match: MatchRoute): string {
  return `/matches/${[match.year, match.competition, match.round, match.matchId].map((part) => encodeURIComponent(String(part))).join("~")}`;
}

export function parseMatchRoute(id: string): MatchRoute | null {
  // Route params can retain escaped separators in this Next version.
  let decoded: string;
  try { decoded = decodeURIComponent(id); } catch { return null; }
  const [year, competition, round, ...matchParts] = decoded.split("~");
  const matchId = matchParts.join("~");
  if (!/^(?:19|20)\d{2}$/.test(year ?? "") || !COMPETITIONS.includes(competition) || !round?.trim() || !matchId?.trim()) return null;
  return { year: Number(year), competition, round, matchId };
}
