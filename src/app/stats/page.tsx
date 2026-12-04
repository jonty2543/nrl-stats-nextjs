import type { Metadata } from "next";
import { fetchAvailableYears } from "@/lib/supabase/queries";
import { PageHeader, SectionTabs } from "@/components/site/ui";
import {
  STATS_VIEWS,
  STATS_VIEW_LABELS,
  parseStatsUrlState,
  statsHref,
  type SearchParamsRecord,
  type StatsView,
} from "@/lib/site/stats-url";
import { ArchetypesView } from "./_views/archetypes";
import { PlayersView } from "./_views/players";
import { PlotsView } from "./_views/plots";
import { RankingsView } from "./_views/rankings";
import { TeamsView } from "./_views/teams";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Stats — Short Side NRL",
  description: "NRL player and team statistics, plots, rankings and archetypes.",
};

const TITLES: Record<StatsView, string> = {
  players: "Player stats",
  teams: "Team stats",
  plots: "Plots",
  rankings: "Rankings",
  archetypes: "Archetypes",
};

const DESCRIPTIONS: Record<StatsView, string> = {
  players: "Sort and filter player statistics by season, team and position.",
  teams: "Team statistics for and against, by season.",
  plots: "Compare players and teams on any two statistics with interactive plots.",
  rankings: "Where each player ranks across the competition, stat by stat.",
  archetypes: "Group players by how they play, not just where they line up.",
};

export default async function StatsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const [params, seasons] = await Promise.all([searchParams, fetchAvailableYears()]);
  const state = parseStatsUrlState(params, seasons);

  return (
    <>
      <SectionTabs
        label="Stats views"
        tabs={STATS_VIEWS.map((view) => ({
          label: STATS_VIEW_LABELS[view],
          href: statsHref({ view, season: state.season }),
          active: view === state.view,
        }))}
      />
      <PageHeader title={TITLES[state.view]} description={DESCRIPTIONS[state.view]} />
      {state.view === "players" ? <PlayersView season={state.season} /> : null}
      {state.view === "teams" ? <TeamsView season={state.season} /> : null}
      {state.view === "plots" ? <PlotsView /> : null}
      {state.view === "rankings" ? <RankingsView /> : null}
      {state.view === "archetypes" ? <ArchetypesView /> : null}
    </>
  );
}
