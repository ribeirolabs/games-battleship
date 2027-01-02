import { berthsFor, cellsOf, FLEET, isCell, shipAt, SIZE, type Berth, type RandomInt } from './board.ts';
import { hitsOn, otherOf, type Game, type GameRefusal, type Player, type Side } from './game.ts';

/**
 * mirror: hides in your own water. A shot there shows you the 3 by 3 around the same cell of the shooter's sea.
 * mines: two, hidden in your own water. Whoever shoots at one loses their next turn.
 * manoeuvre: a ship that was hit exactly once goes elsewhere, mended. Takes the place of the shot.
 * sonar: shows a 2 by 2 of the other's sea, and stays on: a ship that moves in or out later shows too. Takes the place of the shot.
 * salvo: one more shot this turn.
 */
export const CARDS = ['mirror', 'mines', 'manoeuvre', 'sonar', 'salvo'] as const;
export type Card = (typeof CARDS)[number];

/** So many shots in the water bring a choice of cards. */
export const MISSES_PER_CARD = 5;
export const HAND_SIZE = 2;
const OFFER_SIZE = 2;

/** A card with what it needs. */
export type Play =
  | { card: 'mirror'; cell: number }
  | { card: 'mines'; cells: [number, number] }
  | { card: 'manoeuvre'; ship: number; berth: Berth }
  /** `cell`: the top left one of the square. */
  | { card: 'sonar'; cell: number }
  | { card: 'salvo' };

/** Two different cards, of which the player may take one. Another `id` for every offer. */
export interface Offer { id: number; cards: Card[] }

/** Stays in the list after it was shot at. */
export interface Trap { kind: 'mirror' | 'mine'; cell: number }

/** A cell that was shown without a shot, as it was then. */
export interface Glimpse { cell: number; ship: boolean }

export interface StoredGlimpse extends Glimpse {
  /** The owner of the sea knows of it too: it came from a mirror, not from a sonar. */
  open: boolean;
  /** `Side.moved` at that time. When a ship has moved since, this may no longer be true. A sonar does not go by it: see `viewFor`. */
  moved: number;
}

// ---- Getting cards

export function countMiss(g: Game, player: Player, randomInt: RandomInt): void {
  if (!g.settings.cards) return;
  g.sides[player].misses++;
  deal(g, player, randomInt);
}

/** One offer at a time. Misses go on counting while the player has not chosen. */
function deal(g: Game, player: Player, randomInt: RandomInt): void {
  const me = g.sides[player];
  if (me.offer || me.misses < MISSES_PER_CARD) return;
  me.misses -= MISSES_PER_CARD;
  const deck = [...CARDS];
  const cards = Array.from({ length: OFFER_SIZE }, () => deck.splice(randomInt(deck.length), 1)[0]!);
  me.offer = { id: ++me.offers, cards };
  g.moves.push({ type: 'offered', player });
}

/** Allowed at any time in the battle, also in the other's turn, so that choosing holds nobody up. */
export function pick(g: Game, player: Player, id: number, card: Card | null, drop: Card | null, randomInt: RandomInt): 'done' | 'ignored' | GameRefusal {
  const me = g.sides[player];
  if (me.offer?.id !== id) return 'ignored';
  if (card) {
    if (!me.offer.cards.includes(card)) return 'bad-move';
    if (drop) {
      if (!me.hand.includes(drop)) return 'no-card';
      me.hand.splice(me.hand.indexOf(drop), 1);
    }
    if (me.hand.length >= HAND_SIZE) return 'hand-full';
    me.hand.push(card);
  }
  me.offer = null;
  g.moves.push({ type: 'picked', player, took: card !== null, card });
  deal(g, player, randomInt);
  return 'done';
}

// ---- Playing them

/** Plays a card of the one whose turn it is. 'spent': it took the place of the shot. */
export function playCard(g: Game, play: Play): 'free' | 'spent' | GameRefusal {
  const player = g.current, me = g.sides[player], at = me.hand.indexOf(play.card);
  if (at < 0) return 'no-card';
  if (!g.mayPlay) return 'card-used';
  if (!isPlayable(me, play)) return 'bad-target';
  me.hand.splice(at, 1);
  g.mayPlay = false;
  g.moves.push({ type: 'card', player, card: play.card, hid: play.card === 'mirror' || play.card === 'mines' });
  switch (play.card) {
    case 'mirror':
      me.traps.push({ kind: 'mirror', cell: play.cell });
      return 'free';
    case 'mines':
      me.traps.push(...play.cells.map((cell): Trap => ({ kind: 'mine', cell })));
      return 'free';
    case 'salvo':
      g.extra++;
      return 'free';
    case 'sonar':
      reveal(g, player, squareAt(play.cell)!, 'sonar');
      return 'spent';
    case 'manoeuvre': {
      const cell = cellsOf(FLEET[play.ship]!.length, me.fleet[play.ship]!)!.find((c) => me.shots.includes(c))!;
      // Nobody has shot where it goes, so from here on its old hit counts as water.
      me.fleet[play.ship] = { cell: play.berth.cell, down: play.berth.down };
      me.moved++;
      g.moves.push({ type: 'moved', player, cell });
      return 'spent';
    }
  }
}

type Own = Pick<Side, 'fleet' | 'shots' | 'traps'>;

/** Water of your own where nobody has shot and nothing is hidden. */
export const canHide = ({ fleet, shots, traps }: Own, cell: number): boolean =>
  isCell(cell) && !shots.includes(cell) && shipAt(fleet, cell) === null && !traps.some((trap) => trap.cell === cell);

/** Where a ship may go with a manoeuvre. Empty unless it was hit exactly once. */
export function manoeuvresFor(me: Own, ship: number): Berth[] {
  if (!FLEET[ship] || hitsOn(me, ship) !== 1) return [];
  return berthsFor(FLEET[ship].length, (cell) => !canHide(me, cell) && !(shipAt(me.fleet, cell) === ship && !me.shots.includes(cell))).map(({ berth }) => berth);
}

/** The cells a sonar shows, or null when the square would leave the sea. */
export const squareAt = (cell: number): number[] | null =>
  isCell(cell) && cell % SIZE < SIZE - 1 && cell < SIZE * (SIZE - 1) ? [cell, cell + 1, cell + SIZE, cell + SIZE + 1] : null;

/** The 3 by 3 around a cell, or what of it lies in the sea. */
export function around(cell: number): number[] {
  const row = Math.floor(cell / SIZE), column = cell % SIZE, cells: number[] = [];
  for (let r = Math.max(0, row - 1); r <= Math.min(SIZE - 1, row + 1); r++)
    for (let c = Math.max(0, column - 1); c <= Math.min(SIZE - 1, column + 1); c++) cells.push(r * SIZE + c);
  return cells;
}

function isPlayable(me: Side, play: Play): boolean {
  switch (play.card) {
    case 'mirror': return canHide(me, play.cell);
    case 'mines': return play.cells[0] !== play.cells[1] && play.cells.every((cell) => canHide(me, cell));
    case 'manoeuvre': return manoeuvresFor(me, play.ship).some(({ cell, down }) => cell === play.berth.cell && down === play.berth.down);
    case 'sonar': return squareAt(play.cell) !== null;
    case 'salvo': return true;
  }
}

/** What `player`'s shot in the water sets off. */
export function spring(g: Game, player: Player, cell: number): void {
  const owner = otherOf(player), trap = g.sides[owner].traps.find((t) => t.cell === cell);
  if (!trap) return;
  g.moves.push({ type: trap.kind, player: owner, cell });
  if (trap.kind === 'mirror') reveal(g, owner, around(cell), 'mirror');
  // Two mines in one turn still cost a single turn.
  else g.sides[player].skip = true;
}

/** Shows `player` these cells of the other's sea. Showing is not hitting: a ship still has to be shot. */
function reveal(g: Game, player: Player, cells: number[], by: 'mirror' | 'sonar'): void {
  const sea = g.sides[otherOf(player)];
  const shown = cells.map((cell): Glimpse => ({ cell, ship: shipAt(sea.fleet, cell) !== null }));
  sea.seen.push(...shown.map((glimpse) => ({ ...glimpse, open: by === 'mirror', moved: sea.moved })));
  g.moves.push({ type: 'revealed', player, by, cells: shown });
}
