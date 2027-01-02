import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FLEET, SOLO_SETTINGS } from '@batalha-naval/rules';
import { newMatch, playLocal } from './local.ts';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test('a whole match against the computer, kept and taken up again half way', () => {
  let match = playLocal(newMatch(SOLO_SETTINGS, 'hard'));
  const fleet = match.view().seas[0].fleet!;
  expect(match.view()).toMatchObject({ phase: 'place', you: 0, seas: [{ ready: false }, { ready: true, fleet: null }] });
  match.act({ type: 'place', fleet, ready: true });
  expect(match.view().phase).toBe('battle');

  let told = 0;
  for (let cell = 0; match.view().phase === 'battle'; cell++) {
    if (cell === 10) {
      const kept = JSON.parse(JSON.stringify(match.standing()));
      match.stop();
      vi.advanceTimersByTime(60_000);
      expect(match.standing()).toEqual(kept);
      match = playLocal(kept);
      match.subscribe(() => told++);
    }
    // The computer never shoots in your turn, and always shoots in its own.
    while (match.view().turn?.player === 1) vi.advanceTimersByTime(100);
    const { turn } = match.view();
    if (!turn) break;
    vi.advanceTimersByTime(60_000);
    expect(match.view().turn).toEqual(turn);
    match.act({ type: 'fire', turn: turn.id, cell });
    expect(match.problem()).toBeNull();
    if (match.view().turn) { match.act({ type: 'fire', turn: match.view().turn!.id, cell: 99 }); expect(match.problem()).toBe('not-your-turn'); }
  }
  const { winner, seas } = match.view();
  expect(seas[winner === 0 ? 1 : 0].sunk.filter(Boolean)).toHaveLength(FLEET.length);
  expect(told).toBeGreaterThan(0);
  expect(vi.getTimerCount()).toBe(0);
});

test('with the cards, the computer swaps and plays them one step at a time', () => {
  const match = playLocal(newMatch({ ...SOLO_SETTINGS, cards: 1 }, 'hard')), heard = new Set<string>();
  match.subscribe(() => match.view().moves.forEach((m) => { if (m.player === 1) heard.add(m.type); }));
  match.act({ type: 'place', fleet: match.view().seas[0].fleet!, ready: true });
  for (let cell = 0; match.view().phase === 'battle';) {
    const { turn, choosing, cards } = match.view();
    if (choosing === 0) { match.act({ type: 'swap', offer: cards!.offer!.id, drop: null }); continue; }
    if (choosing === 1 || turn?.player !== 0) { vi.advanceTimersByTime(100); continue; }
    match.act({ type: 'fire', turn: turn.id, cell: cell++ });
    expect(match.problem()).toBeNull();
  }
  for (const type of ['dealt', 'card', 'fired']) expect(heard).toContain(type);
});

test('with a clock, the match goes on by itself', () => {
  const match = playLocal(newMatch({ place: 30, turn: 10, again: 1, cards: 1 }, 'easy'));
  vi.advanceTimersByTime(3 * 60 * 60_000);
  expect(match.view().phase).toBe('finished');
});

test('paused, the computer waits for as long as it takes', () => {
  const match = playLocal(newMatch(SOLO_SETTINGS, 'easy'));
  match.act({ type: 'place', fleet: match.view().seas[0].fleet!, ready: true });
  for (let cell = 0; match.view().turn!.player === 0; cell++) match.act({ type: 'fire', turn: match.view().turn!.id, cell });
  const { turn } = match.view();
  match.act({ type: 'pause', on: true });
  vi.advanceTimersByTime(60 * 60_000);
  expect(match.view()).toMatchObject({ turn, paused: { by: 0, until: null }, pauses: null });
  match.act({ type: 'pause', on: false });
  vi.advanceTimersByTime(2_000);
  expect(match.view().turn).not.toEqual(turn);
});
