export interface HomeFixture {
  round: number;
  roundLabel?: string;
  kickoff: string;
  home: string;
  away: string;
}

export interface HomeFixtureRound<T extends HomeFixture> {
  round: number;
  roundLabel: string;
  fixtures: T[];
}

/** A game is treated as still part of "this round" for this long after kick-off. */
const GAME_WINDOW_MS = 2 * 60 * 60 * 1000;

/**
 * The round Home should show: the round of the next fixture that hasn't
 * finished, with every fixture in that round. Null once the draw is over.
 */
export function selectHomeFixtures<T extends HomeFixture>(fixtures: readonly T[], now: Date): HomeFixtureRound<T> | null {
  const timed = fixtures
    .map((fixture) => ({ fixture, time: new Date(fixture.kickoff).getTime() }))
    .filter((entry) => Number.isFinite(entry.time))
    .sort((left, right) => left.time - right.time);

  const next = timed.find((entry) => entry.time + GAME_WINDOW_MS > now.getTime());
  if (!next) return null;

  const round = next.fixture.round;
  return {
    round,
    roundLabel: next.fixture.roundLabel || `Round ${round}`,
    fixtures: timed.filter((entry) => entry.fixture.round === round).map((entry) => entry.fixture),
  };
}
