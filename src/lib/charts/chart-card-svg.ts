import { BAR_OPACITY, buildBarChartLayout, type BarSlot } from "./bar-chart-layout";

// Server-side card renderer: wraps a chart's page geometry in a standalone SVG
// "card" (title, chart, footer note) styled like the site. Only the /api/chart
// route imports this.

export const FONT_FAMILY = "Geist";

/** Mirrors the `--color-nrl-*` tokens in src/app/globals.css. */
export const themes = {
  dark: { background: "#111832", panel2: "#18213c", page: "#111733", foreground: "#f5f7ff", muted: "#9aa4bf", line: "#2a3356", accent: "#00f58a" },
  light: { background: "#ecf1fb", panel2: "#e3ebf8", page: "#c9d1de", foreground: "#111418", muted: "#2f3642", line: "#b9c7e3", accent: "#00b765" },
} as const;

export type ChartTheme = keyof typeof themes;

export interface CardSize {
  width: number;
  height: number;
  theme: ChartTheme;
}

// Base design size; larger outputs scale up uniformly, other aspect ratios
// extend the canvas instead of distorting text.
const BASE_WIDTH = 720;
const BASE_HEIGHT = 405;
const PAD = 24;
const TITLE_SIZE = 16;
const NOTE_SIZE = 12;

export function escapeXml(value: string | number): string {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!);
}

const round = (value: number) => Math.round(value * 100) / 100;

export interface CardBox {
  chartLeft: number;
  designWidth: number;
  designHeight: number;
  chartTop: number;
  chartBottom: number;
  chartWidth: number;
  chartHeight: number;
  titleBaseline: number;
  noteBaseline: number;
}

function cardBox({ width, height }: CardSize): CardBox {
  const scale = Math.min(width / BASE_WIDTH, height / BASE_HEIGHT);
  const designWidth = width / scale;
  const designHeight = height / scale;
  const titleBaseline = PAD + TITLE_SIZE;
  const chartTop = titleBaseline + 14;
  const noteBaseline = designHeight - PAD;
  const chartBottom = noteBaseline - NOTE_SIZE - 10;
  return {
    chartLeft: PAD,
    designWidth,
    designHeight,
    chartTop,
    chartBottom,
    chartWidth: designWidth - PAD * 2,
    chartHeight: Math.max(1, chartBottom - chartTop),
    titleBaseline,
    noteBaseline,
  };
}

/**
 * Picks a viewBox for the page geometry that fills the card's chart box:
 * wide boxes stretch the page viewBox horizontally, tall boxes vertically,
 * so text stays at the size it has on the page.
 */
export function fitViewBox(box: Pick<CardBox, "chartWidth" | "chartHeight">, minWidth: number, minHeight: number) {
  const aspect = box.chartWidth / box.chartHeight;
  return { width: Math.max(minWidth, minHeight * aspect), height: Math.max(minHeight, minWidth / aspect) };
}

export function cardSvg(size: CardSize, title: string, note: string, chart: (box: CardBox) => string): string {
  const box = cardBox(size);
  const colors = themes[size.theme];
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${round(box.designWidth)} ${round(box.designHeight)}" font-family="${FONT_FAMILY}">`,
    `<rect width="100%" height="100%" fill="${colors.background}"/>`,
    `<text x="${PAD}" y="${box.titleBaseline}" font-size="${TITLE_SIZE}" font-weight="700" fill="${colors.foreground}">${escapeXml(title)}</text>`,
    chart(box),
    note ? `<text x="${PAD}" y="${round(box.noteBaseline)}" font-size="${NOTE_SIZE}" fill="${colors.muted}">${escapeXml(note)}</text>` : "",
    "</svg>",
  ].join("");
}

export function emptyChartSvg(box: CardBox, colors: (typeof themes)[ChartTheme], message: string): string {
  return `<text x="${round(box.designWidth / 2)}" y="${round((box.chartTop + box.chartBottom) / 2)}" text-anchor="middle" font-size="14" fill="${colors.muted}">${escapeXml(message)}</text>`;
}

/**
 * Bar chart card. `page` is the frame the on-site chart uses (same margins,
 * font size 10 labels, bar sizing) so the PNG matches the page.
 */
export function renderBarCardSvg({
  slots,
  title,
  note,
  emptyMessage,
  page,
  ...size
}: CardSize & {
  slots: BarSlot[];
  title: string;
  note: string;
  emptyMessage: string;
  page: { minWidth: number; height: number; top: number; bottom: number; left: number; right: number };
}): string {
  const colors = themes[size.theme];
  return cardSvg(size, title, note, (box) => {
    if (!slots.some((slot) => slot.value !== null)) return emptyChartSvg(box, colors, emptyMessage);
    const view = fitViewBox(box, page.minWidth, page.height);
    const layout = buildBarChartLayout(slots, { ...page, width: view.width, height: view.height });
    const parts = [
      `<svg x="${PAD}" y="${round(box.chartTop)}" width="${round(box.chartWidth)}" height="${round(box.chartHeight)}" viewBox="0 0 ${round(view.width)} ${round(view.height)}" preserveAspectRatio="xMidYMid meet">`,
    ];
    for (const tick of layout.ticks) {
      parts.push(`<line x1="${round(layout.plotLeft)}" x2="${round(layout.plotRight)}" y1="${round(tick.y)}" y2="${round(tick.y)}" stroke="${colors.line}"/>`);
      parts.push(`<text x="${round(layout.plotLeft - 8)}" y="${round(tick.y + 4)}" text-anchor="end" font-size="10" fill="${colors.muted}">${escapeXml(tick.label)}</text>`);
    }
    for (const bar of layout.bars) {
      parts.push(bar.value !== null
        ? `<rect x="${round(bar.x)}" y="${round(bar.y)}" width="${round(bar.barWidth)}" height="${round(bar.barHeight)}" rx="3" fill="${colors.accent}" fill-opacity="${BAR_OPACITY}"/>`
        : `<text x="${round(bar.cx)}" y="${round(layout.plotBottom - 5)}" text-anchor="middle" font-size="10" fill="${colors.muted}">—</text>`);
      parts.push(`<text x="${round(bar.cx)}" y="${round(layout.plotBottom + 18)}" text-anchor="middle" font-size="10" fill="${colors.muted}">${escapeXml(bar.label)}</text>`);
    }
    parts.push("</svg>");
    return parts.join("");
  });
}
