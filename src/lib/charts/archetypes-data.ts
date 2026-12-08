import { readFile } from "node:fs/promises";
import path from "node:path";

// Reads the Plotly figures in nrl_archetypes/*_cluster_plot_*.html (the
// plots the Archetypes page shows) into plain points for /api/chart.

export const ARCHETYPE_POSITIONS = ["fullback", "winger", "centre", "half", "hooker", "edge", "middle"] as const;
export const ARCHETYPE_PERIODS = ["2020s", "2010s", "2000s", "all", "l3", "l5", "l10"] as const;
export const CURRENT_ARCHETYPE_YEAR = "2026";

export type ArchetypePosition = (typeof ARCHETYPE_POSITIONS)[number];
export type ArchetypePeriod = (typeof ARCHETYPE_PERIODS)[number];

export interface ArchetypePoint {
  label: string;
  year: number;
  games: number;
  archetype: string;
  color: string;
  coords: [number, number, number];
}

export interface ArchetypeFigure {
  axes: [string, string, string];
  archetypes: { name: string; color: string }[];
  points: ArchetypePoint[];
}

const ARCHETYPES_DIR = path.join(process.cwd(), "nrl_archetypes");

export function archetypePlotFile(competition: "nrl" | "cup", position: ArchetypePosition, teamShare: boolean, period: ArchetypePeriod): string {
  const window = period.startsWith("l") ? `_${period}` : "";
  const periodSuffix = period.startsWith("l") ? CURRENT_ARCHETYPE_YEAR : period;
  return `${competition}_cluster_plot_${position}${teamShare ? "_team_share" : ""}${window}_${periodSuffix}.html`;
}

/** End index (exclusive) of the JSON array/object starting at `start`. */
function jsonValueEnd(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (char === "\\") index += 1;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "[" || char === "{") depth += 1;
    else if (char === "]" || char === "}") {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
  }
  throw new Error("Unterminated Plotly figure JSON");
}

type PlotlyArray = number[] | { dtype: string; bdata: string };

const TYPED_ARRAYS: Record<string, { new (buffer: ArrayBuffer): ArrayLike<number> }> = {
  f8: Float64Array, f4: Float32Array, i4: Int32Array, u4: Uint32Array, i2: Int16Array, u2: Uint16Array, i1: Int8Array, u1: Uint8Array,
};

function decodeArray(value: PlotlyArray | undefined): number[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(Number);
  const bytes = Buffer.from(value.bdata, "base64");
  const Typed = TYPED_ARRAYS[value.dtype];
  if (!Typed) throw new Error(`Unsupported Plotly dtype ${value.dtype}`);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return Array.from(new Typed(buffer));
}

interface PlotlyTrace {
  name?: string;
  hovertext?: string[];
  customdata?: [number, number][];
  marker?: { color?: string };
  x?: PlotlyArray;
  y?: PlotlyArray;
  z?: PlotlyArray;
}

export function parseArchetypeFigure(html: string): ArchetypeFigure {
  const call = html.indexOf("Plotly.newPlot(");
  if (call === -1) throw new Error("No Plotly figure in archetype plot");
  const dataStart = html.indexOf("[", call);
  const dataEnd = jsonValueEnd(html, dataStart);
  const layoutStart = html.indexOf("{", dataEnd);
  const layoutEnd = jsonValueEnd(html, layoutStart);
  const traces = JSON.parse(html.slice(dataStart, dataEnd)) as PlotlyTrace[];
  const layout = JSON.parse(html.slice(layoutStart, layoutEnd)) as { scene?: Record<string, { title?: { text?: string } }> };
  const axisTitle = (axis: string, fallback: string) => layout.scene?.[axis]?.title?.text ?? fallback;
  const archetypes = new Map<string, string>();
  const points: ArchetypePoint[] = [];
  for (const trace of traces) {
    const name = trace.name ?? "";
    const color = trace.marker?.color ?? "#9aa4bf";
    if (!archetypes.has(name)) archetypes.set(name, color);
    const [xs, ys, zs] = [decodeArray(trace.x), decodeArray(trace.y), decodeArray(trace.z)];
    xs.forEach((x, index) => {
      const [year, games] = trace.customdata?.[index] ?? [0, 0];
      points.push({ label: trace.hovertext?.[index] ?? "", year: Number(year), games: Number(games), archetype: name, color, coords: [x, ys[index] ?? 0, zs[index] ?? 0] });
    });
  }
  return {
    axes: [axisTitle("xaxis", "x"), axisTitle("yaxis", "y"), axisTitle("zaxis", "z")],
    archetypes: [...archetypes].map(([name, color]) => ({ name, color })),
    points,
  };
}

const figureCache = new Map<string, Promise<ArchetypeFigure | null>>();

/** Null when the file doesn't exist. Parsed figures are cached per instance. */
export function loadArchetypeFigure(fileName: string): Promise<ArchetypeFigure | null> {
  let cached = figureCache.get(fileName);
  if (!cached) {
    cached = readFile(path.join(ARCHETYPES_DIR, fileName), "utf8")
      .then(parseArchetypeFigure)
      .catch((error: NodeJS.ErrnoException) => {
        figureCache.delete(fileName);
        if (error?.code === "ENOENT") return null;
        throw error;
      });
    figureCache.set(fileName, cached);
  }
  return cached;
}
