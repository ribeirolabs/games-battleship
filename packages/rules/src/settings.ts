/** Times are in seconds. 0: no clock, for a match against the computer. */
export interface Settings {
  /** To place the ships. */
  place: number;
  /** For one shot. */
  turn: number;
  /** 1: whoever hits shoots again. 0: one shot each, hit or not. */
  again: number;
  /** 1: with the special cards. 0: the classic game. */
  cards: number;
}

export const DEFAULT_SETTINGS: Settings = { place: 90, turn: 30, again: 0, cards: 0 };
export const SOLO_SETTINGS: Settings = { place: 0, turn: 0, again: 0, cards: 0 };

/** What the host of a room may choose: any whole number of steps from `min` to `max`. Online there is always a clock. */
export const SETTINGS_RANGE: Readonly<Record<keyof Settings, { min: number; max: number; step: number }>> = {
  place: { min: 30, max: 180, step: 15 },
  turn: { min: 10, max: 120, step: 5 },
  again: { min: 0, max: 1, step: 1 },
  cards: { min: 0, max: 1, step: 1 },
};

/** Settings from outside, or null when any is missing or out of range. */
export function readSettings(value: unknown): Settings | null {
  if (typeof value !== 'object' || value === null) return null;
  const out = {} as Settings;
  for (const key of Object.keys(SETTINGS_RANGE) as (keyof Settings)[]) {
    const n = (value as Record<string, unknown>)[key], { min, max, step } = SETTINGS_RANGE[key];
    if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max || (n - min) % step !== 0) return null;
    out[key] = n;
  }
  return out;
}

/** With a clock, each player may pause this many times in a match, and a pause ends by itself after this long. Without one there is no limit. */
export const PAUSES = 2, PAUSE_SECONDS = 120;

/** With a clock: to choose what to give up for a new card, and what a turn gets on top while a card comes in. */
export const SWAP_SECONDS = 20, DEAL_SECONDS = 4;

/** An absent player's turn plays itself after this long. */
export const AWAY_SECONDS = 5;
