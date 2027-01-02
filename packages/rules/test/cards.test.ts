import { expect, test } from 'vitest';
import {
  canHide, CARDS, createGame, decide, DEFAULT_SETTINGS, FLEET, manoeuvresFor, otherOf, readAction, restoreGame, shipAt, SOLO_SETTINGS, step, viewFor, wakeAt,
  type Action, type Card, type Fleet, type Game, type GameEvent, type Play, type Player, type Settings,
} from '../src/index.ts';
import { seeded } from './seeded.ts';

/** Rows 1 to 5, each ship from the first column: 0-4, 10-13, 20-22, 30-32, 40-41. */
const ROWS: Fleet = [0, 10, 20, 30, 40].map((cell) => ({ cell, down: false }));

/** In battle, with player 0 to shoot and these cards in hand. */
class Match {
  game: Game;
  readonly random = seeded(3);
  constructor(hand: Card[] = [], settings: Partial<Settings> = {}) {
    this.game = createGame({ ...SOLO_SETTINGS, cards: 1, ...settings }, { now: 0, randomInt: this.random });
    for (const player of [0, 1] as const) this.act(player, { type: 'place', fleet: ROWS, ready: true });
    this.game.current = 0;
    this.game.sides[0].hand = hand;
  }
  run(event: GameEvent, now = 0) {
    const out = step(this.game, event, { now, randomInt: this.random });
    this.game = out.game;
    return out.error ?? (out.tell ? 'done' : 'ignored');
  }
  act(player: Player, action: Action) { return this.run({ type: 'action', player, action }); }
  fire(player: Player, cell: number) { return this.act(player, { type: 'fire', turn: this.game.turn, cell }); }
  play(player: Player, play: Play) { return this.act(player, { type: 'card', turn: this.game.turn, play }); }
  view(player: Player) { return viewFor(this.game, player); }
  /** Types of the last moves as this player hears them. */
  heard(player: Player) { return this.view(player).moves.map((m) => m.type); }
}

test('every fifth miss brings a card at random, straight into the hand, and only its owner sees which', () => {
  const m = new Match();
  for (let i = 0; i < 4; i++) { m.fire(0, 99 - i); m.fire(1, i % 2 ? 99 - i : i); }
  expect(m.view(0).cards).toEqual({ hand: [], offer: null, misses: 4 });
  m.fire(0, 90);
  const { hand, offer, misses } = m.view(0).cards!;
  expect([hand.length, offer, misses]).toEqual([1, null, 0]);
  expect(m.view(0).moves).toMatchObject([{ type: 'fired' }, { type: 'dealt', player: 0, card: hand[0], full: false }]);
  expect(m.view(1)).toMatchObject({ choosing: null, turn: { player: 1 }, seas: [{ cards: 1 }, {}], moves: [{ type: 'fired' }, { type: 'dealt', card: null, full: false }] });
  expect(JSON.stringify(m.view(1))).not.toContain(hand[0]);
  expect(m.fire(1, 50)).toBe('done');
});

test('all cards come, but never one that is in the hand', () => {
  const came = new Set<Card>(), m = new Match();
  for (let i = 0; i < 60; i++) {
    Object.assign(m.game, { current: 0, sides: [{ ...m.game.sides[0], hand: ['sonar'], misses: 4 }, { ...m.game.sides[1], shots: [] }] });
    m.fire(0, 99);
    came.add(m.view(0).cards!.hand[1]!);
  }
  expect([...came].sort()).toEqual(CARDS.filter((c) => c !== 'sonar').sort());
});

test('with a full hand the game waits until they swap one or keep both', () => {
  for (const drop of ['sonar', null] as const) {
    const m = new Match(['salvo', 'sonar']);
    m.game.sides[0].misses = 4;
    m.fire(0, 99);
    const { id, card } = m.view(0).cards!.offer!, swap = (player: Player, offer: number, out: Card | null) => m.act(player, { type: 'swap', offer, drop: out });
    expect(['salvo', 'sonar']).not.toContain(card);
    expect(m.view(0).choosing).toBe(0);
    expect(m.view(1)).toMatchObject({ choosing: 0, turn: { player: 1 }, cards: { offer: null } });
    expect(JSON.stringify(m.view(1))).not.toContain(card);
    expect(decide(m.view(1), 'hard', m.random)).toBeNull();
    expect(m.fire(1, 50)).toBe('ignored');
    expect(swap(1, id, null)).toBe('ignored');
    expect(swap(0, id + 1, null)).toBe('ignored');
    expect(swap(0, id, card)).toBe('no-card');
    expect(swap(0, id, drop)).toBe('done');
    expect(m.view(0)).toMatchObject({ choosing: null, cards: { hand: ['salvo', drop ? card : 'sonar'], offer: null, misses: 0 } });
    expect(m.view(1).moves).toEqual([{ type: 'swapped', player: 0, took: drop !== null }]);
    expect(m.fire(1, 50)).toBe('done');
  }
});

test('the clock while a card comes in, and while one is swapped', () => {
  const online = { ...DEFAULT_SETTINGS, cards: 1 }, m = new Match([], online);
  m.game.sides[0].misses = 4;
  m.fire(0, 99);
  expect(m.game.deadline).toBe(34_000);
  const full = new Match(['salvo', 'sonar'], online);
  full.game.sides[0].misses = 4;
  full.fire(0, 99);
  expect(full.game.deadline).toBe(24_000);
  // Away, they are not waited for. Out of time, the hand stays and the other one's turn starts afresh.
  full.run({ type: 'presence', player: 0, present: false });
  expect(full.game.deadline).toBe(5_000);
  const at = wakeAt(full.game)!;
  full.run({ type: 'wake' }, at);
  expect(full.view(1)).toMatchObject({ choosing: null, turn: { player: 1 }, deadline: at + 30_000, seas: [{ cards: 2 }, {}], moves: [{ type: 'swapped', took: false }] });
});

test('a match kept from when two cards were offered goes on, with a card at the next miss', () => {
  const m = new Match(), old = JSON.parse(JSON.stringify(m.game));
  Object.assign(old, { v: 2, moves: [{ type: 'offered', player: 0 }] });
  Object.assign(old.sides[0], { offer: { id: 1, cards: ['salvo', 'sonar'] }, offers: 1 });
  m.game = restoreGame(old)!;
  expect(m.view(0)).toMatchObject({ choosing: null, cards: { offer: null, misses: 5 }, moves: [] });
  m.fire(0, 99);
  expect(m.view(0).cards!.hand).toHaveLength(1);
});

test('the classic game has no cards', () => {
  const m = new Match([], { cards: 0 });
  for (let i = 0; i < 12; i++) m.fire((i % 2) as Player, 99 - i);
  expect(m.view(0)).toMatchObject({ cards: null, turn: { mayPlay: false, shots: 1 } });
  expect(m.play(0, { card: 'salvo' })).toBe('no-card');
});

test('one card each turn, in your own turn, before the shot', () => {
  const m = new Match(['salvo', 'mirror']);
  expect(m.play(1, { card: 'salvo' })).toBe('not-your-turn');
  expect(m.play(0, { card: 'sonar', cell: 0 })).toBe('no-card');
  expect(m.play(0, { card: 'salvo' })).toBe('done');
  expect(m.view(0).turn).toMatchObject({ player: 0, mayPlay: false, shots: 2 });
  expect(m.play(0, { card: 'mirror', cell: 99 })).toBe('card-used');
  m.fire(0, 99);
  expect(m.view(0).turn).toMatchObject({ player: 0, mayPlay: false, shots: 1 });
  expect(m.play(0, { card: 'mirror', cell: 99 })).toBe('card-used');
  m.fire(0, 98);
  expect(m.view(0).turn).toMatchObject({ player: 1, mayPlay: true, shots: 1 });
});

test('a salvo adds its shot after those won by hitting', () => {
  const m = new Match(['salvo'], { again: 1 });
  m.play(0, { card: 'salvo' });
  m.fire(0, 0);
  expect(m.view(0).turn).toMatchObject({ player: 0, mayPlay: false, shots: 2 });
  m.fire(0, 99);
  m.fire(0, 1);
  expect(m.game.current).toBe(0);
  m.fire(0, 98);
  expect(m.game.current).toBe(1);
});

test('mirror: a shot there shows the 3 by 3 around the same cell, without hitting', () => {
  const m = new Match(['mirror']);
  expect(m.play(0, { card: 'mirror', cell: 4 })).toBe('bad-target'); // on a ship
  expect(m.play(0, { card: 'mirror', cell: 5 })).toBe('done');
  expect(m.view(0).seas[0].traps).toEqual([{ kind: 'mirror', cell: 5, sprung: false }]);
  expect(m.view(1)).toMatchObject({ seas: [{ traps: [] }, {}], moves: [{ type: 'card', card: null, hid: true }] });
  m.fire(0, 3);
  m.fire(1, 5);
  for (const player of [0, 1] as const) {
    expect(m.view(player).moves).toMatchObject([
      { type: 'fired', hit: false }, { type: 'mirror', player: 0, cell: 5 },
      { type: 'revealed', player: 0, by: 'mirror', cells: [{ cell: 4, ship: true }, { cell: 5, ship: false }, { cell: 6 }, { cell: 14, ship: false }, { cell: 15 }, { cell: 16 }] },
    ]);
    expect(m.view(player).seas[1].seen).toHaveLength(6);
    expect(m.view(player).seas[0].traps).toEqual([{ kind: 'mirror', cell: 5, sprung: true }]);
  }
  expect(m.view(0).seas[1].hits).toEqual([3]);
  m.fire(0, 4);
  expect(m.view(0).seas[1]).toMatchObject({ hits: [3, 4] });
  expect(m.view(0).seas[1].seen.map((s) => s.cell)).not.toContain(4);
});

test('mines: two, and whoever shoots at one loses the next turn', () => {
  const m = new Match(['mines', 'mines']);
  m.game.sides[0].traps = [{ kind: 'mirror', cell: 90 }];
  m.game.sides[0].shots = [91];
  for (const cells of [[80, 80], [80, 90], [80, 91], [80, 0]] as [number, number][]) expect(m.play(0, { card: 'mines', cells })).toBe('bad-target');
  expect(m.play(0, { card: 'mines', cells: [80, 81] })).toBe('done');
  m.fire(0, 99);
  m.fire(1, 80);
  expect(m.heard(1)).toEqual(['fired', 'mine']);
  expect(m.view(0).seas[1].skip).toBe(true);
  expect(m.view(1).seas[0].traps).toEqual([{ kind: 'mine', cell: 80, sprung: true }]);
  m.fire(0, 98);
  expect(m.game.moves).toMatchObject([{ type: 'fired' }, { type: 'skipped', player: 1 }]);
  expect(m.view(0)).toMatchObject({ turn: { player: 0, mayPlay: true }, seas: [{}, { skip: false }] });
  m.fire(0, 97);
  expect(m.game.current).toBe(1);
});

test('mines on both sides never leave anyone without a turn', () => {
  const m = new Match();
  m.game.sides[0].traps = [{ kind: 'mine', cell: 80 }];
  m.game.sides[1].traps = [{ kind: 'mine', cell: 80 }];
  m.fire(0, 80);
  m.fire(1, 80);
  expect(m.game.moves.map((x) => x.type)).toEqual(['fired', 'mine', 'skipped', 'skipped']);
  expect(m.game).toMatchObject({ current: 0, mayPlay: true, sides: [{ skip: false }, { skip: false }] });
});

test('manoeuvre: a ship hit once goes elsewhere, mended, and the old hit becomes water', () => {
  const m = new Match(['manoeuvre']);
  m.game.sides[0].traps = [{ kind: 'mine', cell: 70 }];
  m.game.sides[0].shots = [0, 20, 21, 60];
  const to = (ship: number, cell: number, down = false) => m.play(0, { card: 'manoeuvre', ship, berth: { cell, down } });
  expect(to(1, 50)).toBe('bad-target'); // never hit
  expect(to(2, 50)).toBe('bad-target'); // hit twice
  expect(to(0, 0)).toBe('bad-target'); // where it was hit
  expect(to(0, 60)).toBe('bad-target'); // someone shot there
  expect(to(0, 70)).toBe('bad-target'); // over its own mine
  expect(to(0, 11, true)).toBe('bad-target'); // over other ships
  expect(to(0, 96)).toBe('bad-target'); // out of the sea
  expect(to(0, 1)).toBe('done'); // partly where it was
  expect(m.game.current).toBe(1);
  const sea = m.view(1).seas[0];
  expect(sea).toMatchObject({ hits: [20, 21], misses: [0, 60], fleet: null });
  expect(m.view(1).moves).toEqual([{ type: 'card', player: 0, card: 'manoeuvre', hid: false }, { type: 'moved', player: 0, cell: 0 }]);
});

/** Player 1 was shown `cells` of the sea of player 0, whose ship 0 was hit at 0 and now goes to `to`. */
function moveAfter(cells: number[], by: 'mirror' | 'sonar', to: number) {
  const m = new Match(['manoeuvre']), me = m.game.sides[0];
  me.shots = [0];
  me.seen = cells.map((cell) => ({ cell, ship: shipAt(me.fleet, cell) !== null, open: by === 'mirror', moved: 0 }));
  const before = m.view(1).seas[0].seen;
  expect(m.play(0, { card: 'manoeuvre', ship: 0, berth: { cell: to, down: false } })).toBe('done');
  return { m, before, after: m.view(1).seas[0].seen };
}

test('what a mirror showed before a ship moved stays as it was, marked old', () => {
  const { before, after } = moveAfter([1, 2, 91], 'mirror', 90);
  expect(after).toEqual(before.map((s) => ({ ...s, old: true })));
});

test('a sonar stays on: a ship that moves in shows, one that moves out is water, and its owner hears nothing', () => {
  const into = moveAfter([80, 81, 90, 91], 'sonar', 90);
  expect(into.before.map((s) => s.ship)).toEqual([false, false, false, false]);
  expect(into.after).toEqual([80, 81, 90, 91].map((cell) => ({ cell, ship: cell >= 90, old: false })));
  expect(into.m.view(0).seas[0].seen).toEqual([]);
  const out = moveAfter([1, 2], 'sonar', 90);
  expect(out.before.every((s) => s.ship)).toBe(true);
  expect(out.after).toEqual([1, 2].map((cell) => ({ cell, ship: false, old: false })));
});

test('sonar: shows a 2 by 2 in place of the shot, and the other one never learns where', () => {
  const m = new Match(['sonar', 'sonar']);
  for (const cell of [9, 90]) expect(m.play(0, { card: 'sonar', cell })).toBe('bad-target');
  expect(m.play(0, { card: 'sonar', cell: 41 })).toBe('done');
  expect(m.view(0).seas[1].seen).toEqual([41, 42, 51, 52].map((cell) => ({ cell, ship: cell === 41, old: false })));
  expect(m.view(0).seas[1]).toMatchObject({ hits: [], misses: [] });
  expect(m.view(1).moves).toEqual([{ type: 'card', player: 0, card: 'sonar', hid: false }]);
  expect(m.view(1).seas[1].seen).toEqual([]);
  expect(m.game.current).toBe(1);
});

test('the clock goes on with cards: no more time for playing one, and a fresh start for the second shot', () => {
  const m = new Match(['salvo'], DEFAULT_SETTINGS);
  m.game.settings.cards = 1;
  const { deadline } = m.game;
  m.play(0, { card: 'salvo' });
  expect(m.game.deadline).toBe(deadline);
  const at = wakeAt(m.game)!;
  m.run({ type: 'wake' }, at);
  expect(m.game).toMatchObject({ current: 0, deadline: at + 30_000, moves: [{ type: 'fired', auto: true }] });
});

test('whole matches by the computer: always legal, always end, and no secret ever reaches the other one', () => {
  const played = new Set<Card>();
  for (let seed = 0; seed < 24; seed++) {
    const randomInt = seeded(seed), env = { now: 0, randomInt }, level = seed % 2 ? 'hard' : 'easy';
    let game = createGame({ ...SOLO_SETTINGS, cards: 1, again: seed % 3 ? 0 : 1 }, env);
    for (let steps = 0; game.phase !== 'finished'; steps++) {
      expect(steps).toBeLessThan(600);
      const player: Player = game.phase === 'place' ? (game.sides[0].ready ? 1 : 0) : viewFor(game, 0).choosing ?? game.current;
      const action = decide(viewFor(game, player), level, randomInt)!;
      expect(readAction(JSON.parse(JSON.stringify(action)))).toEqual(action);
      const out = step(game, { type: 'action', player, action }, env);
      expect(out).toMatchObject({ error: null, tell: true });
      game = out.game;
      if (action.type === 'card') played.add(action.play.card);
      if (game.phase === 'finished') break;
      for (const you of [0, 1] as const) {
        // The same game with the other's secrets changed must look the same.
        const twin = JSON.parse(JSON.stringify(game)) as Game, them = twin.sides[otherOf(you)];
        them.hand = them.hand.map(() => 'mines');
        them.offer = them.offer && { id: 77, card: 'salvo' };
        them.misses = 3;
        them.traps = them.traps.filter((t) => them.shots.includes(t.cell));
        twin.sides[you].seen = twin.sides[you].seen.filter((s) => s.open);
        for (const move of twin.moves) if (move.player !== you && ((move.type === 'card' && move.hid) || move.type === 'dealt')) move.card = 'mines';
        expect(viewFor(twin, you)).toEqual(viewFor(game, you));
      }
      for (const side of game.sides) {
        const cells = side.fleet.flatMap((b, i) => Array.from({ length: FLEET[i]!.length }, (_, k) => b.cell + k * (b.down ? 10 : 1)));
        expect(new Set(cells).size).toBe(17);
        expect(side.traps.some((t) => cells.includes(t.cell))).toBe(false);
        expect(side.hand.length).toBeLessThanOrEqual(2);
      }
    }
  }
  expect([...played].sort()).toEqual([...CARDS].sort());
});

test('helpers for the screen', () => {
  const m = new Match();
  m.game.sides[0].shots = [40, 50];
  expect(canHide(m.game.sides[0], 51)).toBe(true);
  expect(canHide(m.game.sides[0], 50)).toBe(false);
  expect(manoeuvresFor(m.game.sides[0], 0)).toEqual([]);
  expect(manoeuvresFor(m.game.sides[0], 4)).toContainEqual({ cell: 41, down: true });
  expect(manoeuvresFor(m.game.sides[0], 4)).not.toContainEqual({ cell: 40, down: false });
});

test('cards from outside', () => {
  const card = (play: unknown) => readAction({ type: 'card', turn: 1, play });
  expect(card({ card: 'mines', cells: [1, 2], x: 1 })).toEqual({ type: 'card', turn: 1, play: { card: 'mines', cells: [1, 2] } });
  expect(readAction({ type: 'swap', offer: 1, drop: null, x: 1 })).toEqual({ type: 'swap', offer: 1, drop: null });
  for (const bad of [null, 'salvo', {}, { card: 'shield' }, { card: 'mirror' }, { card: 'sonar', cell: 100 }, { card: 'mines', cells: [1] }, { card: 'mines', cells: [1, 2, 3] },
    { card: 'mines', cells: [1, '2'] }, { card: 'manoeuvre', ship: 5, berth: ROWS[0] }, { card: 'manoeuvre', ship: '0', berth: ROWS[0] }, { card: 'manoeuvre', ship: 0, berth: { cell: 1 } }]) expect(card(bad)).toBeNull();
  for (const bad of [{ offer: 1 }, { offer: '1', drop: null }, { offer: 1, drop: 'shield' }]) expect(readAction({ type: 'swap', ...bad })).toBeNull();
});
