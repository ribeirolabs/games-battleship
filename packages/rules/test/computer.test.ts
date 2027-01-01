import { expect, test } from 'vitest';
import { aim, createGame, randomFleet, SOLO_SETTINGS, step, viewFor, type Game, type Level } from '../src/index.ts';
import { seeded } from './seeded.ts';

/** How many shots the computer needs to sink a fleet, alone against a sea that never shoots back. */
function shotsToWin(level: Level, seed: number): number {
  const randomInt = seeded(seed), env = { now: 0, randomInt };
  let game: Game = createGame(SOLO_SETTINGS, env);
  for (const player of [0, 1] as const) game = step(game, { type: 'action', player, action: { type: 'place', fleet: randomFleet(randomInt), ready: true } }, env).game;
  for (let shots = 1; ; shots++) {
    game = { ...game, current: 1 };
    const out = step(game, { type: 'action', player: 1, action: { type: 'fire', turn: game.turn, cell: aim(viewFor(game, 1), level, randomInt) } }, env);
    expect(out.error).toBeNull();
    if (out.game.phase === 'finished') return shots;
    game = out.game;
  }
}
const average = (level: Level): number => Array.from({ length: 60 }, (_, seed) => shotsToWin(level, seed)).reduce((a, b) => a + b) / 60;

test('the computer always wins in the end, and the hard one needs far fewer shots', () => {
  const easy = average('easy'), hard = average('hard');
  expect(hard).toBeLessThan(50);
  expect(easy).toBeGreaterThan(hard + 8);
  expect(easy).toBeLessThan(80);
});
