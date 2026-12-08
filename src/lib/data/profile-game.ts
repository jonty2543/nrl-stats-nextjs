import type { PlayerStat } from "@/lib/data/types";

/** Per-game details joined onto a player's stat rows for the stats profile. */
export interface ProfileGame {
  date: string | null;
  result: string | null;
  opponentLogo: string | null;
}

export function profileGameKey(row: Pick<PlayerStat, "Year" | "Round" | "Team">): string {
  return `${row.Year}|${row.Round}|${row.Team}`;
}
