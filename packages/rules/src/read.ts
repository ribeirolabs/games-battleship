import { FLEET, isCell, type Berth, type Fleet } from './board.ts';
import { CARDS, type Card, type Play } from './cards.ts';
import type { Action } from './game.ts';

function readBerth(value: unknown): Berth | null {
  if (typeof value !== 'object' || value === null) return null;
  const { cell, down } = value as Record<string, unknown>;
  return isCell(cell) && typeof down === 'boolean' ? { cell, down } : null;
}

function readFleet(value: unknown): Fleet | null {
  if (!Array.isArray(value) || value.length !== FLEET.length) return null;
  const fleet: Fleet = [];
  for (const berth of value as unknown[]) {
    const read = readBerth(berth);
    if (!read) return null;
    fleet.push(read);
  }
  return fleet;
}

const isCard = (value: unknown): value is Card => CARDS.includes(value as Card);
const isTurn = (value: unknown): value is number => Number.isSafeInteger(value);

function readPlay(value: unknown): Play | null {
  if (typeof value !== 'object' || value === null) return null;
  const { card, cell, cells, ship, berth } = value as Record<string, unknown>;
  switch (card) {
    case 'salvo': return { card };
    case 'mirror':
    case 'sonar': return isCell(cell) ? { card, cell } : null;
    case 'mines': return Array.isArray(cells) && cells.length === 2 && isCell(cells[0]) && isCell(cells[1]) ? { card, cells: [cells[0], cells[1]] } : null;
    case 'manoeuvre': {
      const to = readBerth(berth);
      return to && Number.isInteger(ship) && FLEET[ship as number] ? { card, ship: ship as number, berth: to } : null;
    }
    default: return null;
  }
}

/** An action from outside, already parsed from JSON. null when it is not one. Only known fields come through. */
export function readAction(value: unknown): Action | null {
  if (typeof value !== 'object' || value === null) return null;
  const { type, fleet, ready, turn, cell, offer, card, drop, play, on } = value as Record<string, unknown>;
  if (type === 'place') {
    const read = readFleet(fleet);
    return read && typeof ready === 'boolean' ? { type, fleet: read, ready } : null;
  }
  if (type === 'fire') return isTurn(turn) && isCell(cell) ? { type, turn, cell } : null;
  if (type === 'pick') return isTurn(offer) && (card === null || isCard(card)) && (drop === null || isCard(drop)) ? { type, offer, card, drop } : null;
  if (type === 'pause') return typeof on === 'boolean' ? { type, on } : null;
  if (type === 'card') {
    const read = readPlay(play);
    return read && isTurn(turn) ? { type, turn, play: read } : null;
  }
  return null;
}
