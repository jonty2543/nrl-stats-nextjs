import { notFound } from "next/navigation";
import { parseMatchRoute } from "@/lib/site/match-route";
import { MatchesContent } from "../matches-content";

export const dynamic = "force-dynamic";

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const route = parseMatchRoute((await params).id);
  if (!route) notFound();
  return <MatchesContent matchId={route.matchId} searchParams={Promise.resolve({ year: String(route.year), competition: route.competition, round: route.round })} />;
}
