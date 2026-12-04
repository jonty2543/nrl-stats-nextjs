import { HomeRetry } from "./home-retry";
import Link from "next/link";
import { loadDraw2026Data, normaliseTeamKey } from "@/lib/draw/load-draw-2026";
import { fetchPlayerStats, fetchAvailableYears, fetchTopWeeklyFantasyPlayerCardSummaries } from "@/lib/supabase/queries";
import { selectHomeFixtures } from "@/lib/site/home-fixtures";
import { formatKickoff, formatKickoffTime, sydneyZoneLabel } from "@/lib/site/kickoff-time";
import { DataState, Panel, PanelHeading, LockedValue } from "@/components/site/ui";
import type { PlayerStat } from "@/lib/data/types";

export async function HomeFixtures() {
  let draw;
  try {
    draw = await loadDraw2026Data();
  } catch (error) {
    console.warn("Home fixtures unavailable.", error);
    return (
      <section className="site-panel home-fixtures" aria-labelledby="home-fixtures-title">
        <PanelHeading id="home-fixtures-title" title="This round" />
        <DataState>
          Fixtures are unavailable right now. <Link href="/matches">Open Matches</Link> <HomeRetry />
        </DataState>
      </section>
    );
  }

  const current = selectHomeFixtures(draw.rows, new Date());
  if (!current) {
    return (
      <section className="site-panel home-fixtures" aria-labelledby="home-fixtures-title">
        <PanelHeading id="home-fixtures-title" title="This round">
          <Link href="/matches">All matches</Link>
        </PanelHeading>
        <DataState>
          No upcoming fixtures. The next draw will appear here once it&apos;s released. <Link href="/matches">See past results</Link>
        </DataState>
      </section>
    );
  }

  return (
    <section className="site-panel home-fixtures" aria-labelledby="home-fixtures-title">
      <PanelHeading id="home-fixtures-title" eyebrow="Fixtures" title={current.roundLabel}>
        <Link href="/matches">All matches</Link>
      </PanelHeading>
      <div className="fixture-rail" role="region" aria-label={`${current.roundLabel} fixtures`} tabIndex={0}>
        {current.fixtures.map((fixture) => (
          <Link
            key={`${fixture.kickoff}-${fixture.home}`}
            href={`/matches?competition=nrl&year=2026&round=${encodeURIComponent(current.roundLabel)}`}
            className="fixture-tile"
            aria-label={`${fixture.home} v ${fixture.away}, ${formatKickoff(fixture.kickoff)}`}
          >
            <span className="fixture-tile-meta">{formatKickoff(fixture.kickoff).split(",")[0]} · {formatKickoffTime(fixture.kickoff)} {sydneyZoneLabel(fixture.kickoff)}</span>
            {[fixture.home, fixture.away].map((team) => {
              const logo = draw.teamLogos[normaliseTeamKey(team)];
              return (
                <span className="fixture-team" key={team}>
                  {logo ? (
                    // Logos come from Supabase storage with mixed sizes; a plain img keeps them unoptimised and light.
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={logo} alt="" width={24} height={24} loading="lazy" />
                  ) : (
                    <span className="fixture-team-placeholder" aria-hidden="true" />
                  )}
                  <strong>{team}</strong>
                </span>
              );
            })}
          </Link>
        ))}
      </div>
    </section>
  );
}

interface Leader {
  name: string;
  team: string;
  games: number;
  value: number;
}

const LEADER_CATEGORIES: Array<{ key: keyof PlayerStat; label: string; average: boolean; digits: number }> = [
  { key: "Tries", label: "Tries", average: false, digits: 0 },
  { key: "All Run Metres", label: "Run metres per game", average: true, digits: 0 },
  { key: "Tackles Made", label: "Tackles per game", average: true, digits: 1 },
  { key: "Fantasy", label: "Fantasy points per game", average: true, digits: 1 },
];
const MIN_GAMES_FOR_AVERAGE = 5;

function leadersFor(rows: PlayerStat[], key: keyof PlayerStat, average: boolean): Leader[] {
  const totals = new Map<string, Leader>();
  for (const row of rows) {
    const raw = row[key];
    const value = raw == null || raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(value)) continue;
    const entry = totals.get(row.Name) ?? { name: row.Name, team: String(row.Team), games: 0, value: 0 };
    entry.games += 1;
    entry.value += value;
    entry.team = String(row.Team);
    totals.set(row.Name, entry);
  }
  return [...totals.values()]
    .filter((entry) => !average || entry.games >= MIN_GAMES_FOR_AVERAGE)
    .map((entry) => ({ ...entry, value: average ? entry.value / entry.games : entry.value }))
    .sort((left, right) => right.value - left.value)
    .slice(0, 5);
}

export async function HomeLeaders() {
  let season: string | undefined;
  let rows: PlayerStat[] = [];
  try {
    season = (await fetchAvailableYears())[0];
    rows = season ? await fetchPlayerStats([season]) : [];
  } catch (error) {
    console.warn("Home leaders unavailable.", error);
  }

  return (
    <aside className="site-panel home-leaders" aria-labelledby="home-leaders-title">
      <PanelHeading id="home-leaders-title" eyebrow={season ? `${season} season` : undefined} title="Competition leaders">
        <Link href="/stats">All stats</Link>
      </PanelHeading>
      {rows.length === 0 ? (
        <DataState>Player stats are unavailable right now. <HomeRetry /></DataState>
      ) : (
        <div className="home-leader-groups">
          {LEADER_CATEGORIES.map((category) => (
            <div key={category.label} className="home-leader-group">
              <h3>{category.label}</h3>
              <ol>
                {leadersFor(rows, category.key, category.average).map((leader) => (
                  <li key={leader.name}>
                    <span className="home-leader-name">
                      <strong>{leader.name}</strong>
                      <small>{leader.team}</small>
                    </span>
                    <span className="home-leader-value">{leader.value.toFixed(category.digits)}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}


export async function HomeFantasy() {
  let players;
  try {
    players = (await fetchTopWeeklyFantasyPlayerCardSummaries()).slice(0, 3);
  } catch {
    return <Panel as="aside" labelledBy="home-fantasy-title">
      <PanelHeading id="home-fantasy-title" title="Fantasy watchlist" />
      <DataState>Fantasy is unavailable right now. <HomeRetry /></DataState>
    </Panel>;
  }
  return <Panel as="aside" labelledBy="home-fantasy-title">
    <PanelHeading id="home-fantasy-title" title="Fantasy watchlist"><Link href="/fantasy">All players</Link></PanelHeading>
    {players.length ? <div className="home-leader-groups"><div className="home-leader-group">
      <ol>{players.map((player) => <li key={player.playerId ?? player.player}>
        <span className="home-leader-name"><strong>{player.player}</strong><small>{player.team ?? "—"} · {player.price == null ? "—" : `$${Math.round(player.price / 1000)}k`}</small></span>
        <LockedValue label="Pro projection. Open Fantasy to view your plan's values." />
      </li>)}</ol>
      <p className="site-page-description">Projections and breakevens in Fantasy.</p>
    </div></div> : <DataState>No fantasy players are available yet.</DataState>}
  </Panel>;
}
