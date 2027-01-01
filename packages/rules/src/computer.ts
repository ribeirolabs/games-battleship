import { berthsFor, CELLS, cellsOf, FLEET, SIZE, type RandomInt } from './board.ts';
import { around, canHide, HAND_SIZE, manoeuvresFor, squareAt, type Card, type Play } from './cards.ts';
import { otherOf, type Action } from './game.ts';
import type { GameView } from './view.ts';

/** easy: shoots anywhere, and around what it hit. hard: shoots where the ships still afloat fit in the most ways. */
export type Level = 'easy' | 'hard';
export const LEVELS: readonly Level[] = ['easy', 'hard'];

/** Where the computer shoots. It gets the same view as a person in its place and nothing else, so it can't cheat, and it has nothing to remember. */
export function aim(view: GameView, level: Level, randomInt: RandomInt): number {
  const { hits, sunk, seen } = view.seas[otherOf(view.you)];
  const shown = seen.filter((s) => s.ship && !s.old).map((s) => s.cell);
  if (shown.length) return shown[randomInt(shown.length)]!;
  const misses = waterIn(view);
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

/** Cells of the other's sea where there is surely no ship. What was shown before a ship moved counts for nothing. */
const waterIn = (view: GameView): number[] => {
  const { misses, seen } = view.seas[otherOf(view.you)];
  return [...misses, ...seen.filter((s) => !s.ship && !s.old).map((s) => s.cell)];
};

/** What the computer does now, in its turn or while placing, or null when it is not its time. Like `aim`, it only knows its own view. */
export function decide(view: GameView, level: Level, randomInt: RandomInt): Action | null {
  const mine = view.seas[view.you], { turn, cards } = view;
  // Its fleet is already at random.
  if (view.phase === 'place') return mine.ready ? null : { type: 'place', fleet: mine.fleet!, ready: true };
  if (turn?.player !== view.you) return null;
  if (cards?.offer) return choose(cards.offer.id, cards.offer.cards, cards.hand, level, randomInt);
  if (cards && turn.mayPlay) for (const card of cards.hand) {
    const play = planCard(view, card, level, randomInt);
    if (play) return { type: 'card', turn: turn.id, play };
  }
  return { type: 'fire', turn: turn.id, cell: aim(view, level, randomInt) };
}

/** easy takes any. hard takes the one it makes most of, and swaps a worse one for it. */
function choose(offer: number, cards: Card[], hand: Card[], level: Level, randomInt: RandomInt): Action {
  const worth = (card: Card) => WORTH.indexOf(card), byWorth = (a: Card, b: Card) => worth(b) - worth(a);
  const card = level === 'easy' ? cards[randomInt(cards.length)]! : [...cards].sort(byWorth)[0]!;
  if (hand.length < HAND_SIZE) return { type: 'pick', offer, card, drop: null };
  const worst = [...hand].sort(byWorth).at(-1)!;
  return worth(card) > worth(worst) ? { type: 'pick', offer, card, drop: worst } : { type: 'pick', offer, card: null, drop: null };
}
/** From least to most, by how often it won in simulated matches where only one side got that card. */
const WORTH: readonly Card[] = ['mines', 'mirror', 'sonar', 'salvo', 'manoeuvre'];

/** How to play this card now, or null to keep it. */
function planCard(view: GameView, card: Card, level: Level, randomInt: RandomInt): Play | null {
  const mine = view.seas[view.you], theirs = view.seas[otherOf(view.you)];
  const own = { fleet: mine.fleet!, shots: [...mine.hits, ...mine.misses], traps: mine.traps };
  const pick = <T>(from: T[]): T | undefined => from[randomInt(from.length)];
  const all = Array.from({ length: CELLS }, (_, cell) => cell);
  const known = new Set([...theirs.hits, ...waterIn(view), ...theirs.seen.filter((s) => !s.old).map((s) => s.cell)]);
  const unknownIn = (cells: number[]) => cells.filter((cell) => !known.has(cell)).length;
  /** Those that would show the most. */
  const widest = (cells: number[], shows: (cell: number) => number[]) => {
    const most = Math.max(...cells.map((cell) => unknownIn(shows(cell))));
    return cells.filter((cell) => unknownIn(shows(cell)) === most);
  };
  switch (card) {
    case 'salvo':
      return { card };
    case 'mirror': {
      const free = all.filter((cell) => canHide(own, cell)), cell = pick(level === 'easy' ? free : widest(free, around));
      return cell === undefined ? null : { card, cell };
    }
    case 'mines': {
      const free = all.filter((cell) => canHide(own, cell)), first = pick(free), second = pick(free.filter((cell) => cell !== first));
      return first === undefined || second === undefined ? null : { card, cells: [first, second] };
    }
    case 'manoeuvre': {
      const ways = FLEET.flatMap((_, ship) => manoeuvresFor(own, ship).map((berth) => ({ ship, berth }))), way = pick(ways);
      return way ? { card, ...way } : null;
    }
    case 'sonar': {
      // With a ship already found, a shot is worth more.
      const sunk = theirs.sunk.reduce((sum, berth, ship) => sum + (berth ? FLEET[ship]!.length : 0), 0);
      if (theirs.hits.length > sunk || theirs.seen.some((s) => s.ship && !s.old)) return null;
      const squares = all.filter((cell) => squareAt(cell));
      return { card, cell: pick(level === 'easy' ? squares : widest(squares, (cell) => squareAt(cell)!))! };
    }
  }
}

function neighbours(cell: number): number[] {
  const column = cell % SIZE;
  return [cell - SIZE, cell + SIZE, ...(column > 0 ? [cell - 1] : []), ...(column < SIZE - 1 ? [cell + 1] : [])];
}
