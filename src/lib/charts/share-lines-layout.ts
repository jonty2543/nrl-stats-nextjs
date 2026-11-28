import { TEAM_SHARE_POSITION_GROUPS, type TeamShareMetric, type TeamShareSeries } from "@/lib/data/receipt-share";

// Pure layout for the "share by starting position" line chart
// (components/charts/receipt-share-lines.tsx), shared with /api/chart.

export const SHARE_LINE_COLORS = [
  "#10f08b", "#5cc8ff", "#ffcc4d", "#ff6b6b", "#b388ff", "#ff8bd1",
  "#4dd0a8", "#ff9f43", "#6c8cff", "#e8f05a", "#67d5e8", "#c084fc",
  "#fb7185", "#34d399", "#f59e0b", "#60a5fa", "#f472b6",
] as const;

export const SHARE_LINES_DESKTOP_LAYOUT = { width: 900, height: 475, margin: { top: 28, right: 30, bottom: 68, left: 72 } } as const;
export const SHARE_LINES_MOBILE_LAYOUT = { width: 700, height: 700, margin: { top: 36, right: 28, bottom: 96, left: 108 } } as const;

export function shareTeamColor(index: number): string {
  return SHARE_LINE_COLORS[index % SHARE_LINE_COLORS.length];
}

export function buildShareLinesScale(series: TeamShareSeries[], metric: TeamShareMetric) {
  const ranks = new Map<string, number>();
  for (const group of TEAM_SHARE_POSITION_GROUPS) {
    [...series]
      .sort((left, right) => right.values[group] - left.values[group])
      .forEach((team, index) => ranks.set(`${team.team}|${group}`, index + 1));
  }
  const maximum = Math.max(...series.flatMap((team) => TEAM_SHARE_POSITION_GROUPS.map((group) => team.values[group])), 0);
  const yMax = metric === "Receipts" ? 30 : Math.max(30, Math.ceil(maximum / 10) * 10);
  return { yMax, ticks: Array.from({ length: 6 }, (_, index) => (yMax / 5) * index), ranks };
}

export function shareLinesGeometry(layout: { width: number; height: number; margin: { top: number; right: number; bottom: number; left: number } }, yMax: number) {
  const { width, height, margin } = layout;
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = height - margin.top - margin.bottom;
  return {
    plotWidth,
    plotHeight,
    xScale: (index: number) => margin.left + (index / (TEAM_SHARE_POSITION_GROUPS.length - 1)) * plotWidth,
    yScale: (value: number) => margin.top + plotHeight - (Math.min(value, yMax) / yMax) * plotHeight,
  };
}
