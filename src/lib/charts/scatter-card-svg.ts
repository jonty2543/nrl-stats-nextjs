import { readFileSync } from "node:fs";
import path from "node:path";
import {
  buildScatterLayout,
  formatTick,
  scatterDomains,
  scatterPointStyle,
  SCATTER_COMPARISON_LINE,
  SCATTER_HEAT_HIGH,
  SCATTER_HEAT_LOW,
  SCATTER_HEAT_MID,
  SCATTER_MEAN_LINE,
  type QuadrantLabels,
  type ScatterLayoutOptions,
  type TeamQuadrantPoint,
} from "./scatter-layout";
import { cardSvg, emptyChartSvg, escapeXml, fitViewBox, themes, type CardSize } from "./chart-card-svg";

// SVG version of components/charts/defence-scatter.tsx at its desktop (lg)
// size: same layout, colours, markers and labels, minus the interactive bits.

export interface ScatterChartProps extends ScatterLayoutOptions {
  points: TeamQuadrantPoint[];
  xAxisLabel: string;
  yAxisLabel: string;
  xValueSuffix?: string;
  yValueSuffix?: string;
  xValueDecimals?: number;
  yValueDecimals?: number;
  quadrants: QuadrantLabels;
  emptyMessage?: string;
  rSquared?: number | null;
  showQuadrantLabels?: boolean;
}

/** Page CSS sizes at lg: ticks text-[8px], axis titles text-[10px], quadrant labels text-[9px]. */
const TICK_SIZE = 8;
const AXIS_SIZE = 10;
const QUADRANT_SIZE = 9;

let silhouette: string | null = null;
function silhouetteDataUri(): string {
  silhouette ??= `data:image/svg+xml;base64,${readFileSync(path.join(process.cwd(), "public", "player-silhouette.svg")).toString("base64")}`;
  return silhouette;
}

const r = (value: number) => Math.round(value * 100) / 100;

export function renderScatterCardSvg({
  title,
  note,
  images,
  chartProps,
  ...size
}: CardSize & {
  title: string;
  note: string;
  /** Marker image URL → data URI (missing = page fallback). */
  images: Map<string, string | null>;
  chartProps: ScatterChartProps;
}): string {
  const colors = themes[size.theme];
  const {
    points,
    xAxisLabel,
    yAxisLabel,
    xValueSuffix = "",
    yValueSuffix = "",
    xValueDecimals = 1,
    yValueDecimals = 1,
    quadrants,
    emptyMessage = "No team games are available for this season.",
    rSquared = null,
    showQuadrantLabels = false,
    singleAxis = false,
    comparisonLine = false,
  } = chartProps;

  return cardSvg(size, title, note, (box) => {
    const chart = scatterDomains(points, chartProps);
    if (!chart) return emptyChartSvg(box, colors, emptyMessage);
    const layout = buildScatterLayout(points, chartProps, chart, { isMobile: false, zoom: 1, panX: 0, panY: 0, selectedPointId: null });
    const { width, height, margin, plotWidth, plotHeight, xPlotLeft, xPlotWidth, xScale, yScale, pointOverflow } = layout;
    const view = fitViewBox(box, width, height);
    const offsetX = (view.width - width) / 2;
    const offsetY = (view.height - height) / 2;
    const parts: string[] = [
      `<svg x="${box.chartLeft}" y="${r(box.chartTop)}" width="${r(box.chartWidth)}" height="${r(box.chartHeight)}" viewBox="${r(-offsetX)} ${r(-offsetY)} ${r(view.width)} ${r(view.height)}">`,
      `<defs>`,
      `<clipPath id="data"><rect x="${xPlotLeft}" y="${margin.top}" width="${xPlotWidth}" height="${r(plotHeight)}" rx="8"/></clipPath>`,
      `<clipPath id="points"><rect x="${xPlotLeft - pointOverflow}" y="${margin.top - pointOverflow}" width="${xPlotWidth + pointOverflow * 2}" height="${r(plotHeight + pointOverflow * 2)}"/></clipPath>`,
      `<linearGradient id="heat" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="${SCATTER_HEAT_LOW}"/><stop offset="32%" stop-color="${SCATTER_HEAT_MID}"/><stop offset="62%" stop-color="${SCATTER_HEAT_HIGH}"/><stop offset="100%" stop-color="${SCATTER_HEAT_HIGH}"/></linearGradient>`,
      `</defs>`,
      `<rect x="${xPlotLeft}" y="${margin.top}" width="${xPlotWidth}" height="${r(plotHeight)}" rx="8" fill="${colors.page}"/>`,
    ];

    for (const tick of layout.xTicks) {
      const x = xScale(tick);
      const labelY = singleAxis ? layout.singleAxisHeatBarY - 5 : margin.top + plotHeight + 24;
      parts.push(`<line x1="${r(x)}" y1="${margin.top}" x2="${r(x)}" y2="${r(margin.top + plotHeight)}" stroke="${colors.line}" stroke-opacity="0.45"/>`);
      parts.push(`<text x="${r(x)}" y="${r(labelY)}" text-anchor="middle" font-size="${TICK_SIZE}" fill="${colors.muted}">${escapeXml(singleAxis ? tick.toFixed(0) : `${formatTick(tick, xValueDecimals)}${xValueSuffix}`)}</text>`);
    }
    for (const tick of layout.yTicks) {
      const y = yScale(tick);
      parts.push(`<line x1="${margin.left}" y1="${r(y)}" x2="${margin.left + plotWidth}" y2="${r(y)}" stroke="${colors.line}" stroke-opacity="0.45"/>`);
      parts.push(`<text x="${margin.left - 14}" y="${r(y + 4)}" text-anchor="end" font-size="${TICK_SIZE}" fill="${colors.muted}">${escapeXml(`${formatTick(tick, yValueDecimals)}${yValueSuffix}`)}</text>`);
    }

    parts.push(`<g clip-path="url(#data)">`);
    if (comparisonLine) {
      const start = Math.max(layout.xDomain[0], layout.yDomain[0]);
      const end = Math.min(layout.xDomain[1], layout.yDomain[1]);
      parts.push(`<line x1="${r(xScale(start))}" y1="${r(yScale(start))}" x2="${r(xScale(end))}" y2="${r(yScale(end))}" stroke="${SCATTER_COMPARISON_LINE}" stroke-width="2" stroke-opacity="0.85"/>`);
    } else if (!singleAxis) {
      parts.push(`<line x1="${r(xScale(chart.xMean))}" y1="${margin.top}" x2="${r(xScale(chart.xMean))}" y2="${r(margin.top + plotHeight)}" stroke="${SCATTER_MEAN_LINE}" stroke-width="1.5" stroke-opacity="0.8"/>`);
      parts.push(`<line x1="${margin.left}" y1="${r(yScale(chart.yMean))}" x2="${margin.left + plotWidth}" y2="${r(yScale(chart.yMean))}" stroke="${SCATTER_MEAN_LINE}" stroke-width="1.5" stroke-opacity="0.8"/>`);
    }
    parts.push(`</g>`);

    if (showQuadrantLabels && !comparisonLine && !singleAxis) {
      const quadrantText = (labels: [string, string], x: number, y: number, anchor: "start" | "end" = "start") =>
        `<text x="${x}" y="${r(y)}" text-anchor="${anchor}">${escapeXml(labels[0])}</text><text x="${x}" y="${r(y + 14)}" text-anchor="${anchor}">${escapeXml(labels[1])}</text>`;
      parts.push(`<g fill="${colors.foreground}" font-weight="800" fill-opacity="0.78" font-size="${QUADRANT_SIZE}">`);
      parts.push(quadrantText(quadrants.topLeft, margin.left + 16, margin.top - 24));
      parts.push(quadrantText(quadrants.topRight, margin.left + plotWidth - 16, margin.top - 24, "end"));
      parts.push(quadrantText(quadrants.bottomLeft, margin.left + 16, margin.top + plotHeight + 50));
      parts.push(quadrantText(quadrants.bottomRight, margin.left + plotWidth - 16, margin.top + plotHeight + 50, "end"));
      parts.push(`</g>`);
    }

    parts.push(`<g clip-path="url(#points)">`);
    layout.pointGroups.forEach((group, index) => {
      const style = scatterPointStyle(group, layout, chart, chartProps, { active: false });
      const image = style.imageUrl ? images.get(style.imageUrl) ?? null : null;
      // On the page a failed logo/face falls back to the plain marker (logos) or silhouette (players).
      const markerImage = image ?? (style.isPlayerPoint ? silhouetteDataUri() : null);
      const hasImageMarker = Boolean(image) || style.isPlayerPoint;
      const fill = image ? colors.background : style.isPlayerPoint ? colors.panel2 : style.pointColor;
      if (hasImageMarker) {
        parts.push(`<clipPath id="p${index}"><circle cx="${r(style.x)}" cy="${r(style.y)}" r="${r(style.radius - 1.5)}"/></clipPath>`);
      }
      const radius = image || style.isPlayerPoint ? style.radius : style.radius;
      parts.push(`<circle cx="${r(style.x)}" cy="${r(style.y)}" r="${r(radius)}" fill="${fill}" stroke="${style.pointColor}" stroke-width="1.5" opacity="0.78"/>`);
      if (markerImage) {
        parts.push(`<image href="${markerImage}" x="${r(style.x - radius)}" y="${r(style.y - radius)}" width="${r(radius * 2)}" height="${r(radius * 2)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#p${index})"/>`);
      }
      if (style.isGroup) {
        parts.push(`<text x="${r(style.x)}" y="${r(style.y + 2.75)}" text-anchor="middle" fill="${colors.page}" font-size="7" font-weight="900">+${group.points.length}</text>`);
      }
    });
    parts.push(`</g>`);

    if (singleAxis) {
      const { singleAxisHeatBarX: hx, singleAxisHeatBarY: hy, singleAxisHeatBarWidth: hw, singleAxisHeatBarHeight: hh } = layout;
      const meanX = xScale(chart.xMean);
      parts.push(`<rect x="${hx}" y="${r(hy)}" width="${hw}" height="${hh}" rx="${hh / 2}" fill="url(#heat)"/>`);
      parts.push(`<line x1="${r(meanX)}" y1="${r(hy - 4)}" x2="${r(meanX)}" y2="${r(hy + hh + 4)}" stroke="${colors.foreground}" stroke-width="2"/>`);
      parts.push(`<path d="M ${r(meanX - 5)} ${r(hy + hh + 6)} L ${r(meanX + 5)} ${r(hy + hh + 6)} L ${r(meanX)} ${r(hy + hh + 12)} Z" fill="${colors.foreground}"/>`);
      parts.push(`<text x="${r(meanX)}" y="${r(hy + hh + 26)}" text-anchor="middle" fill="${colors.muted}" font-weight="900" font-size="8">AVG</text>`);
    }

    parts.push(`<text x="${r(xPlotLeft + xPlotWidth / 2)}" y="${r(height - 28)}" text-anchor="middle" fill="${colors.foreground}" font-weight="900" font-size="${AXIS_SIZE}">${escapeXml(xAxisLabel)}</text>`);
    if (!singleAxis) {
      parts.push(`<text transform="translate(22 ${r(margin.top + plotHeight / 2)}) rotate(-90)" text-anchor="middle" fill="${colors.foreground}" font-weight="900" font-size="${AXIS_SIZE}">${escapeXml(yAxisLabel)}</text>`);
    }
    if (rSquared !== null) {
      parts.push(`<text x="${r(xPlotLeft + xPlotWidth / 2)}" y="${margin.top - 30}" text-anchor="middle" fill="${colors.foreground}" font-weight="900" font-size="9">R² = ${rSquared.toFixed(3)}</text>`);
    }
    parts.push("</svg>");
    return parts.join("");
  });
}

/** Marker image URLs (player faces, team logos) the chart will draw, for prefetching. */
export function scatterImageUrls(chartProps: ScatterChartProps): string[] {
  const chart = scatterDomains(chartProps.points, chartProps);
  if (!chart) return [];
  const layout = buildScatterLayout(chartProps.points, chartProps, chart, { isMobile: false, zoom: 1, panX: 0, panY: 0, selectedPointId: null });
  const urls = layout.pointGroups.map((group) => scatterPointStyle(group, layout, chart, chartProps, { active: false }).imageUrl);
  return [...new Set(urls.filter((url): url is string => Boolean(url)))];
}
