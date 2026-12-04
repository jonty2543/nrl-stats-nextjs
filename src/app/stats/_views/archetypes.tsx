import type { StatsUrlState } from "@/lib/site/stats-url";
import { auth } from "@clerk/nextjs/server";
import { ArchetypesFrame } from "@/components/views/archetypes-frame";
import { createArchetypesCupToken } from "@/lib/access/archetypes-cup-token";
import { getServerProPlotAccess } from "@/lib/access/pro-access-server";

export async function ArchetypesView({ state, period }: { state: StatsUrlState; period: string | null }) {
  const { userId } = await auth();
  const canAccessCup = await getServerProPlotAccess(userId);

  return <ArchetypesFrame period={period} season={state.season} competition={canAccessCup && state.competition === "cup" ? "cup" : "nrl"} cupAccessToken={canAccessCup ? createArchetypesCupToken() : null} />;
}
