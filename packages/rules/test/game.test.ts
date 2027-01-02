import { expect, test } from 'vitest';
import {
  AWAY_SECONDS, CELLS, cellsOf, createGame, DEFAULT_SETTINGS, FLEET, GRACE_MS, isLegal, otherOf, PAUSE_SECONDS, PAUSES, randomFleet, readAction, readSettings, restoreGame, SOLO_SETTINGS, step, viewFor, wakeAt,
  type Fleet, type Game, type GameEvent, type Player, type Settings,
} from '../src/index.ts';
import { seeded } from './seeded.ts';

/** Rows A to E, each ship from the first column: 0-4, 10-13, 20-22, 30-32, 40-41. */
const ROWS: Fleet = [0, 10, 20, 30, 40].map((cell) => ({ cell, down: false }));
const SHIP_CELLS = ROWS.flatMap((berth, ship) => cellsOf(FLEET[ship]!.length, berth)!);

/** Stands in for the server: stores the game as text, and checks every view after every step. */
class Host {
  now = 1_000_000;
  stored: string;
  readonly random;
  constructor(settings: Partial<Settings> = {}, seed = 1) {
    this.random = seeded(seed);
    this.stored = JSON.stringify(createGame({ ...DEFAULT_SETTINGS, ...settings }, { now: this.now, randomInt: this.random }));
    this.check();
  }
  get game(): Game { return JSON.parse(this.stored) as Game; }
  run(event: GameEvent) {
    const before = this.game, out = step(before, event, { now: this.now, randomInt: this.random });
    expect(JSON.stringify(before)).toBe(this.stored); // the one passed in is never touched
    if (!out.tell) expect(out.game).toBe(before);
    this.stored = JSON.stringify(out.game);
    expect(JSON.parse(this.stored)).toStrictEqual(out.game);
    this.check();
    return out.error ?? (out.tell ? 'done' : 'ignored');
  }
  /** Moving the ships of a player that the other one has not found must not change what the other one is sent. */
  check() {
    const g = this.game;
    if (g.phase === 'finished') return;
    for (const you of [0, 1] as const) {
      const side = g.sides[otherOf(you)], text = JSON.stringify(viewFor(g, you));
      const hit = side.shots.filter((cell) => side.fleet.some((b, i) => cellsOf(FLEET[i]!.length, b)!.includes(cell)));
      if (hit.length) continue;
      const fleet = Array.from({ length: 50 }, (_, i) => randomFleet(seeded(i))).find((f) => !f.some((b, i) => cellsOf(FLEET[i]!.length, b)!.some((c) => side.shots.includes(c))));
      if (!fleet) continue;
      const twin = this.game;
      twin.sides[otherOf(you)].fleet = fleet;
      expect(JSON.stringify(viewFor(twin, you))).toBe(text);
    }
  }
  place(player: Player, ready = true, fleet = ROWS) { return this.run({ type: 'action', player, action: { type: 'place', fleet, ready } }); }
  fire(player: Player, cell: number, turn = this.game.turn) { return this.run({ type: 'action', player, action: { type: 'fire', turn, cell } }); }
  wake() {
    this.now = wakeAt(this.game)!;
    expect(this.run({ type: 'wake' })).toBe('done');
    expect(wakeAt(this.game) ?? Infinity).toBeGreaterThan(this.now);
  }
}
const battle = (settings: Partial<Settings> = {}) => {
  const h = new Host(settings);
  h.place(0);
  h.place(1);
  expect(h.game.phase).toBe('battle');
  return h;
};

test('a fleet must fit, and the ships may touch but not overlap', () => {
  expect(isLegal(ROWS)).toBe(true);
  const move = (ship: number, cell: number, down = false) => ROWS.map((b, i) => (i === ship ? { cell, down } : b));
  expect(isLegal(move(0, 5))).toBe(true); // F1 to J1
  expect(isLegal(move(0, 6))).toBe(false); // would run into the next row
  expect(isLegal(move(4, 89, true))).toBe(true);
  expect(isLegal(move(4, 99, true))).toBe(false);
  expect(isLegal(move(4, 32, true))).toBe(false); // over the submarine
  expect(isLegal(move(4, -1))).toBe(false);
  expect(isLegal(ROWS.slice(1))).toBe(false);
  for (let seed = 0; seed < 300; seed++) expect(isLegal(randomFleet(seeded(seed)))).toBe(true);
});

test('both place at the same time, may take it back, and the battle begins with the second one', () => {
  const h = new Host();
  expect(h.place(0, true, ROWS.map((b) => ({ ...b, cell: 0 })))).toBe('bad-fleet');
  expect(h.place(0)).toBe('done');
  expect(viewFor(h.game, 1).seas[0]).toMatchObject({ ready: true, fleet: null });
  expect(h.place(0, false)).toBe('done');
  expect(h.place(1)).toBe('done');
  expect(h.game.phase).toBe('place');
  expect(h.fire(0, 50)).toBe('ignored');
  h.place(0);
  expect(h.game).toMatchObject({ phase: 'battle', turn: 1, moves: [{ type: 'ready', player: 0 }, { type: 'began' }] });
  expect(h.place(0)).toBe('ignored');
});

test('shots: turns, hits, misses and sinking', () => {
  const h = battle(), a = h.game.current, b = otherOf(a);
  expect(h.fire(b, 0)).toBe('not-your-turn');
  expect(h.fire(a, 0)).toBe('done');
  expect(h.game).toMatchObject({ current: b, moves: [{ type: 'fired', player: a, cell: 0, hit: true, sunk: null, auto: false }] });
  expect(h.fire(a, 1, 1)).toBe('ignored'); // late: meant for the turn before
  h.fire(b, 99);
  expect(h.game.moves).toMatchObject([{ hit: false, sunk: null }]);
  expect(h.fire(a, 0)).toBe('already-fired');
  h.fire(a, 40);
  h.fire(b, 98);
  h.fire(a, 41);
  expect(h.game.moves).toMatchObject([{ cell: 41, hit: true, sunk: 4 }]);
  const sea = viewFor(h.game, a).seas[b];
  expect(sea).toMatchObject({ fleet: null, hits: [0, 40, 41], misses: [], sunk: [null, null, null, null, ROWS[4]] });
  expect(viewFor(h.game, a).seas[a]).toMatchObject({ fleet: ROWS, hits: [], misses: [99, 98] });
});

test('whoever sinks the whole fleet wins, and then all is shown', () => {
  const h = battle(), a = h.game.current, b = otherOf(a);
  SHIP_CELLS.forEach((cell, i) => {
    expect(h.game.phase).toBe('battle');
    h.fire(a, cell);
    if (i < SHIP_CELLS.length - 1) h.fire(b, 99 - i);
  });
  expect(h.game).toMatchObject({ phase: 'finished', winner: a, deadline: null });
  expect(viewFor(h.game, b).seas[a].fleet).toEqual(ROWS);
  expect(wakeAt(h.game)).toBeNull();
  expect(h.fire(b, 50)).toBe('ignored');
});

test('with `again`, a hit gives another shot and a miss does not', () => {
  const h = battle({ again: 1 }), a = h.game.current;
  h.fire(a, 0);
  expect(h.game).toMatchObject({ current: a, turn: 2 });
  h.fire(a, 99);
  expect(h.game.current).toBe(otherOf(a));
});

test('the clock places, shoots and always ends the match', () => {
  const h = new Host({}, 7);
  expect(wakeAt(h.game)).toBe(h.now + 90_000 + GRACE_MS);
  expect(h.run({ type: 'wake' })).toBe('ignored'); // too early
  h.wake();
  expect(h.game.phase).toBe('battle');
  let shots = 0;
  while (h.game.phase === 'battle') { h.wake(); shots++; expect(h.game.moves[0]).toMatchObject({ type: 'fired', auto: true }); }
  expect(shots).toBeLessThanOrEqual(CELLS * 2);
  for (const { shots: cells } of h.game.sides) expect(new Set(cells).size).toBe(cells.length);
});

test('no clock against the computer', () => {
  const h = battle(SOLO_SETTINGS);
  expect(wakeAt(h.game)).toBeNull();
  // But nobody waits for an absent one, and coming back stops that clock.
  h.run({ type: 'presence', player: h.game.current, present: false });
  expect(h.game.deadline).toBe(h.now + AWAY_SECONDS * 1000);
  h.run({ type: 'presence', player: h.game.current, present: true });
  expect(wakeAt(h.game)).toBeNull();
});

test('someone away holds nobody up, and with both away the game stands still', () => {
  const h = new Host();
  h.place(0);
  h.run({ type: 'presence', player: 1, present: false });
  expect(h.game.phase).toBe('battle');
  while (h.game.current !== 1) h.fire(0, 99);
  expect(h.game.deadline).toBe(h.now + AWAY_SECONDS * 1000);
  h.run({ type: 'presence', player: 0, present: false });
  expect(wakeAt(h.game)).toBeNull();
  h.now += 500_000;
  h.run({ type: 'presence', player: 1, present: true });
  expect(h.game.deadline).toBe(h.now + 30_000);
  h.run({ type: 'presence', player: 0, present: true });
  // Dropping and coming back is no way to think longer.
  h.run({ type: 'presence', player: 1, present: false });
  h.run({ type: 'presence', player: 1, present: true });
  expect(h.game.deadline).toBe(h.now + AWAY_SECONDS * 1000);
});

test('leaving for good gives the other one the match', () => {
  const h = battle();
  h.run({ type: 'leave', player: 0 });
  expect(h.game).toMatchObject({ phase: 'finished', winner: 1, moves: [{ type: 'left', player: 0 }] });
  expect(h.run({ type: 'leave', player: 1 })).toBe('ignored');
});

test('a pause stops the clock, and only who asked for it ends it early', () => {
  const h = battle(), { current, turn } = h.game, other = otherOf(current), pause = (player: Player, on: boolean) => h.run({ type: 'action', player, action: { type: 'pause', on } });
  h.now += 12_000;
  expect(pause(other, true)).toBe('done');
  expect(viewFor(h.game, current)).toMatchObject({ deadline: null, paused: { by: other, until: h.now + PAUSE_SECONDS * 1000 }, pauses: PAUSES });
  expect(pause(current, true)).toBe('ignored');
  expect(pause(current, false)).toBe('ignored');
  expect(h.run({ type: 'action', player: current, action: { type: 'fire', turn, cell: 99 } })).toBe('ignored');
  h.now += 60_000;
  expect(h.run({ type: 'wake' })).toBe('ignored');
  expect(pause(other, false)).toBe('done');
  expect(h.game).toMatchObject({ turn, paused: null, deadline: h.now + 18_000 });
  // Ends by itself, with a moment to come back, and not more often than allowed.
  h.now += 17_000;
  for (let n = 1; n < PAUSES; n++) expect(pause(other, true)).toBe('done');
  h.now = wakeAt(h.game)!;
  expect(h.run({ type: 'wake' })).toBe('done');
  expect(h.game).toMatchObject({ turn, paused: null, deadline: h.now + 5_000 });
  expect(pause(other, true)).toBe('ignored');
  expect(viewFor(h.game, other).pauses).toBe(0);
});

test('coming, going and leaving during a pause', () => {
  const h = battle(), { current, turn } = h.game, pause = (on: boolean) => h.run({ type: 'action', player: current, action: { type: 'pause', on } });
  pause(true);
  h.run({ type: 'presence', player: current, present: false });
  expect(h.game.deadline).toBeNull();
  h.run({ type: 'presence', player: otherOf(current), present: false });
  expect(wakeAt(h.game)).toBeNull();
  h.now += 500_000;
  h.run({ type: 'presence', player: otherOf(current), present: true });
  expect(h.run({ type: 'wake' })).toBe('done');
  expect(h.game).toMatchObject({ turn, paused: null, deadline: h.now + AWAY_SECONDS * 1000 });
  h.run({ type: 'presence', player: current, present: true });
  pause(true);
  h.run({ type: 'leave', player: current });
  expect(h.game).toMatchObject({ phase: 'finished', paused: null, winner: otherOf(current) });
});

test('a pause while placing: ships stay where they were put, and the battle waits', () => {
  const h = new Host(), place = (player: Player) => h.run({ type: 'action', player, action: { type: 'place', fleet: ROWS, ready: true } });
  place(0);
  h.run({ type: 'action', player: 0, action: { type: 'pause', on: true } });
  expect(place(1)).toBe('done');
  expect(h.game).toMatchObject({ phase: 'place', sides: [{ ready: true }, { ready: false, fleet: ROWS }] });
  h.run({ type: 'presence', player: 1, present: false });
  expect(h.game.phase).toBe('place');
  h.run({ type: 'action', player: 0, action: { type: 'pause', on: false } });
  expect(h.game.phase).toBe('battle');
});

test('a match kept before there was a pause goes on', () => {
  const { paused, pauses, ...old } = battle(SOLO_SETTINGS).game;
  expect(restoreGame(old)).toEqual({ ...old, paused, pauses });
});

test('what comes from outside', () => {
  const place = { type: 'place', fleet: ROWS, ready: true };
  expect(readAction({ ...place, x: 1, fleet: ROWS.map((b) => ({ ...b, y: 2 })) })).toEqual(place);
  expect(readAction({ type: 'fire', turn: 3, cell: 99, x: 1 })).toEqual({ type: 'fire', turn: 3, cell: 99 });
  for (const bad of [null, 'fire', {}, { type: 'fire', turn: 1 }, { type: 'fire', turn: 1, cell: 100 }, { type: 'fire', turn: 1, cell: 1.5 }, { type: 'fire', turn: 1, cell: '1' },
    { ...place, ready: 1 }, { ...place, fleet: [] }, { ...place, fleet: [...ROWS, ROWS[0]] }, { ...place, fleet: [null, ...ROWS.slice(1)] }, { type: 'pause' }, { type: 'pause', on: 1 }, { type: 'win' }]) expect(readAction(bad)).toBeNull();
  expect(readSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  for (const bad of [null, SOLO_SETTINGS, { ...DEFAULT_SETTINGS, turn: 11 }, { ...DEFAULT_SETTINGS, again: 2 }, { turn: 30 }]) expect(readSettings(bad)).toBeNull();
});
