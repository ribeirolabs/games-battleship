/** The sea is SIZE by SIZE. A cell is one number, row by row from the top left: 0 is A1, 9 is the end of the first row. */
export const SIZE = 10;
export const CELLS = SIZE * SIZE;

/** The ships of each player. A ship is known by its position in this list. */
export const FLEET = [
  { name: 'carrier', length: 5 },
  { name: 'battleship', length: 4 },
  { name: 'cruiser', length: 3 },
  { name: 'submarine', length: 3 },
  { name: 'destroyer', length: 2 },
] as const;

/** `cell`: its first cell, the leftmost or the topmost. `down`: it runs down the column, not along the row. */
export interface Berth { cell: number; down: boolean }
/** One berth for each ship, in the order of FLEET. */
export type Fleet = Berth[];

/** From 0 up to, not including, `below`. */
export type RandomInt = (below: number) => number;

export const isCell = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) < CELLS;

/** The cells of a ship, or null when it would leave the sea. */
export function cellsOf(length: number, { cell, down }: Berth): number[] | null {
  const start = down ? Math.floor(cell / SIZE) : cell % SIZE;
  if (start + length > SIZE) return null;
  return Array.from({ length }, (_, i) => cell + i * (down ? SIZE : 1));
}

/** All ships inside the sea and none over another. They may touch. */
export function isLegal(fleet: Fleet): boolean {
  if (fleet.length !== FLEET.length) return false;
  const taken = new Set<number>();
  return fleet.every((berth, ship) => {
    const cells = isCell(berth.cell) ? cellsOf(FLEET[ship]!.length, berth) : null;
    if (!cells || cells.some((cell) => taken.has(cell))) return false;
    cells.forEach((cell) => taken.add(cell));
    return true;
  });
}

/** Every berth of a ship of this length, except those over a cell that `blocked` rules out. */
export function berthsFor(length: number, blocked: (cell: number) => boolean): { berth: Berth; cells: number[] }[] {
  const all: { berth: Berth; cells: number[] }[] = [];
  for (const down of [false, true]) for (let cell = 0; cell < CELLS; cell++) {
    const berth = { cell, down }, cells = cellsOf(length, berth);
    if (cells && !cells.some(blocked)) all.push({ berth, cells });
  }
  return all;
}

export function randomFleet(randomInt: RandomInt): Fleet {
  const taken = new Set<number>();
  // The fleet is small enough for the sea that the last ship always fits.
  return FLEET.map(({ length }) => {
    const free = berthsFor(length, (cell) => taken.has(cell)), { berth, cells } = free[randomInt(free.length)]!;
    cells.forEach((cell) => taken.add(cell));
    return berth;
  });
}

/** Which ship lies on this cell, or null for water. */
export function shipAt(fleet: Fleet, cell: number): number | null {
  const ship = fleet.findIndex((berth, i) => cellsOf(FLEET[i]!.length, berth)!.includes(cell));
  return ship < 0 ? null : ship;
}
