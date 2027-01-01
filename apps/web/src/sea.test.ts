import { expect, test } from 'vitest';
import { isLegal, type Fleet } from '@batalha-naval/rules';
import { nameOf, newShots, settle } from './sea.ts';

const fleet: Fleet = [{ cell: 0, down: false }, { cell: 10, down: false }, { cell: 20, down: false }, { cell: 30, down: false }, { cell: 40, down: false }];
const quiet = { hits: [], misses: [], sunk: [null, null, null, null, null] };

test('cells have names', () => expect([0, 9, 12, 99].map(nameOf)).toEqual(['A1', 'J1', 'C2', 'J10']));

test('only shots not shown yet are news, and the last hit on a ship sinks it', () => {
  const shown = { ...quiet, hits: [40], misses: [7] };
  expect(newShots(shown, { hits: [40, 41], misses: [7, 8], sunk: [null, null, null, null, fleet[4]!] })).toEqual([
    { cell: 8, hit: false, sunk: null }, { cell: 41, hit: true, sunk: 4 },
  ]);
  expect(newShots(shown, shown)).toEqual([]);
});

test('a ship goes where it was dropped, or as near as it fits', () => {
  expect(settle(fleet, 4, { cell: 77, down: false })[4]).toEqual({ cell: 77, down: false });
  // Over another ship, and off the edge.
  for (const berth of [{ cell: 1, down: false }, { cell: 99, down: false }, { cell: 95, down: true }]) {
    const next = settle(fleet, 4, berth);
    expect(isLegal(next)).toBe(true);
    expect(next[4]!.down).toBe(berth.down);
  }
  expect(settle(fleet, 4, { cell: 99, down: false })[4]).toEqual({ cell: 98, down: false });
});

test('takes no shot from a hit that turned into water', () => {
  const sunk = [null, null, null, null, null];
  expect(newShots({ hits: [5], misses: [], sunk }, { hits: [], misses: [5, 7], sunk })).toEqual([{ cell: 7, hit: false, sunk: null }]);
});
