import { NextRequest, NextResponse } from "next/server";
import { statsReadAccess } from "@/lib/access/stats-read-access";
import { parsePlayerRankingQuery, rankPlayers } from "@/lib/data/rankings";
import { fetchPlayerImages, fetchPlayerStats } from "@/lib/supabase/queries";

// Player rankings worked out from cached game rows; the browser gets only the ranked list.
export async function GET(request: NextRequest) {
  const ranking = parsePlayerRankingQuery(request.nextUrl.searchParams);
  if (!ranking) return NextResponse.json({ error: "Invalid rankings request." }, { status: 400 });
  const access = await statsReadAccess(ranking.competition, ranking.years);
  if (!access.ok) return NextResponse.json({ error: access.error }, { status: access.status });
  try {
    const [rows, images] = await Promise.all([fetchPlayerStats(ranking.years, ranking.competition), fetchPlayerImages()]);
    // The first few image URLs cover the fallback chain; the rest only add weight.
    const ranked = rankPlayers(rows, images, ranking).map((entry) => ({ ...entry, imageSources: entry.imageSources.slice(0, 3) }));
    return NextResponse.json(ranked, { headers: access.headers });
  } catch (error) {
    console.error("Unable to build rankings", error);
    return NextResponse.json({ error: "Rankings are temporarily unavailable. Please retry." }, { status: 502 });
  }
}
