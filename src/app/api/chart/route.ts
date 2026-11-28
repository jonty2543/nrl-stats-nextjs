import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { ChartNotFoundError, ChartParamError, chartTypes, type ChartContext } from "@/lib/charts/chart-types";
import { themes, type ChartTheme } from "@/lib/charts/chart-card-svg";
import { svgToPng } from "@/lib/charts/render-png";

export const runtime = "nodejs";

const digest = (value: string) => createHash("sha256").update(value).digest();

// CHART_API_KEY is optional: when unset the endpoint is public (rate limited
// by a Vercel Firewall rule); when set, requests must pass a matching key.
// The key is never logged.
function keyMatches(key: string | null): boolean {
  const expected = process.env.CHART_API_KEY;
  if (!expected || !key) return false;
  return timingSafeEqual(digest(key), digest(expected));
}

const text = (message: string, status: number) =>
  new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

function sizeParam(params: URLSearchParams, name: string, fallback: number): number {
  const raw = params.get(name);
  if (raw == null || raw === "") return fallback;
  if (!/^\d+$/.test(raw)) throw new ChartParamError(`${name} must be a whole number`);
  return Math.min(2160, Math.max(400, Number(raw)));
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const keyConfigured = Boolean(process.env.CHART_API_KEY);
  const privileged = keyMatches(params.get("key"));
  if (keyConfigured && !privileged) return text("Unauthorized", 401);
  const context: ChartContext = { privileged };

  const typeName = params.get("type") ?? "";
  const type = Object.hasOwn(chartTypes, typeName) ? chartTypes[typeName] : undefined;
  let options: never;
  let size: { width: number; height: number; theme: ChartTheme };
  try {
    if (!type) throw new ChartParamError(`type must be one of ${Object.keys(chartTypes).join(", ")}`);
    const theme = (params.get("theme") || "dark").toLowerCase();
    if (!Object.hasOwn(themes, theme)) throw new ChartParamError(`theme must be one of ${Object.keys(themes).join(", ")}`);
    size = { width: sizeParam(params, "w", 1080), height: sizeParam(params, "h", 608), theme: theme as ChartTheme };
    options = type.parse(params, context);
  } catch (error) {
    if (error instanceof ChartParamError) return text(error.message, 400);
    throw error;
  }

  try {
    const png = svgToPng(await type.render(options, size, context));
    return new Response(new Uint8Array(png), {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(png.length),
        // The CDN caches per full URL (including any key), so repeat
        // requests for the same chart are served without re-rendering.
        "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400",
      },
    });
  } catch (error) {
    if (error instanceof ChartParamError) return text(error.message, 400);
    if (error instanceof ChartNotFoundError) return text(error.message, 404);
    console.error("Chart render failed:", error instanceof Error ? error.message : "unknown error");
    return text("Chart unavailable", 502);
  }
}
