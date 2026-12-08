import { readPreparedBettingSnapshot } from "@/lib/betting/prepared-snapshot-store"
import Image from "next/image"

export function BettingExampleCard({ teamLogos = {} }: { teamLogos?: Record<string, string> }) {
  const logo = (team: string) => teamLogos[team.toLowerCase()] ?? Object.entries(teamLogos).find(([key]) => key.toLowerCase().includes(team.toLowerCase()))?.[1]
  return (
    <article className="home-betting-example" aria-label="Example betting market: Brian To'o, one or more tries">
      <div className="home-betting-example-heading">
        <div className="home-betting-example-identity">
          <h3>Brian To&apos;o</h3>
          <span className="home-betting-example-match" title="Panthers vs Broncos" aria-label="Panthers vs Broncos">
            {["Panthers", "Broncos"].map((team, index) => <span key={team}>
              {index > 0 ? <small aria-hidden="true">vs</small> : null}
              {logo(team) ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={logo(team)} alt={team} width={16} height={16} loading="lazy" />
              ) : <small>{team === "Panthers" ? "PEN" : "BRI"}</small>}
            </span>)}
          </span>
          <span className="home-betting-example-date">07-12</span>
        </div>
        <span className="home-betting-example-stars" role="img" aria-label="Example rating: two out of three stars">
          {[0, 1, 2].map((index) => <svg key={index} viewBox="0 0 24 24" aria-hidden="true" style={{ opacity: index === 2 ? .25 : 1 }}><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.2L5.8 21 7 14.2 2 9.3l6.9-1Z" fill="currentColor" /></svg>)}
        </span>
      </div>
      <p className="home-betting-example-selection">1+ tries</p>
      <dl className="home-betting-example-prices">
        <div><dt>Model price</dt><dd>1.82</dd></div>
        <div><dt>Edge</dt><dd className="home-betting-example-edge">+2.4%</dd></div>
        <div><dt>Pointsbet</dt><dd><Image src="/logos/pointsbet.png" alt="" width={16} height={16} />1.90</dd></div>
      </dl>
      <details className="home-betting-example-explanation">
        <summary>Why this rating &amp; price comparison</summary>
        <p>In this example, the model gives a 55% chance of scoring, compared with 52.6% implied by odds of 1.90. That is a 2.4 percentage point edge. Sample prices are illustrative.</p>
      </details>
    </article>
  )
}

export async function HomeBettingExample() {
  const prepared = await readPreparedBettingSnapshot()
  return <BettingExampleCard teamLogos={{ ...prepared?.teamLogos, ...prepared?.summary.teamLogos }} />
}
