// What the screens and the 3D scene both need to know about a sea. No React, no three.js.
import { berthsFor, cellsOf, FLEET, isLegal, SIZE, type Berth, type Fleet, type SeaView } from '@batalha-naval/rules';

export const SHIPS = ['Porta-aviões', 'Encouraçado', 'Cruzador', 'Submarino', 'Destróier'];
export const nameOf = (cell: number) => `${String.fromCharCode(65 + (cell % SIZE))}${Math.floor(cell / SIZE) + 1}`;
export const cellsOfShip = (ship: number, berth: Berth): number[] => cellsOf(FLEET[ship]!.length, berth) ?? [];

/** How long a card stays over the board when it is played, seconds: yours, which you know, and the other's, which is news. */
export const CARD_SHOWS = { mine: 1.3, theirs: 2.2 };
/** How long a new card takes to be shuffled, drawn and read, seconds. The rules give this time back: see DEAL_SECONDS. */
export const DEAL_SHOWS = 3.8;

export interface Shot { cell: number; hit: boolean; /** The ship that went down with it. */ sunk: number | null }

/** The shots in `next` that are not in `shown` yet. A view may skip some, as after losing the signal, so never rely on `moves` for this. */
export function newShots(shown: Pick<SeaView, 'hits' | 'misses' | 'sunk'>, next: Pick<SeaView, 'hits' | 'misses' | 'sunk'>): Shot[] {
  // A hit turns into water when its ship goes elsewhere, and that is no shot.
  const isNew = (cell: number) => !shown.hits.includes(cell) && !shown.misses.includes(cell);
  const shots: Shot[] = [
    ...next.misses.filter(isNew).map((cell) => ({ cell, hit: false, sunk: null })),
    ...next.hits.filter(isNew).map((cell) => ({ cell, hit: true, sunk: null })),
  ];
  next.sunk.forEach((berth, ship) => {
    if (!berth || shown.sunk[ship]) return;
    const cells = cellsOfShip(ship, berth), last = shots.findLast((shot) => cells.includes(shot.cell));
    if (last) last.sunk = ship;
  });
  return shots;
}

/** The fleet with this ship as close as possible to where it was asked for, or as it was when nothing is free. */
export function settle(fleet: Fleet, ship: number, { cell, down }: Berth): Fleet {
  const asked = fleet.map((berth, i) => (i === ship ? { cell, down } : berth));
  if (isLegal(asked)) return asked;
  const taken = new Set(fleet.flatMap((berth, i) => (i === ship ? [] : cellsOfShip(i, berth))));
  const away = (to: number) => Math.hypot((to % SIZE) - (cell % SIZE), Math.floor(to / SIZE) - Math.floor(cell / SIZE));
  const [best] = berthsFor(FLEET[ship]!.length, (c) => taken.has(c)).filter(({ berth }) => berth.down === down).sort((a, b) => away(a.berth.cell) - away(b.berth.cell));
  return best ? fleet.map((berth, i) => (i === ship ? best.berth : berth)) : fleet;
}
