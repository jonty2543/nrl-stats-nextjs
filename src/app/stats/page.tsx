import Link from "next/link";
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
  compare: "Compare",
  hub: "Stats hub",
  plots: "Plots",
  rankings: "Rankings",
  archetypes: "Archetypes",
};

const DESCRIPTIONS: Record<StatsView, string> = {
  players: "Sort and filter player statistics by season, team and position.",
  teams: "Team statistics for and against, by season.",
  compare: "Compare two players or teams, their form and their strengths.",
  hub: "Find the right tool for your next rugby league question.",
  plots: "Compare players and teams on any two statistics with interactive plots.",
  rankings: "Where each player ranks across the competition, stat by stat.",
  archetypes: "Group players by how they play, not just where they line up.",
};

export default async function StatsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams;
  const competition = parseStatsUrlState(params, []).competition;
  const seasons = await fetchAvailableYears(competition);
  const state = parseStatsUrlState(params, seasons);

  const viewKey = state.view;
  const compareTeams = params.entity === "teams";

  return (
    <>
      <SectionTabs
        label="Stats views"
        tabs={STATS_VIEWS.filter((view) => view !== "hub").map((view) => ({
          label: STATS_VIEW_LABELS[view],
          href: statsHref({ ...state, view, sort: view === state.view ? state.sort : null }),
          active: view === state.view,
        }))}
      />
      {state.view !== "plots" ? <PageHeader title={TITLES[state.view]} /> : null}
      {state.view === "players" ? <PlayersView key={viewKey} state={state} /> : null}
      {state.view === "teams" ? <TeamsView key={viewKey} state={state} /> : null}
      {state.view === "compare" ? <>
        <SectionTabs label="Compare" className="stats-entity-switch" tabs={[
          { label: "Players", href: statsHref({ ...state, view: "compare" }), active: !compareTeams },
          { label: "Teams", href: `${statsHref({ ...state, view: "compare" })}&entity=teams`, active: compareTeams },
        ]} />
        {compareTeams ? <TeamsView key={`${viewKey}:teams`} state={state} comparisonMode /> : <PlayersView key={`${viewKey}:players`} state={state} comparisonMode />}
      </> : null}
      {state.view === "hub" ? <div className="stats-hub-grid">{STATS_VIEWS.filter((view) => view !== "hub").map((view) => (
        <Link className="site-panel stats-hub-tool" href={statsHref({ ...state, view, sort: null })} key={view}>
          <h2>{TITLES[view]}</h2><p>{DESCRIPTIONS[view]}</p>
        </Link>
      ))}</div> : null}
      {state.view === "plots" ? <PlotsView key={viewKey} state={state} /> : null}
      {state.view === "rankings" ? <RankingsView key={viewKey} state={state} /> : null}
      {state.view === "archetypes" ? <ArchetypesView state={state} period={typeof params.period === "string" ? params.period : null} /> : null}
    </>
  );
}
