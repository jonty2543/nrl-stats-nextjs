import type { BettingMarket, BettingOddsRow, BettingOddsSnapshot, BettingOddsTable } from "./types";

const TABLES: Record<BettingMarket, BettingOddsTable> = {
  H2H: "NRL Odds", Line: "NRL Line Odds", Margin: "NRL Margin Odds", Total: "NRL Total Odds", Tryscorer: "NRL Tryscorers",
};

function exampleRow(market: BettingMarket, date: string, match: string, result: string, model: number, bestPrice: number, value: number | null = null): BettingOddsRow {
  const price = (difference: number) => Math.round((bestPrice - difference) * 100) / 100;
  return {
    table: TABLES[market], market, date, match, result, value, model,
    bestBookie: "Pointsbet", bestPrice, marketPercentage: 100 / bestPrice,
    Sportsbet: price(0.05), Pointsbet: bestPrice, Unibet: price(0.1),
    Palmerbet: price(0.07), Betright: price(0.03), Betr: price(0.02),
  };
}

/** Synthetic fixtures for layout previews. Dates stay ahead of the current day. */
export function createBettingPreview(now = new Date()) {
  const displayTodayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(now);
  const futureDate = (days: number) => {
    const date = new Date(`${displayTodayIso}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const snapshot: BettingOddsSnapshot = { h2h: [], line: [], margin: [], total: [], tryscorer: [], generatedAt: now.toISOString() };
  const kickoffs: Record<string, string> = {};
  const playerTeamsByName: Record<string, string> = {};
  const games = [
    { home: "Panthers", away: "Broncos", date: futureDate(1), line: 4.5, total: 40.5,
      players: [{ name: "Nathan Cleary", team: "Panthers", odds: 2.55, model: 41 }, { name: "Brian To'o", team: "Panthers", odds: 1.9, model: 55 }, { name: "Reece Walsh", team: "Broncos", odds: 2.7, model: 39 }] },
    { home: "Storm", away: "Sharks", date: futureDate(2), line: 6.5, total: 44.5,
      players: [{ name: "Ryan Papenhuyzen", team: "Storm", odds: 2.2, model: 47 }, { name: "Cameron Munster", team: "Storm", odds: 3.4, model: 31 }, { name: "Ronaldo Mulitalo", team: "Sharks", odds: 2.45, model: 42 }] },
  ];
  for (const game of games) {
    const match = `${game.home} vs ${game.away}`;
    const row = (market: BettingMarket, result: string, probability: number, odds: number, value: number | null = null) => exampleRow(market, game.date, match, result, probability, odds, value);
    snapshot.h2h.push(row("H2H", game.home, 58, 1.85), row("H2H", game.away, 42, 2.45));
    snapshot.line.push(row("Line", game.home, 52, 2, -game.line), row("Line", game.away, 48, 2.05, game.line));
    snapshot.total.push(row("Total", "Over", 52, 2, game.total), row("Total", "Under", 48, 1.95, game.total));
    snapshot.margin.push(row("Margin", `${game.home} 1-12`, 31, 3.4), row("Margin", `${game.home} 13+`, 25, 4.2), row("Margin", `${game.away} 1-12`, 26, 4), row("Margin", `${game.away} 13+`, 18, 5.8));
    for (const player of game.players) {
      snapshot.tryscorer.push(row("Tryscorer", player.name, player.model, player.odds, 1));
      snapshot.tryscorer.push(row("Tryscorer", player.name, 13, 8, 2));
      playerTeamsByName[player.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()] = player.team;
    }
    const teamKey = [game.home, game.away].map((team) => team.toLowerCase()).sort().join("|");
    kickoffs[`${game.date}|${teamKey}`] = `${game.date}T08:00:00.000Z`;
  }
  return { snapshot, displayTodayIso, tryscorerKickoffsByMatch: kickoffs, playerTeamsByName };
}
