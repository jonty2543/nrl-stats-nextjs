import type { PlayerImageRecord } from "@/lib/supabase/queries";

// Picks the best image record for a player; shared by the Stats views and the server routes.

function normalisePersonName(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

function parsePersonName(value: string): { first: string; last: string } {
  const parts = normalisePersonName(value).split(" ").filter(Boolean);
  if (parts.length === 0) return { first: "", last: "" };
  return { first: parts[0], last: parts[parts.length - 1] };
}

export function resolvePlayerImage(
  playerName: string,
  teamHint: string | null,
  rows: PlayerImageRecord[]
): PlayerImageRecord | null {
  if (!playerName) return null;
  const targetNorm = normalisePersonName(playerName);
  const targetParsed = parsePersonName(playerName);
  const teamNorm = teamHint ? normalisePersonName(teamHint) : "";

  const candidates = rows.filter((row) => {
    const rowName = row.player ?? "";
    if (!rowName) return false;
    const rowNorm = normalisePersonName(rowName);
    if (rowNorm === targetNorm) return true;
    const parsed = parsePersonName(rowName);
    return (
      parsed.last &&
      parsed.last === targetParsed.last &&
      parsed.first[0] &&
      parsed.first[0] === targetParsed.first[0]
    );
  });

  if (candidates.length === 0) return null;

  const sorted = [...candidates].sort((a, b) => {
    if (!teamNorm) {
      const aImg = Boolean(a.cached_body_image || a.cached_head_image || a.body_image || a.head_image);
      const bImg = Boolean(b.cached_body_image || b.cached_head_image || b.body_image || b.head_image);
      if (aImg !== bImg) return aImg ? -1 : 1;

      const aDate = a.last_seen_match_date ?? "";
      const bDate = b.last_seen_match_date ?? "";
      if (aDate !== bDate) return bDate.localeCompare(aDate);
    }

    const aTeamMatch = teamNorm && a.team ? normalisePersonName(a.team) === teamNorm : false;
    const bTeamMatch = teamNorm && b.team ? normalisePersonName(b.team) === teamNorm : false;
    if (aTeamMatch !== bTeamMatch) return aTeamMatch ? -1 : 1;

    const aHasBody = Boolean(a.cached_body_image || a.body_image);
    const bHasBody = Boolean(b.cached_body_image || b.body_image);
    if (aHasBody !== bHasBody) return aHasBody ? -1 : 1;

    const aImg = Boolean(a.cached_body_image || a.cached_head_image || a.body_image || a.head_image);
    const bImg = Boolean(b.cached_body_image || b.cached_head_image || b.body_image || b.head_image);
    if (aImg !== bImg) return aImg ? -1 : 1;

    const aDate = a.last_seen_match_date ?? "";
    const bDate = b.last_seen_match_date ?? "";
    return bDate.localeCompare(aDate);
  });

  return sorted[0] ?? null;
}


/** Keeps the cached copies when they exist; the originals are only a fallback for missing ones. */
export function slimPlayerImage(record: PlayerImageRecord | null): PlayerImageRecord | null {
  if (!record) return null;
  const hasCached = Boolean(record.cached_head_image || record.cached_body_image);
  return {
    ...record,
    head_image: hasCached ? null : record.head_image,
    body_image: hasCached ? null : record.body_image,
  };
}
