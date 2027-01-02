import { FLEET, shipAt, type Berth, type Fleet } from './board.ts';
import type { Card, Glimpse, Offer, Trap } from './cards.ts';
import { choosing, isSunk, pausesLeft, type Game, type Move, type Phase, type Player, type Side } from './game.ts';
import type { Settings } from './settings.ts';

/** One player's sea, as both may know it, plus `fleet` for whoever may see it. */
export interface SeaView {
  /** Null while it is hidden from you: the other's, until the match is over. */
  fleet: Fleet | null;
  /** Cells that were shot at. */
  hits: number[];
  misses: number[];
  /** One for each ship, in the order of FLEET: where it lies once it went down, or null while it is afloat. */
  sunk: (Berth | null)[];
  present: boolean;
  ready: boolean;
  /**
   * Cells shown by a card and not shot at yet: what you were shown of the other's sea, or what you know they were shown of yours.
   * What a sonar shows is always as it is now. `old`: shown by a mirror, and a ship has moved since, so it may have changed.
   */
  seen: (Glimpse & { old: boolean })[];
  /** All of them in your own sea. In the other's only those that were shot at, until the match is over. */
  traps: (Trap & { sprung: boolean })[];
  /** How many cards this player holds. */
  cards: number;
  /** Loses the next turn. */
  skip: boolean;
}

/** The game as one player may see it. */
export interface GameView {
  you: Player;
  phase: Phase;
  settings: Settings;
  /** By player: `seas[you]` is yours. */
  seas: [SeaView, SeaView];
  /** In `battle` only. */
  turn: {
    id: number;
    player: Player;
    /** They may still play a card. */
    mayPlay: boolean;
    /** Shots left, this one included. */
    shots: number;
  } | null;
  /** The game waits for this player to choose what to give up for a new card. */
  choosing: Player | null;
  /** Your cards. null in a match without them. `misses`: how many of MISSES_PER_CARD towards the next one. */
  cards: { hand: Card[]; offer: Offer | null; misses: number } | null;
  /** Server time, ms. */
  deadline: number | null;
  /** The game stands still until `by` goes on, or until then (server time, ms). */
  paused: { by: Player; until: number | null } | null;
  /** How many times you may still pause. null: no limit. */
  pauses: number | null;
  /** In `finished`. */
  winner: Player | null;
  moves: Move[];
}

/** Built field by field, so nothing gets out by accident. */
export function viewFor(g: Game, you: Player): GameView {
  const sea = (player: Player): SeaView => {
    const side = g.sides[player], isHit = (cell: number) => shipAt(side.fleet, cell) !== null;
    return {
      fleet: player === you || g.phase === 'finished' ? side.fleet : null,
      hits: side.shots.filter(isHit),
      misses: side.shots.filter((cell) => !isHit(cell)),
      sunk: FLEET.map((_, ship) => (isSunk(side, ship) ? side.fleet[ship]! : null)),
      present: side.present,
      ready: side.ready,
      seen: glimpses(side, player === you),
      traps: side.traps.map((trap) => ({ ...trap, sprung: side.shots.includes(trap.cell) })).filter((trap) => player === you || trap.sprung || g.phase === 'finished'),
      cards: side.hand.length,
      skip: side.skip,
    };
  };
  const { hand, offer, misses } = g.sides[you];
  return {
    you,
    phase: g.phase,
    settings: g.settings,
    seas: [sea(0), sea(1)],
    turn: g.phase === 'battle' ? { id: g.turn, player: g.current, mayPlay: g.settings.cards === 1 && g.mayPlay, shots: g.extra + 1 } : null,
    choosing: choosing(g),
    cards: g.settings.cards ? { hand, offer, misses } : null,
    deadline: g.deadline,
    paused: g.paused && { by: g.paused.by, until: g.paused.until },
    pauses: pausesLeft(g, you),
    winner: g.winner,
    moves: g.moves.flatMap((move) => tellable(move, you)),
  };
}

/** Each cell that was shown: as it is now under a sonar, which stays on, or else as it was the last time. The owner of the sea must not notice where a sonar looked, not even by a newer look at the same cell. */
function glimpses({ fleet, seen, shots, moved }: Side, own: boolean): SeaView['seen'] {
  const last = new Map(seen.filter((s) => (!own || s.open) && !shots.includes(s.cell)).map((s) => [s.cell, s]));
  const watched = new Set(own ? [] : seen.filter((s) => !s.open).map((s) => s.cell));
  return [...last.values()].map(({ cell, ship, moved: then }) => (watched.has(cell) ? { cell, ship: shipAt(fleet, cell) !== null, old: false } : { cell, ship, old: then < moved }));
}

/** A move as `you` may hear of it: whole, without its secret, or not at all. */
function tellable(move: Move, you: Player): Move[] {
  if (move.player === you) return [move];
  if (move.type === 'dealt') return [{ ...move, card: null }];
  // What they do next gives away the others anyway: only what was hidden stays a secret.
  if (move.type === 'card') return [{ ...move, card: move.hid ? null : move.card }];
  return move.type === 'revealed' && move.by === 'sonar' ? [] : [move];
}
