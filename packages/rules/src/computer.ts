import { berthsFor, CELLS, cellsOf, FLEET, SIZE, type RandomInt } from './board.ts';
import { otherOf } from './game.ts';
import type { GameView } from './view.ts';

/** easy: shoots anywhere, and around what it hit. hard: shoots where the ships still afloat fit in the most ways. */
export type Level = 'easy' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'hard'];

/** Where the computer shoots. It gets the same view as a person in its place and nothing else, so it can't cheat, and it has nothing to remember. */
export function aim(view: GameView, level: Level, randomInt: RandomInt): number {
  const { hits, misses, sunk } = view.seas[otherOf(view.you)];
  const down = new Set(sunk.flatMap((berth, ship) => (berth ? cellsOf(FLEET[ship]!.length, berth)! : [])));
  /** Hits on ships still afloat. */
  const open = new Set(hits.filter((cell) => !down.has(cell)));
  const tried = new Set([...hits, ...misses]);
  const free = Array.from({ length: CELLS }, (_, cell) => cell).filter((cell) => !tried.has(cell));
  const pick = (cells: number[]): number => cells[randomInt(cells.length)]!;

  if (level === 'easy') {
    const near = free.filter((cell) => neighbours(cell).some((next) => open.has(next)));
    return pick(near.length ? near : free);
  }

  const score = new Map(free.map((cell) => [cell, 0]));
  const water = new Set(misses);
  FLEET.forEach(({ length }, ship) => {
    if (sunk[ship]) return;
    for (const { cells } of berthsFor(length, (cell) => water.has(cell) || down.has(cell))) {
      const explains = cells.filter((cell) => open.has(cell)).length;
      // A berth over more hits outweighs any number of berths over fewer.
      if (explains || !open.size) for (const cell of cells) if (score.has(cell)) score.set(cell, score.get(cell)! + 1000 ** explains);
    }
  });
  const best = Math.max(...score.values());
  return pick(free.filter((cell) => score.get(cell) === best));
}

function neighbours(cell: number): number[] {
  const column = cell % SIZE;
  return [cell - SIZE, cell + SIZE, ...(column > 0 ? [cell - 1] : []), ...(column < SIZE - 1 ? [cell + 1] : [])];
}
