import { NextRequest, NextResponse } from "next/server";
import { buildPickContext } from "@/lib/betting/pick-context";
import type { BettingMarket } from "@/lib/betting/types";
import { fetchPlayerStats, fetchTeamStats } from "@/lib/supabase/queries";

const MARKETS = new Set<BettingMarket>(["H2H", "Line", "Margin", "Total", "Tryscorer"]);

// Recent form and matchup ranks for one best-bet card, built from the cached
// season rows so the browser downloads only the recent games it needs.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const market = params.get("market") as BettingMarket | null;
  const match = params.get("match")?.slice(0, 120) ?? "";
  const selection = params.get("selection")?.slice(0, 120) ?? "";
  const date = params.get("date") ?? "";
  const lineParam = params.get("line");
  const lineValue = lineParam === null || lineParam === "" ? null : Number(lineParam);
  if (!market || !MARKETS.has(market) || !match || !selection || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (lineValue !== null && !Number.isFinite(lineValue))) {
    return NextResponse.json({ error: "Invalid pick." }, { status: 400 });
  }
  const year = Number(date.slice(0, 4));
  const years = [String(year - 1), String(year)];
  try {
    const [teamRows, playerRows] = await Promise.all([
      fetchTeamStats(years, "nrl"),
      market === "Tryscorer" ? fetchPlayerStats(years, "nrl") : Promise.resolve([]),
    ]);
    return NextResponse.json(buildPickContext({ market, match, selection, lineValue }, teamRows, playerRows), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("Unable to build pick context", error);
    return NextResponse.json({ error: "Recent form is temporarily unavailable." }, { status: 502 });
  }
}
