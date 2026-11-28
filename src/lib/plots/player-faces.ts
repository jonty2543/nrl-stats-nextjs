import { canonicalPlayerName } from "@/lib/data/player-attack";
import { normalisePlayerImageUrl } from "@/lib/data/player-images";
import type { PlayerImageRecord } from "@/lib/supabase/queries";

export function normalisePlayerFaceKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Latest head shot per player, keyed by normalised canonical name (used by the Plots page). */
export function buildPlayerFaceImages(rows: PlayerImageRecord[]): Record<string, string> {
  const faces: Record<string, string> = {};
  for (const row of [...rows].sort((left, right) => (right.last_seen_match_date ?? "").localeCompare(left.last_seen_match_date ?? ""))) {
    const key = normalisePlayerFaceKey(canonicalPlayerName(row.player));
    const source = row.cached_head_image ?? row.head_image ?? row.cached_body_image ?? row.body_image;
    if (key && source && !faces[key]) faces[key] = normalisePlayerImageUrl(source);
  }
  return faces;
}
