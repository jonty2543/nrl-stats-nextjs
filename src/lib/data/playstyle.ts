import type { PlayerStatsTableAggregateRow } from "./stats-table-cache-types";

export const PLAYSTYLE_STATS = [
  { key: "All Run Metres", label: "RM" },
  { key: "Tackles Made", label: "TCK" },
  { key: "Tackle Breaks", label: "TB" },
  { key: "Offloads", label: "OFF" },
  { key: "Tries", label: "T" },
  { key: "Try Assists", label: "TA" },
  { key: "Kicking Metres", label: "KM" },
  { key: "Post Contact Metres", label: "PCM" },
  { key: "Line Breaks", label: "LB" },
  { key: "Line Break Assists", label: "LBA" },
  { key: "Receipts", label: "REC" },
  { key: "Passes", label: "PAS" },
  { key: "All Runs", label: "RUN" },
  { key: "Fantasy", label: "FP" },
] as const;

export const DEFAULT_PLAYSTYLE_STATS: string[] = PLAYSTYLE_STATS.slice(0, 7).map((stat) => stat.key);

export function rawPlaystyleProfile(row: PlayerStatsTableAggregateRow, stats: string[]): number[] {
  return stats.map((stat) => {
    const value = row.averages[stat];
    return value != null && Number.isFinite(value) ? value : 0;
  });
}

export function buildPositionBenchmarks(rows: PlayerStatsTableAggregateRow[], positions: (string | null)[], stats: string[]) {
  return [...new Set(positions)].map((position) => {
    const peers = rows.filter((row) => row.position === position);
    return {
      position,
      count: peers.length,
      values: stats.map((stat) => {
        const values = peers.flatMap((row) => {
          const value = row.averages[stat];
          return value != null && Number.isFinite(value) ? [value] : [];
        });
        return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
      }),
    };
  });
}

/** Season benchmark: highest raw average with at least five games. */
export function playstyleAxisMaximum(rows: PlayerStatsTableAggregateRow[], stat: string): number {
  const values = rows.flatMap((row) => {
    const value = row.averages[stat];
    return row.games >= 5 && value != null && Number.isFinite(value) ? [value] : [];
  });
  return Math.max(0, ...values) || 1;
}

/** Midrank percentiles keep tied values identical, including zero-heavy stats. */
export function percentile(value: number | null | undefined, values: number[]): number {
  if (value == null || !Number.isFinite(value) || !values.length) return 0;
  const below = values.filter((other) => other < value).length;
  const equal = values.filter((other) => other === value).length;
  return ((below + equal / 2) / values.length) * 100;
}

export function buildPlaystyleProfiles(rows: PlayerStatsTableAggregateRow[], stats: string[]) {
  const distributions = stats.map((stat) => rows.flatMap((row) => {
    const value = row.averages[stat];
    return value != null && Number.isFinite(value) ? [value] : [];
  }));
  return new Map(rows.map((row) => [row.key, stats.map((stat, index) => percentile(row.averages[stat], distributions[index]))]));
}

/** A score of 100 means identical percentile profiles; 0 is opposite extremes. */
export function playstyleSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  return Math.max(0, 100 - Math.sqrt(a.reduce((sum, value, index) => sum + (value - b[index]) ** 2, 0) / a.length));
}

export function averageProfile(profiles: number[][], axes: number): number[] {
  return Array.from({ length: axes }, (_, index) => profiles.length
    ? profiles.reduce((sum, profile) => sum + profile[index], 0) / profiles.length
    : 0);
}
