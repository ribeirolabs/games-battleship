import { DEFAULT_SETTINGS, randomFleet, type Action } from '@batalha-naval/rules';
import type { Seat } from '@ribeirolabs/multiplayer';
import { expect, test } from 'vitest';
import { game, type RoomState } from './room.ts';

const env = (now = 0) => ({ now, random: () => 0.3 });
const seat = (id: string): Seat => ({ id, name: `P${id}`, isCreator: id === '1' });
const ok = <T extends object>(result: T | { refused: string }): T => {
  if ('refused' in result) throw new Error(result.refused);
  return result as T;
};
const lobby = (n: number): RoomState => {
  let state = game.create(env());
  for (let i = 1; i <= n; i++) state = ok(game.seat(state, { type: 'joined', id: String(i), name: `P${i}` }, env()));
  return state;
};
const playing = () => ok(game.act(lobby(2), { type: 'start' }, seat('1'), env()));
const fleet = randomFleet(() => 0);

test('entering', () => {
  expect(game.seat(lobby(1), { type: 'joined', id: '9', name: 'p1' }, env())).toEqual({ refused: 'name-taken' });
  expect(game.seat(playing(), { type: 'joined', id: '9', name: 'Bia' }, env())).toEqual({ refused: 'started' });
  expect(ok(game.seat(lobby(2), { type: 'left', id: '1' }, env())).people.map((p) => p.id)).toEqual(['2']);
});

test('only the host starts and sets the rules, and only in the lobby', () => {
  const state = lobby(2), settings = { ...DEFAULT_SETTINGS, again: 1 };
  expect(game.act(state, { type: 'start' }, seat('2'), env())).toBe(state);
  expect(game.act(state, { type: 'settings', settings }, seat('2'), env())).toBe(state);
  expect(ok(game.act(state, { type: 'settings', settings }, seat('1'), env())).settings.again).toBe(1);
  expect(game.act(lobby(1), { type: 'start' }, seat('1'), env())).toEqual({ refused: 'too-few-players' });
  const match = playing();
  expect(game.act(match, { type: 'settings', settings }, seat('1'), env())).toBe(match);
  expect(game.act(match, { type: 'again' }, seat('1'), env())).toBe(match);
});

test('each sees only their own fleet, and refusals reach whoever asked', () => {
  let state = playing();
  for (const id of ['1', '2']) state = ok(game.act(state, { type: 'play', action: { type: 'place', fleet, ready: true } }, seat(id), env()));
  const match = game.view(state, seat('2'), 0).match!;
  expect(match).toMatchObject({ you: 1, phase: 'battle', seas: [{ fleet: null }, { fleet }] });
  const turn = match.turn!, waiting = seat(turn.player === 0 ? '2' : '1');
  const fire = (t: number): Action => ({ type: 'fire', turn: t, cell: 99 });
  expect(game.act(state, { type: 'play', action: fire(turn.id) }, waiting, env())).toEqual({ refused: 'not-your-turn' });
  expect(game.act(state, { type: 'play', action: fire(99) }, waiting, env())).toBe(state);
});

test('actions from outside', () => {
  const action: Action = { type: 'fire', turn: 1, cell: 5 };
  expect(game.readAction({ type: 'play', action, x: 1 })).toEqual({ type: 'play', action });
  expect(game.readAction({ type: 'settings', settings: DEFAULT_SETTINGS })).toEqual({ type: 'settings', settings: DEFAULT_SETTINGS });
  for (const bad of [null, 'start', {}, { type: 'play' }, { type: 'play', action: {} }, { type: 'settings', settings: { turn: 1 } }, { type: 'win' }]) expect(game.readAction(bad)).toBeNull();
});

test('away and back reach the rules, and a removed player loses', () => {
  let state = ok(game.seat(playing(), { type: 'away', id: '1' }, env()));
  expect(state.match!.sides.map((s) => s.present)).toEqual([false, true]);
  expect(game.players(state)[0]).toEqual({ id: '1', away: true });
  state = ok(game.seat(state, { type: 'back', id: '1' }, env()));
  state = ok(game.seat(state, { type: 'removed', id: '1' }, env()));
  expect(game.view(state, seat('2'), 0).match).toMatchObject({ you: 1, winner: 1 });
  state = ok(game.act(state, { type: 'again' }, { ...seat('2'), isCreator: true }, env()));
  expect(state).toMatchObject({ match: null, people: [{ id: '2' }] });
});

test('the clock always moves on', () => {
  let state = playing();
  while (state.match!.phase !== 'finished') {
    const at = game.wakeAt(state)!;
    state = game.wake(state, env(at));
    expect(game.wakeAt(state) ?? Infinity).toBeGreaterThan(at);
  }
});
