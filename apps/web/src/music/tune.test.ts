import { expect, test } from 'vitest';
import { composer, KINDS, PASSAGE, perform, RATE, read } from './tune.ts';

function dice(seed: number): () => number { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

test('every melody fills its eight bars', () => {
  for (const { melodies, chords } of Object.values(KINDS)) for (const melody of [...melodies]) {
    expect(chords).toHaveLength(8);
    expect(read(melody).map((bar) => bar.reduce((sum, [, long]) => sum + long, 0))).toEqual(Array(8).fill(6));
  }
});

test('a melody only comes back after others, and all of them get their turn', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const next = composer(dice(seed)), names = Array.from({ length: 60 }, next).map(({ place, melody }) => place + melody);
    names.forEach((name, i) => expect(names.slice(Math.max(0, i - 3), i)).not.toContain(name));
    expect(new Set(names).size).toBe(10);
  }
});

test('a passage is never too loud, and ends in silence', () => {
  const next = composer(dice(3));
  for (let i = 0; i < 3; i++) for (const side of perform(next(), dice(5))) {
    expect(side.length).toBeGreaterThan(PASSAGE * RATE);
    expect(side.reduce((most, s) => Math.max(most, Math.abs(s)), 0)).toBeLessThan(1);
    expect(Math.abs(side.at(-1)!)).toBeLessThan(1e-4);
  }
});
