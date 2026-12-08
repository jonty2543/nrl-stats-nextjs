import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { Suspense } from "react"
import { HomeUpcomingMatches } from "@/components/site/home-data"
import { BettingExampleCard, HomeBettingExample } from "@/components/site/home-betting-example"
import { ArrowIcon, DataState, SitePage } from "@/components/site/ui"
import "./home.css"

export const metadata: Metadata = {
  title: "Short Side NRL — Betting, stats and fantasy for rugby league",
  description: "NRL betting models against bookmaker odds, player and team stats, fantasy projections, fixtures and team lists.",
}

// Served from cache for everyone; fixtures and leaders refresh every few minutes.
export const revalidate = 300

export default function HomePage() {
  return (
    <SitePage className="home-page">
      <header className="home-intro">
        <div className="home-intro-copy">
          <h1>
            Smarter analysis for <span>Rugby League</span>
          </h1>
          <p>Betting models, player and team statistics, interactive plots and fantasy projections for every NRL round.</p>
        </div>
        <div className="home-intro-visual">
          <Image
            src="/nrl_players.jpg"
            alt="NRL players on the field"
            width={1173}
            height={660}
            sizes="(min-width: 1440px) 680px, (min-width: 901px) 50vw, (min-width: 768px) 680px, 100vw"
            loading="eager"
            fetchPriority="high"
          />
        </div>
      </header>

      <section className="site-panel home-betting-feature" aria-labelledby="home-betting-title">
        <div className="home-betting-copy">
          <h2 id="home-betting-title">Betting</h2>
          <p>Compare bookmaker prices with Short Side&apos;s models across head-to-head, line, total and try scorer markets.</p>
          <Link className="site-text-action" href="/betting">View betting <ArrowIcon /></Link>
        </div>
        <Suspense fallback={<BettingExampleCard />}><HomeBettingExample /></Suspense>
      </section>

      <section className="site-panel home-stats" aria-labelledby="home-stats-title">
        <div className="home-stats-heading">
          <div>
            <h2 id="home-stats-title">Stats</h2>
            <p>Compare player and team statistics, track recent form and explore rankings, tackle breaks and playing styles with interactive plots.</p>
          </div>
          <Link className="site-text-action" href="/stats?view=plots">View stats <ArrowIcon /></Link>
        </div>
        <div className="home-stats-previews">
          <Link href="/stats?view=plots" className="home-stats-preview">
            <Image src="/images/home/stats-radar.png" alt="Radar chart comparing run metres, tackle breaks, offloads, tries and try assists" width={890} height={794} sizes="(max-width: 767px) 100vw, 33vw" />
          </Link>
          <Link href="/stats?view=plots" className="home-stats-preview">
            <Image src="/images/home/stats-tackle-breaks.png" alt="Player distribution of tackle breaks per 80 minutes" width={960} height={622} sizes="(max-width: 767px) 100vw, 33vw" />
          </Link>
          <Link href="/stats?view=plots" className="home-stats-preview">
            <Image src="/images/home/stats-playstyle.png" alt="Player playing styles plotted by creativity and kicking" width={866} height={730} sizes="(max-width: 767px) 100vw, 33vw" />
          </Link>
        </div>
      </section>

      <section className="site-panel home-fantasy" aria-labelledby="home-fantasy-feature-title">
        <div className="home-stats-heading">
          <div>
            <h2 id="home-fantasy-feature-title">Fantasy</h2>
            <p>Price, breakeven, projection, recent form and game logs before you buy, hold or sell.</p>
          </div>
          <Link className="site-text-action" href="/fantasy">View fantasy <ArrowIcon /></Link>
        </div>
        <div className="home-fantasy-body">
          <Link href="/fantasy" className="home-fantasy-preview">
            <Image src="/images/home/fantasy-ratings.png" alt="Trade ratings for a player: overall, popularity, value, keeper, role, form, breakeven and availability" width={852} height={346} sizes="(max-width: 900px) 100vw, 55vw" />
          </Link>
          <dl className="home-fantasy-points">
            <div><dt>Trade ratings</dt><dd>Star ratings for value, role, form, breakeven and availability, rolled into one overall score.</dd></div>
            <div><dt>Projections</dt><dd>Projected scores, breakevens and price changes for the upcoming round.</dd></div>
            <div><dt>Game logs</dt><dd>Round-by-round scores, minutes and opponents, with rolling averages and form plots.</dd></div>
          </dl>
        </div>
      </section>

      <section className="site-panel home-feature" aria-labelledby="home-matches-title">
        <div className="home-feature-copy">
          <h2 id="home-matches-title">Matches</h2>
          <p>Fixtures and results by round, with named teams, injuries and how each matchup shapes up.</p>
          <Link className="site-text-action" href="/matches">
            View matches <ArrowIcon />
          </Link>
        </div>
        <Suspense fallback={<DataState loading>Loading fixtures…</DataState>}>
          <HomeUpcomingMatches />
        </Suspense>
      </section>
    </SitePage>
  )
}
