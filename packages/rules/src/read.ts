import { FLEET, isCell, type Fleet } from './board.ts';
import type { Action } from './game.ts';

function readFleet(value: unknown): Fleet | null {
  if (!Array.isArray(value) || value.length !== FLEET.length) return null;
  const fleet: Fleet = [];
  for (const berth of value as unknown[]) {
    if (typeof berth !== 'object' || berth === null) return null;
    const { cell, down } = berth as Record<string, unknown>;
    if (!isCell(cell) || typeof down !== 'boolean') return null;
    fleet.push({ cell, down });
  }
  return fleet;
}

/** An action from outside, already parsed from JSON. null when it is not one. Only known fields come through. */
export function readAction(value: unknown): Action | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, fleet, ready, turn, cell } = value as Record<string, unknown>;
  if (type === 'place') {
    const read = readFleet(fleet);
    return read && typeof ready === 'boolean' ? { type, fleet: read, ready } : null;
  }
  if (type === 'fire') return Number.isSafeInteger(turn) && isCell(cell) ? { type, turn: turn as number, cell } : null;
  return null;
}
