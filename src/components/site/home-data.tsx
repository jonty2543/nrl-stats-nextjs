import { HomeRetry } from "./home-retry";
import Link from "next/link";
import { loadDraw2026Data, normaliseTeamKey } from "@/lib/draw/load-draw-2026";
import { selectHomeFixtures } from "@/lib/site/home-fixtures";
import { formatKickoff, formatKickoffTime, sydneyZoneLabel } from "@/lib/site/kickoff-time";
import { DataState } from "@/components/site/ui";

/** Next round of NRL fixtures, falling through to next season's draw once this one is over. */
async function loadUpcomingRound() {
  const now = new Date();
  const year = Number(new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", year: "numeric" }).format(now));
  for (const season of [year, year + 1]) {
    const draw = await loadDraw2026Data(season);
    const current = selectHomeFixtures(draw.rows, now);
    if (current) return { season, current, teamLogos: draw.teamLogos };
  }
  return null;
}

export async function HomeUpcomingMatches() {
  let upcoming;
  try {
    upcoming = await loadUpcomingRound();
  } catch (error) {
    console.warn("Home fixtures unavailable.", error);
    return <DataState>Fixtures are unavailable right now. <HomeRetry /></DataState>;
  }

  if (!upcoming) {
    return <DataState>No upcoming fixtures yet. <Link href="/matches">See past results</Link></DataState>;
  }

  const { season, current, teamLogos } = upcoming;
  const roundHref = `/matches?competition=nrl&year=${season}&round=${encodeURIComponent(current.roundLabel)}`;
  return (
    <div className="home-upcoming">
      <p className="home-upcoming-label">{season} {current.roundLabel}</p>
      <ul className="home-upcoming-list">
        {current.fixtures.map((fixture) => (
          <li key={`${fixture.kickoff}-${fixture.home}`}>
            <Link href={roundHref} className="home-upcoming-match" aria-label={`${fixture.home} v ${fixture.away}, ${formatKickoff(fixture.kickoff)}`}>
              <span className="home-upcoming-teams">
                {[fixture.home, fixture.away].map((team) => {
                  const logo = teamLogos[normaliseTeamKey(team)];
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
              </span>
              <span className="home-upcoming-time">
                {formatKickoff(fixture.kickoff).split(",")[0]}
                <small>{formatKickoffTime(fixture.kickoff)} {sydneyZoneLabel(fixture.kickoff)}</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
