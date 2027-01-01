// What stays on the device between visits.
import { restoreGame } from '@batalha-naval/rules';
import type { Standing } from './local.ts';

const NAME = 'batalha-naval:nome', MATCH = 'batalha-naval:partida';
// Storage may be blocked or full: the game goes on without it.
const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string | null) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch { /* Not kept. */ } };

export const keptName = () => read(NAME) ?? '';
export const keepName = (name: string) => write(NAME, name);

export const keepMatch = (standing: Standing | null) => write(MATCH, standing && JSON.stringify(standing));
/** The match against the computer that was left halfway. */
export function keptMatch(): Standing | null {
  try {
    const { game, level } = JSON.parse(read(MATCH) ?? 'null') ?? {}, restored = restoreGame(game);
    return restored && (level === 'easy' || level === 'hard') ? { game: restored, level } : null;
  } catch { return null; }
}
