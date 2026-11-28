import type { ArchetypeFigure, ArchetypePoint } from "./archetypes-data";
import { cardSvg, escapeXml, themes, type CardSize } from "./chart-card-svg";

// Static version of the Archetypes cluster plots. The page shows them as
// Plotly 3D scatters (default camera, eye 1.25/1.25/1.25, z up) styled with
// 3.5px markers at 0.82 opacity; its projection buttons drop one dimension for
// a 2D scatter. Both views are drawn here, orthographically.

const r = (value: number) => Math.round(value * 100) / 100;
const MARKER = 3.5;
const OPACITY = 0.82;
const FADED = 0.15;
const LEGEND_WIDTH = 150;

type Vec3 = [number, number, number];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const length = Math.hypot(...a); return [a[0] / length, a[1] / length, a[2] / length]; };

function niceTicks(min: number, max: number, count = 5): number[] {
  const span = max - min || 1;
  const rawStep = span / count;
  const power = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rawStep) ?? rawStep;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max + step * 1e-6; value += step) ticks.push(Math.abs(value) < step * 1e-6 ? 0 : value);
  return ticks;
}

const formatTick = (value: number) => Number.isInteger(value) ? String(value) : value.toFixed(Math.abs(value) < 1 ? 2 : 1).replace(/0+$/, "").replace(/\.$/, "");

export interface ArchetypeHighlight {
  year: number | null;
  /** Lower-cased player name; their seasons are ringed and labelled. */
  player: string | null;
}

function pointName(point: ArchetypePoint): string {
  return point.label.replace(/\s*\(\d{4}\)\s*$/, "");
}

export function isHighlighted(point: ArchetypePoint, highlight: ArchetypeHighlight): boolean {
  if (highlight.player && pointName(point).toLowerCase() !== highlight.player) return false;
  if (highlight.year !== null && point.year !== highlight.year) return false;
  return highlight.player !== null || highlight.year !== null;
}

export function renderArchetypesCardSvg({
  figure,
  points,
  drop,
  highlight,
  title,
  note,
  ...size
}: CardSize & {
  figure: ArchetypeFigure;
  points: ArchetypePoint[];
  /** Axis index to drop for the 2D projection, or null for 3D. */
  drop: 0 | 1 | 2 | null;
  highlight: ArchetypeHighlight;
  title: string;
  note: string;
}): string {
  const colors = themes[size.theme];
  return cardSvg(size, title, note, (box) => {
    if (!points.length) {
      return `<text x="${r(box.designWidth / 2)}" y="${r((box.chartTop + box.chartBottom) / 2)}" text-anchor="middle" font-size="14" fill="${colors.muted}">No player seasons for this selection.</text>`;
    }
    const plotLeft = box.chartLeft;
    const plotTop = box.chartTop;
    const plotWidth = box.chartWidth - LEGEND_WIDTH - 12;
    const plotHeight = box.chartHeight;
    const anyHighlight = highlight.year !== null || highlight.player !== null;
    const parts: string[] = [];

    // Data ranges per axis (a little padding, like Plotly's autorange).
    const ranges = [0, 1, 2].map((axis) => {
      const values = points.map((point) => point.coords[axis]);
      const min = Math.min(...values);
      const max = Math.max(...values);
      const pad = (max - min || 1) * 0.04;
      return { min: min - pad, max: max + pad };
    });

    const markers: { x: number; y: number; depth: number; point: ArchetypePoint }[] = [];

    if (drop !== null) {
      const [ax, ay] = [0, 1, 2].filter((axis) => axis !== drop);
      const left = plotLeft + 44;
      const bottom = plotTop + plotHeight - 34;
      const width = plotWidth - 52;
      const height = plotHeight - 44;
      const sx = (value: number) => left + ((value - ranges[ax].min) / (ranges[ax].max - ranges[ax].min)) * width;
      const sy = (value: number) => bottom - ((value - ranges[ay].min) / (ranges[ay].max - ranges[ay].min)) * height;
      for (const tick of niceTicks(ranges[ax].min, ranges[ax].max)) {
        parts.push(`<line x1="${r(sx(tick))}" x2="${r(sx(tick))}" y1="${r(bottom - height)}" y2="${r(bottom)}" stroke="${colors.foreground}" stroke-opacity="${tick === 0 ? 0.5 : 0.12}" stroke-width="${tick === 0 ? 1.5 : 1}"/>`);
        parts.push(`<text x="${r(sx(tick))}" y="${r(bottom + 14)}" text-anchor="middle" font-size="10" fill="${colors.muted}">${formatTick(tick)}</text>`);
      }
      for (const tick of niceTicks(ranges[ay].min, ranges[ay].max)) {
        parts.push(`<line x1="${r(left)}" x2="${r(left + width)}" y1="${r(sy(tick))}" y2="${r(sy(tick))}" stroke="${colors.foreground}" stroke-opacity="${tick === 0 ? 0.5 : 0.12}" stroke-width="${tick === 0 ? 1.5 : 1}"/>`);
        parts.push(`<text x="${r(left - 6)}" y="${r(sy(tick) + 3)}" text-anchor="end" font-size="10" fill="${colors.muted}">${formatTick(tick)}</text>`);
      }
      parts.push(`<text x="${r(left + width / 2)}" y="${r(bottom + 30)}" text-anchor="middle" font-size="12" font-weight="700" fill="${colors.foreground}">${escapeXml(figure.axes[ax])}</text>`);
      parts.push(`<text transform="translate(${r(plotLeft + 8)} ${r(bottom - height / 2)}) rotate(-90)" text-anchor="middle" font-size="12" font-weight="700" fill="${colors.foreground}">${escapeXml(figure.axes[ay])}</text>`);
      for (const point of points) markers.push({ x: sx(point.coords[ax]), y: sy(point.coords[ay]), depth: 0, point });
    } else {
      // Orthographic view from Plotly's default camera.
      const eye = unit([1.25, 1.25, 1.25]);
      const forward: Vec3 = [-eye[0], -eye[1], -eye[2]];
      const right = unit(cross(forward, [0, 0, 1]));
      const up = cross(right, forward);
      const norm = (axis: number, value: number) => ((value - ranges[axis].min) / (ranges[axis].max - ranges[axis].min)) * 2 - 1;
      const project = (p: Vec3) => ({ x: dot(p, right), y: -dot(p, up), depth: dot(p, eye) });
      const corners: Vec3[] = [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z] as Vec3)));
      const projected = corners.map(project);
      const minX = Math.min(...projected.map((p) => p.x));
      const maxX = Math.max(...projected.map((p) => p.x));
      const minY = Math.min(...projected.map((p) => p.y));
      const maxY = Math.max(...projected.map((p) => p.y));
      const margin = 34;
      const scale = Math.min((plotWidth - margin * 2) / (maxX - minX), (plotHeight - margin * 2) / (maxY - minY));
      const cx = plotLeft + plotWidth / 2 - ((minX + maxX) / 2) * scale;
      const cy = plotTop + plotHeight / 2 - ((minY + maxY) / 2) * scale;
      const screen = (p: Vec3) => { const q = project(p); return { x: cx + q.x * scale, y: cy + q.y * scale, depth: q.depth }; };
      const polygon = (vertices: Vec3[]) => vertices.map((vertex) => { const s = screen(vertex); return `${r(s.x)},${r(s.y)}`; }).join(" ");
      const line = (a: Vec3, b: Vec3, opacity: number) => { const p = screen(a); const q = screen(b); return `<line x1="${r(p.x)}" y1="${r(p.y)}" x2="${r(q.x)}" y2="${r(q.y)}" stroke="${colors.foreground}" stroke-opacity="${opacity}"/>`; };

      // Back walls (the eye looks from +x +y +z, so the -1 planes are behind).
      parts.push(`<polygon points="${polygon([[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]])}" fill="${colors.panel2}" fill-opacity="0.7"/>`);
      parts.push(`<polygon points="${polygon([[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]])}" fill="${colors.panel2}" fill-opacity="0.5"/>`);
      parts.push(`<polygon points="${polygon([[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]])}" fill="${colors.panel2}" fill-opacity="0.5"/>`);
      const axisTicks = [0, 1, 2].map((axis) => niceTicks(ranges[axis].min, ranges[axis].max, 4).map((tick) => ({ tick, n: norm(axis, tick) })));
      for (const { n } of axisTicks[0]) { parts.push(line([n, -1, -1], [n, 1, -1], 0.1)); parts.push(line([n, -1, -1], [n, -1, 1], 0.1)); }
      for (const { n } of axisTicks[1]) { parts.push(line([-1, n, -1], [1, n, -1], 0.1)); parts.push(line([-1, n, -1], [-1, n, 1], 0.1)); }
      for (const { n } of axisTicks[2]) { parts.push(line([-1, -1, n], [1, -1, n], 0.1)); parts.push(line([-1, -1, n], [-1, 1, n], 0.1)); }

      // Tick labels and titles on the front edges, pushed away from the cube centre.
      const centre = screen([0, 0, 0]);
      const label = (at: Vec3, text: string, offset: number, size: number, weight: number, fill: string) => {
        const p = screen(at);
        const dx = p.x - centre.x;
        const dy = p.y - centre.y;
        const length = Math.hypot(dx, dy) || 1;
        return `<text x="${r(p.x + (dx / length) * offset)}" y="${r(p.y + (dy / length) * offset + size / 3)}" text-anchor="middle" font-size="${size}" font-weight="${weight}" fill="${fill}">${escapeXml(text)}</text>`;
      };
      const edges: [(n: number) => Vec3, number][] = [[(n) => [n, 1, -1], 0], [(n) => [1, n, -1], 1], [(n) => [1, -1, n], 2]];
      for (const [edge, axis] of edges) {
        for (const { tick, n } of axisTicks[axis]) parts.push(label(edge(n), formatTick(tick), 10, 9, 400, colors.muted));
        parts.push(label(edge(0), figure.axes[axis], axis === 2 ? 52 : 34, 12, 700, colors.foreground));
      }
      for (const point of points) {
        const s = screen([norm(0, point.coords[0]), norm(1, point.coords[1]), norm(2, point.coords[2])]);
        markers.push({ x: s.x, y: s.y, depth: s.depth, point });
      }
    }

    // Far points first; highlighted points on top.
    markers.sort((a, b) => Number(isHighlighted(a.point, highlight)) - Number(isHighlighted(b.point, highlight)) || a.depth - b.depth);
    for (const marker of markers) {
      const active = isHighlighted(marker.point, highlight);
      const opacity = anyHighlight && !active ? FADED : OPACITY;
      parts.push(`<circle cx="${r(marker.x)}" cy="${r(marker.y)}" r="${active && highlight.player ? MARKER + 1.5 : MARKER}" fill="${marker.point.color}" fill-opacity="${opacity}"${active && highlight.player ? ` stroke="${colors.foreground}" stroke-width="1.5"` : ""}/>`);
    }
    if (highlight.player) {
      for (const marker of markers.filter((item) => isHighlighted(item.point, highlight))) {
        // The player's name is in the title; each ringed season gets its year.
        const text = highlight.year !== null ? pointName(marker.point) : String(marker.point.year);
        parts.push(`<text x="${r(marker.x + 8)}" y="${r(marker.y - 6)}" font-size="10" font-weight="700" fill="${colors.foreground}" stroke="${colors.background}" stroke-width="3" paint-order="stroke">${escapeXml(text)}</text>`);
      }
    }

    // Legend, as Plotly draws it (title "Archetype", top right).
    const legendX = box.chartLeft + box.chartWidth - LEGEND_WIDTH;
    parts.push(`<text x="${r(legendX)}" y="${r(plotTop + 14)}" font-size="12" font-weight="700" fill="${colors.foreground}">Archetype</text>`);
    figure.archetypes.forEach((archetype, index) => {
      const y = plotTop + 34 + index * 20;
      parts.push(`<circle cx="${r(legendX + 6)}" cy="${r(y - 4)}" r="5" fill="${archetype.color}"/>`);
      parts.push(`<text x="${r(legendX + 18)}" y="${r(y)}" font-size="11" fill="${colors.foreground}">${escapeXml(archetype.name)}</text>`);
    });
    return parts.join("");
  });
}
