import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"
import { HomeFixtures, HomeLeaders, HomeFantasy } from "@/components/site/home-data"
import { ArrowIcon, DataState, ImageSlot, PanelHeading, SitePage } from "@/components/site/ui"
import "./home.css"

export const metadata: Metadata = {
  title: "Short Side NRL — Betting, stats and fantasy for rugby league",
  description: "NRL betting models against bookmaker odds, player and team stats, fantasy projections, fixtures and team lists.",
}

// Served from cache for everyone; fixtures and leaders refresh every few minutes.
export const revalidate = 300

const features = [
  {
    href: "/betting",
    title: "Betting",
    description: "Compare bookmaker prices with Short Side's models across head-to-head, line, total and try scorer markets.",
    action: "View betting",
    image: "Betting preview",
  },
  {
    href: "/stats?view=plots",
    title: "Stats",
    description: "See who is getting through the work, breaking the line and producing when it matters. Compare players and teams, form, rankings and archetypes.",
    action: "View stats",
    image: "Stats plots preview",
  },
  {
    href: "/fantasy",
    title: "Fantasy",
    description: "Price, breakeven, projection, recent form and game logs before you buy, hold or sell, with trade ratings bringing it together.",
    action: "View fantasy",
    image: "Fantasy preview",
  },
  {
    href: "/matches",
    title: "Matches",
    description: "Fixtures and results by round, with named teams, injuries and how each matchup shapes up.",
    action: "View matches",
    image: "Matches preview",
  },
]

export default function HomePage() {
  return (
    <SitePage className="home-page">
      <header className="home-intro">
        <div className="home-intro-copy">
          <h1>
            Smarter analysis for <span>Rugby League</span>
          </h1>
          <p>Betting models, player and team statistics, interactive plots and fantasy projections for every NRL round.</p>
          <Link className="site-primary-action" href="/stats">
            Explore stats <ArrowIcon />
          </Link>
        </div>
        <ImageSlot className="home-intro-visual" label="Hero image" ratio="16 / 9" />
      </header>

      <Suspense
        fallback={
          <section className="site-panel home-fixtures" aria-labelledby="home-fixtures-title">
            <PanelHeading id="home-fixtures-title" title="This round" />
            <DataState loading>Loading fixtures…</DataState>
          </section>
        }
      >
        <HomeFixtures />
      </Suspense>

      <div className="home-grid">
        <div className="home-features">
          {features.map((feature) => (
            <section className="site-panel home-feature" key={feature.href}>
              <div className="home-feature-copy">
                <h2>{feature.title}</h2>
                <p>{feature.description}</p>
                <Link className="site-text-action" href={feature.href}>
                  {feature.action} <ArrowIcon />
                </Link>
              </div>
              <ImageSlot label={feature.image} ratio="4 / 3" />
            </section>
          ))}
        </div>
        <div className="home-sidebar">
        <Suspense
          fallback={
            <aside className="site-panel home-leaders" aria-labelledby="home-leaders-title">
              <PanelHeading id="home-leaders-title" title="Competition leaders" />
              <DataState loading>Loading player stats…</DataState>
            </aside>
          }
        >
          <HomeLeaders />
        </Suspense>
        <Suspense fallback={<aside className="site-panel" aria-label="Fantasy watchlist"><DataState loading>Loading Fantasy…</DataState></aside>}>
          <HomeFantasy />
        </Suspense>
        </div>
      </div>
    </SitePage>
  )
}
