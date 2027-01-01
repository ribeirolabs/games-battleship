import { FLEET, shipAt, type Berth, type Fleet } from './board.ts';
import { isSunk, type Game, type Move, type Phase, type Player } from './game.ts';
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
}

/** The game as one player may see it. */
export interface GameView {
  you: Player;
  phase: Phase;
  settings: Settings;
  /** By player: `seas[you]` is yours. */
  seas: [SeaView, SeaView];
  /** In `battle` only. */
  turn: { id: number; player: Player } | null;
  /** Server time, ms. */
  deadline: number | null;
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
    };
  };
  return {
    you,
    phase: g.phase,
    settings: g.settings,
    seas: [sea(0), sea(1)],
    turn: g.phase === 'battle' ? { id: g.turn, player: g.current } : null,
    deadline: g.deadline,
    winner: g.winner,
    moves: g.moves,
  };
}
