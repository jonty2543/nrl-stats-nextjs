import { singleAxisHeatColor } from "@/lib/data/heat-colors";

// Pure geometry for the quadrant / single-axis scatter used by most Plots
// views (components/charts/defence-scatter.tsx). The page chart and the
// server-side PNG renderer both draw from buildScatterLayout.

export interface TeamQuadrantPoint {
  id: string;
  team: string;
  year: string;
  roundLabel: string;
  opponent: string | null;
  games: number;
  xValue: number;
  yValue: number;
  detail: string;
}

export interface QuadrantLabels {
  topLeft: [string, string];
  topRight: [string, string];
  bottomLeft: [string, string];
  bottomRight: [string, string];
}

export const DESKTOP_LAYOUT = {
  width: 900,
  height: 580,
  margin: { top: 54, right: 34, bottom: 128, left: 82 },
} as const;
export const MOBILE_LAYOUT = {
  width: 700,
  height: 820,
  margin: { top: 72, right: 28, bottom: 148, left: 112 },
} as const;
export const ZOOM_LEVELS = [1, 1.35, 1.75, 2.25, 3] as const;

export interface PlotDragState {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startXDomain: [number, number];
  startYDomain: [number, number];
  viewBoxScaleX: number;
  viewBoxScaleY: number;
}

export interface PointGroup {
  key: string;
  points: TeamQuadrantPoint[];
  xValue: number;
  yValue: number;
  stackIndex?: number;
  stackSize?: number;
}

export function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
}

export function normalise(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

const TEAM_LOGO_ALIASES: Record<string, string[]> = {
  "sea eagles": ["manly sea eagles", "manly warringah sea eagles"],
  "wm seagulls": ["wynnum manly seagulls", "wynnum manly"],
  bulldogs: ["canterbury bulldogs", "canterbury bankstown bulldogs"],
  eels: ["parramatta eels"],
  panthers: ["penrith panthers"],
  rabbitohs: ["south sydney rabbitohs"],
  dragons: ["st george illawarra dragons", "st george dragons"],
  roosters: ["sydney roosters", "eastern suburbs roosters"],
  warriors: ["new zealand warriors"],
  tigers: ["wests tigers"],
  dolphins: ["the dolphins"],
};

export function formatRoundLabel(value: string): string {
  const label = value.trim();
  return /^\d+$/.test(label) ? `Rd${label}` : label;
}

export function logoFor(team: string, logos: Record<string, string>): string | null {
  const key = normalise(team);
  const direct = logos[team] ?? logos[key] ?? logos[team.toLowerCase()];
  if (direct) return direct;

  for (const alias of TEAM_LOGO_ALIASES[key] ?? []) {
    const logo = logos[alias] ?? logos[normalise(alias)];
    if (logo) return logo;
  }

  return Object.entries(logos).find(([logoKey]) => normalise(logoKey).includes(key))?.[1] ?? null;
}

function ticks(min: number, max: number, count = 5): number[] {
  return Array.from({ length: count }, (_, index) => min + ((max - min) * index) / (count - 1));
}

function integerTicks(min: number, max: number, count: number): number[] {
  const start = Math.ceil(min);
  const end = Math.floor(max);
  if (end <= start) return [Math.round((min + max) / 2)];
  const tickCount = Math.min(count, end - start + 1);
  return [...new Set(ticks(start, end, tickCount).map(Math.round))];
}

function preferredTicks(min: number, max: number, count = 5): number[] {
  const integerCount = Math.floor(max) - Math.ceil(min) + 1;
  return integerCount >= 3 ? integerTicks(min, max, count) : ticks(min, max, count);
}

function dataPadding(values: number[], flatFallback: number): number {
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const range = maximum - minimum;
  return range > 0 ? range * 0.1 : Math.max(Math.abs(minimum) * 0.1, flatFallback);
}

function paddedMinimum(values: number[], padding: number): number {
  const minimum = Math.min(...values);
  return minimum < 0 ? minimum - padding : Math.max(0, minimum - padding);
}

function groupNearbyPoints(
  points: TeamQuadrantPoint[],
  xScale: (value: number) => number,
  yScale: (value: number) => number,
  overlapDistance: number
): PointGroup[] {
  const visited = new Set<number>();
  const groups: PointGroup[] = [];

  points.forEach((point, pointIndex) => {
    if (visited.has(pointIndex)) return;
    const indexes = [pointIndex];
    visited.add(pointIndex);

    for (let cursor = 0; cursor < indexes.length; cursor += 1) {
      const current = points[indexes[cursor]];
      const currentX = xScale(current.xValue);
      const currentY = yScale(current.yValue);
      points.forEach((candidate, candidateIndex) => {
        if (visited.has(candidateIndex)) return;
        const distance = Math.hypot(xScale(candidate.xValue) - currentX, yScale(candidate.yValue) - currentY);
        if (distance <= overlapDistance) {
          visited.add(candidateIndex);
          indexes.push(candidateIndex);
        }
      });
    }

    const groupedPoints = indexes.map((index) => points[index]);
    groups.push({
      key: groupedPoints.map((groupedPoint) => groupedPoint.id).sort().join("|"),
      points: groupedPoints,
      xValue: mean(groupedPoints.map((groupedPoint) => groupedPoint.xValue)),
      yValue: mean(groupedPoints.map((groupedPoint) => groupedPoint.yValue)),
    });
  });

  return groups;
}

function stackNearbyPoints(
  points: TeamQuadrantPoint[],
  xScale: (value: number) => number,
  overlapDistance: number
): PointGroup[] {
  const stacks: Array<{ anchorX: number; anchorValue: number; points: TeamQuadrantPoint[] }> = [];
  const sortedPoints = [...points].sort((left, right) => xScale(left.xValue) - xScale(right.xValue));

  for (const point of sortedPoints) {
    const pointX = xScale(point.xValue);
    const closestStack = stacks
      .map((stack) => ({ stack, distance: Math.abs(pointX - stack.anchorX) }))
      .filter(({ distance }) => distance <= overlapDistance)
      .sort((left, right) => left.distance - right.distance)[0]?.stack;

    if (closestStack) {
      closestStack.points.push(point);
    } else {
      stacks.push({ anchorX: pointX, anchorValue: point.xValue, points: [point] });
    }
  }

  return stacks.flatMap(({ anchorValue: stackXValue, points: stack }) => {
    const orderedStack = [...stack].sort((left, right) => right.xValue - left.xValue || left.team.localeCompare(right.team));
    const stackSize = orderedStack.length;
    return orderedStack.map((point, stackIndex): PointGroup => ({
      key: point.id,
      points: [point],
      xValue: stackXValue,
      yValue: 0,
      stackIndex,
      stackSize,
    }));
  });
}

export function zoomDomain(domain: [number, number], center: number, zoom: number): [number, number] {
  if (zoom <= 1) return domain;
  const width = (domain[1] - domain[0]) / zoom;
  const minimum = Math.min(Math.max(center - width / 2, domain[0]), domain[1] - width);
  return [minimum, minimum + width];
}


/**
 * Inputs that shape the scatter geometry: the subset of the chart's props the
 * layout depends on.
 */
export interface TeamQuadrantScatterProps {
  points: TeamQuadrantPoint[];
  teamLogos: Record<string, string>;
  ariaLabel: string;
  xAxisLabel: string;
  yAxisLabel: string;
  xMetricLabel: string;
  yMetricLabel: string;
  xValueSuffix?: string;
  yValueSuffix?: string;
  xValueDecimals?: number;
  yValueDecimals?: number;
  xHigherIsBetter: boolean;
  yHigherIsBetter?: boolean;
  quadrants: QuadrantLabels;
  minXPadding?: number;
  minYPadding?: number;
  useLogos?: boolean;
  emptyMessage?: string;
  pointImages?: Record<string, string>;
  searchEntityLabel?: "players" | "teams";
  colorByQuadrant?: boolean;
  uniformPointColor?: boolean;
  comparisonLine?: boolean;
  comparisonHigherIsBetter?: boolean;
  rSquared?: number | null;
  singleAxis?: boolean;
  showQuadrantLabels?: boolean;
}

export interface ScatterLayoutOptions {
  xHigherIsBetter: boolean;
  yHigherIsBetter?: boolean;
  minXPadding?: number;
  minYPadding?: number;
  useLogos?: boolean;
  pointImages?: Record<string, string>;
  teamLogos: Record<string, string>;
  colorByQuadrant?: boolean;
  uniformPointColor?: boolean;
  comparisonLine?: boolean;
  comparisonHigherIsBetter?: boolean;
  singleAxis?: boolean;
}

export interface ScatterView {
  isMobile: boolean;
  zoom: number;
  panX: number;
  panY: number;
  selectedPointId: string | null;
}

export const SCATTER_HEAT_LOW = "#ff5364";
export const SCATTER_HEAT_MID = "#f6c445";
export const SCATTER_HEAT_HIGH = "#10f08b";
export const SCATTER_MEAN_LINE = "#7890c8";
export const SCATTER_COMPARISON_LINE = "#a7b0cd";

export type ScatterDomains = NonNullable<ReturnType<typeof scatterDomains>>;

/** Data domains and means (zoom level 1). Null when there are no points. */
export function scatterDomains(points: TeamQuadrantPoint[], { comparisonLine = false, minXPadding = 1, minYPadding = 1, singleAxis = false }: ScatterLayoutOptions) {
  if (points.length === 0) return null;
  const xValues = points.map((point) => point.xValue);
  const yValues = singleAxis ? points.map(() => 0) : points.map((point) => point.yValue);
  const xMean = mean(xValues);
  const yMean = mean(yValues);
  const xPadding = dataPadding(xValues, minXPadding);
  const yPadding = dataPadding(yValues, minYPadding);
  if (comparisonLine) {
    const combined = [...xValues, ...yValues];
    const padding = dataPadding(combined, Math.max(minXPadding, minYPadding));
    const domain = [paddedMinimum(combined, padding), Math.max(...combined) + padding] as [number, number];
    return { xMean, yMean, xDomain: domain, yDomain: domain };
  }
  return {
    xMean,
    yMean,
    xDomain: [paddedMinimum(xValues, xPadding), Math.max(...xValues) + xPadding] as [number, number],
    yDomain: singleAxis
      ? [-1, 1] as [number, number]
      : [paddedMinimum(yValues, yPadding), Math.max(...yValues) + yPadding] as [number, number],
  };
}

/**
 * Full scatter geometry for one view (device size, zoom, pan). Shared by the
 * Plots page chart and the /api/chart PNG renderer.
 */
export function buildScatterLayout(points: TeamQuadrantPoint[], options: ScatterLayoutOptions, chart: ScatterDomains, view: ScatterView) {
  const { xHigherIsBetter, useLogos = true, pointImages, singleAxis = false } = options;
  const { isMobile, zoom, panX, panY, selectedPointId } = view;
  const layout = isMobile ? MOBILE_LAYOUT : DESKTOP_LAYOUT;
  const { width, margin } = layout;
  const pointOverflow = isMobile ? 31 : 23;
  const plotWidth = width - margin.left - margin.right;
  const xPlotLeft = singleAxis ? margin.right : margin.left;
  const xPlotWidth = singleAxis ? width - margin.right * 2 : plotWidth;
  const xScaleLeft = singleAxis ? xPlotLeft + pointOverflow : xPlotLeft;
  const xScaleWidth = singleAxis ? xPlotWidth - pointOverflow * 2 : xPlotWidth;
  const xDomain = zoomDomain(chart.xDomain, chart.xMean + panX, zoom);
  const yDomain = singleAxis ? chart.yDomain : zoomDomain(chart.yDomain, chart.yMean + panY, zoom);
  const xTicks = singleAxis ? integerTicks(xDomain[0], xDomain[1], isMobile ? 2 : 3) : preferredTicks(xDomain[0], xDomain[1]);
  const yTicks = singleAxis ? [] : preferredTicks(yDomain[0], yDomain[1]);
  const xScale = (value: number) => {
    const rawRatio = (value - xDomain[0]) / (xDomain[1] - xDomain[0]);
    const ratio = singleAxis ? Math.max(0, Math.min(1, rawRatio)) : rawRatio;
    return xScaleLeft + (xHigherIsBetter ? ratio : 1 - ratio) * xScaleWidth;
  };
  const showTeamLogos = useLogos && points.length <= 28;
  const usesLargeMarkers = Boolean(pointImages) || showTeamLogos;
  const singleAxisGroups = singleAxis
    ? stackNearbyPoints(points, xScale, usesLargeMarkers ? isMobile ? 56 : 38 : isMobile ? 18 : 10)
    : [];
  const singleAxisGroupXs = singleAxisGroups.map((group) => xScale(group.xValue));
  const leftEdgeStackX = Math.min(...singleAxisGroupXs);
  const rightEdgeStackX = Math.max(...singleAxisGroupXs);
  const maxStackSize = Math.max(1, ...singleAxisGroups.map((group) => group.stackSize ?? 1));
  const singleAxisMaximumPlotHeight = layout.height - margin.top - margin.bottom;
  const stackPadding = usesLargeMarkers ? isMobile ? 34 : 24 : isMobile ? 16 : 12;
  const maximumStackGap = usesLargeMarkers ? isMobile ? 50 : 36 : isMobile ? 11 : 8;
  const densestStackGap = maxStackSize > 1
    ? Math.min(maximumStackGap, (singleAxisMaximumPlotHeight - stackPadding * 2) / (maxStackSize - 1))
    : 0;
  const compactPointRadius = Math.max(isMobile ? 2.75 : 2.25, Math.min(isMobile ? 5 : 3.75, densestStackGap * 0.38));
  const singleAxisPlotHeight = stackPadding * 2 + (maxStackSize - 1) * densestStackGap;
  const plotHeight = singleAxis
    ? singleAxisPlotHeight
    : layout.height - margin.top - margin.bottom;
  const height = margin.top + plotHeight + margin.bottom;
  const singleAxisHeatBarY = margin.top + plotHeight + (isMobile ? 20 : 16);
  const singleAxisHeatBarHeight = isMobile ? 14 : 10;
  const singleAxisHeatBarX = xPlotLeft;
  const singleAxisHeatBarWidth = xPlotWidth;
  const yScale = (value: number) => margin.top + ((yDomain[1] - value) / (yDomain[1] - yDomain[0])) * plotHeight;
  const selectedPoint = points.find((point) => point.id === selectedPointId) ?? null;
  const pointGroups: PointGroup[] = singleAxis
    ? singleAxisGroups
    : selectedPoint
      ? [
          ...groupNearbyPoints(points.filter((point) => point.id !== selectedPoint.id), xScale, yScale, usesLargeMarkers ? isMobile ? 24 : 17 : isMobile ? 8 : 5.5),
          { key: selectedPoint.id, points: [selectedPoint], xValue: selectedPoint.xValue, yValue: selectedPoint.yValue },
        ]
      : groupNearbyPoints(points, xScale, yScale, usesLargeMarkers ? isMobile ? 24 : 17 : isMobile ? 8 : 5.5);
  const stackGapFor = (group: PointGroup) => {
    const stackSize = group.stackSize ?? 1;
    return stackSize > 1
      ? Math.min(maximumStackGap, (singleAxisPlotHeight - stackPadding * 2) / (stackSize - 1))
      : 0;
  };
  const groupY = (group: PointGroup) => {
    if (!singleAxis) return yScale(group.yValue);
    const stackSize = group.stackSize ?? 1;
    const stackIndex = group.stackIndex ?? 0;
    return margin.top + singleAxisPlotHeight - stackPadding - ((stackSize - 1 - stackIndex) * stackGapFor(group));
  };
  return {
    isMobile,
    width,
    height,
    margin,
    pointOverflow,
    plotWidth,
    plotHeight,
    xPlotLeft,
    xPlotWidth,
    xScaleWidth,
    xDomain,
    yDomain,
    xTicks,
    yTicks,
    xScale,
    yScale,
    showTeamLogos,
    leftEdgeStackX,
    rightEdgeStackX,
    compactPointRadius,
    singleAxisHeatBarX,
    singleAxisHeatBarY,
    singleAxisHeatBarWidth,
    singleAxisHeatBarHeight,
    pointGroups,
    stackGapFor,
    groupY,
  };
}

export type ScatterLayout = ReturnType<typeof buildScatterLayout>;

/** Colour, marker image and radius of one point group (same rules as the page). */
export function scatterPointStyle(
  group: PointGroup,
  layout: ScatterLayout,
  chart: ScatterDomains,
  options: ScatterLayoutOptions,
  state: { active: boolean; failedImageUrls?: ReadonlySet<string> },
) {
  const { xHigherIsBetter, yHigherIsBetter = true, pointImages, teamLogos, colorByQuadrant = true, uniformPointColor = false, comparisonLine = false, comparisonHigherIsBetter = true, singleAxis = false } = options;
  const { isMobile } = layout;
  const { active } = state;
  const point = group.points[0];
  const x = layout.xScale(group.xValue);
  const y = layout.groupY(group);
  const isRight = xHigherIsBetter ? group.xValue >= chart.xMean : group.xValue <= chart.xMean;
  const isTop = yHigherIsBetter ? group.yValue >= chart.yMean : group.yValue <= chart.yMean;
  const heatRatio = (x - layout.singleAxisHeatBarX) / layout.singleAxisHeatBarWidth;
  const pointColor = uniformPointColor
    ? "#4f9cff"
    : singleAxis
    ? singleAxisHeatColor(heatRatio)
    : comparisonLine
    ? (group.yValue >= group.xValue) === comparisonHigherIsBetter ? "#10f08b" : "#ff5364"
    : colorByQuadrant
      ? isTop && isRight ? "#10f08b" : !isTop && !isRight ? "#ff5364" : "#4f9cff"
      : "#79dbe3";
  const isGroup = group.points.length > 1;
  const candidateImageUrl = isGroup ? null : pointImages?.[point.id] ?? (layout.showTeamLogos ? logoFor(point.team, teamLogos) : null);
  const imageUrl = candidateImageUrl && !state.failedImageUrls?.has(candidateImageUrl) ? candidateImageUrl : null;
  const isPlayerPoint = Boolean(pointImages) && !isGroup;
  const isHorizontalEdge = singleAxis && (Math.abs(x - layout.leftEdgeStackX) < 0.5 || Math.abs(x - layout.rightEdgeStackX) < 0.5);
  const pointStackGap = singleAxis ? layout.stackGapFor(group) : 0;
  const radius = imageUrl || isPlayerPoint
    ? isMobile ? active ? 29 : 24 : active ? 20 : 17
    : isGroup
      ? isMobile ? active ? 15 : 11 : active ? 11 : 8
      : singleAxis
        ? layout.compactPointRadius
        : isMobile ? active ? 7 : 4.5 : active ? 6 : 4;
  const hitRadius = isHorizontalEdge
    ? Math.max(radius, isMobile ? 13 : 9)
    : singleAxis
      ? Math.max(radius, Math.min(pointStackGap * 0.48, isMobile ? 7 : 5))
      : Math.max(radius, isMobile ? 11 : 7);
  return { point, x, y, pointColor, isGroup, imageUrl, isPlayerPoint, radius, hitRadius };
}

export function formatTick(value: number, decimals: number): string {
  return value.toFixed(Number.isInteger(value) ? 0 : decimals);
}
