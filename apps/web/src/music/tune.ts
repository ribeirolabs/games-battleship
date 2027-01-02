// The music, made here so it is nobody else's: a toy band on a boat, in six-eight. Only numbers in here, no audio and no page.
// It has no loop. `composer` strings short passages together for as long as the game lasts, each time in another order and with
// other players, and no melody comes back before most of the others have been heard.
// All of it uses the white keys: the game's own sounds (the fanfare, the ping) are in C, so they always fit over it.

/** Half of what audio usually has: enough for these instruments, and half the work. */
export const RATE = 24000;
/** Seconds: an eighth, six to a bar, and eight bars to a passage. */
const EIGHTH = 0.25, BAR = 6 * EIGHTH;
export const PASSAGE = 8 * BAR;
/** What still rings after a passage, under the next one. */
export const TAIL = 2.5;

const STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
/** 'a4' is 69, as in MIDI. */
const midi = (name: string) => STEPS[name[0]!]! + 12 * (Number(name[1]) + 1);
const hertz = (n: number) => 440 * 2 ** ((n - 69) / 12);

/** Bass, the bass's other note, and the chord over them. */
const CHORDS = {
  Dm: ['d3', 'a2', 'f4 a4 d5'], G: ['g2', 'd3', 'g4 b4 d5'], C: ['c3', 'g2', 'e4 g4 c5'], F: ['f2', 'c3', 'f4 a4 c5'],
  Am: ['a2', 'e3', 'e4 a4 c5'], Em: ['e3', 'b2', 'e4 g4 b4'],
} as const;
type Chord = keyof typeof CHORDS;

type Lead = 'marimba' | 'whistle' | 'concertina' | 'bells';
type Place = 'quay' | 'open' | 'deck' | 'calm' | 'lurk';
/** One kind of passage. Its melodies are written as note.eighths, one bar after the other. */
interface Kind { chords: readonly Chord[]; comp: 'lilt' | 'long' | 'creep'; leads: readonly Lead[]; /** What may come after it. */ next: readonly Place[]; melodies: readonly string[] }

export const KINDS: Record<Place, Kind> = {
  /** The shanty. Every game begins here. */
  quay: {
    chords: ['Dm', 'G', 'Dm', 'C', 'Dm', 'F', 'C', 'Dm'], comp: 'lilt', leads: ['marimba', 'whistle', 'concertina'], next: ['quay', 'open', 'lurk', 'deck'],
    melodies: [
      'a4.2 d5.1 f5.2 e5.1 | d5.3 b4.2 g4.1 | a4.2 d5.1 e5.1 f5.1 a5.1 | g5.3 e5.3 | f5.2 e5.1 d5.2 a4.1 | c5.2 a4.1 c5.2 f5.1 | e5.2 d5.1 c5.2 e5.1 | d5.3 -.3',
      'a5.2 f5.1 d5.2 f5.1 | g5.2 b5.1 a5.2 g5.1 | f5.2 a5.1 d5.3 | e5.1 f5.1 g5.1 c5.3 | d5.2 e5.1 f5.2 a5.1 | c6.3 a5.3 | g5.2 e5.1 c5.2 e5.1 | d5.3 -.3',
    ],
  },
  open: {
    chords: ['F', 'C', 'Dm', 'Am', 'F', 'C', 'G', 'C'], comp: 'lilt', leads: ['whistle', 'concertina', 'marimba'], next: ['open', 'calm', 'deck', 'quay'],
    melodies: [
      'c5.2 f5.1 a5.2 g5.1 | e5.3 g5.3 | f5.2 e5.1 d5.2 f5.1 | e5.3 c5.3 | a4.2 c5.1 f5.2 a5.1 | g5.2 e5.1 c6.3 | b5.2 a5.1 g5.2 d5.1 | e5.3 -.3',
      'a5.4 g5.1 f5.1 | e5.3 c5.3 | d5.2 f5.1 a5.2 c6.1 | b5.1 a5.1 e5.4 | f5.2 g5.1 a5.3 | g5.2 c6.1 e5.3 | d5.2 e5.1 f5.1 d5.1 b4.1 | c5.3 -.3',
    ],
  },
  deck: {
    chords: ['Am', 'G', 'Am', 'Em', 'F', 'C', 'G', 'Am'], comp: 'lilt', leads: ['marimba', 'concertina'], next: ['deck', 'open', 'calm', 'lurk'],
    melodies: [
      'a4.1 b4.1 c5.1 e5.2 c5.1 | d5.1 c5.1 b4.1 g4.3 | a4.1 b4.1 c5.1 e5.2 a5.1 | g5.3 e5.3 | f5.1 e5.1 d5.1 c5.2 a4.1 | c5.2 e5.1 g5.3 | d5.1 e5.1 d5.1 b4.2 g4.1 | a4.3 -.3',
      'e5.2 a5.1 c6.2 a5.1 | b5.3 g5.3 | a5.1 g5.1 e5.1 c5.2 e5.1 | b4.3 e5.3 | a5.2 f5.1 c5.2 f5.1 | e5.3 g5.3 | b5.1 a5.1 g5.1 d5.2 b4.1 | c5.2 b4.1 a4.3',
    ],
  },
  /** Long notes, and hardly a tune: a rest for the ears. */
  calm: {
    chords: ['F', 'Am', 'Dm', 'C', 'F', 'G', 'Am', 'Am'], comp: 'long', leads: ['bells', 'whistle'], next: ['quay', 'deck', 'lurk'],
    melodies: [
      'a5.6 | -.3 e5.3 | f5.4 d5.2 | e5.6 | -.3 a5.3 | b5.4 g5.2 | c6.6 | a5.3 -.3',
      'c6.3 a5.3 | e5.6 | -.3 d5.1 e5.1 f5.1 | g5.6 | a5.3 f5.3 | d5.6 | e5.3 c5.3 | e5.3 -.3',
    ],
  },
  /** On tiptoe: who is where? */
  lurk: {
    chords: ['Dm', 'Dm', 'C', 'Dm', 'Am', 'F', 'G', 'Am'], comp: 'creep', leads: ['marimba', 'bells'], next: ['quay', 'deck', 'open'],
    melodies: [
      'd5.1 -.1 f5.1 a5.1 -.2 | -.3 a5.1 f5.1 d5.1 | e5.1 -.1 g5.1 c6.1 -.2 | -.3 a5.1 f5.1 d5.1 | e5.1 -.1 a5.1 c6.1 -.2 | -.3 c6.1 a5.1 f5.1 | g5.2 b5.1 d5.3 | c5.2 b4.1 a4.3',
      '-.3 d5.1 e5.1 f5.1 | a5.1 -.5 | -.3 g5.1 e5.1 c5.1 | d5.1 -.5 | -.3 c5.1 e5.1 a5.1 | f5.1 -.2 a5.1 -.2 | b4.1 -.1 d5.1 g5.1 -.2 | e5.1 -.2 a4.1 -.2',
    ],
  },
};

/** [note or null, eighths], a list for each bar. */
export const read = (melody: string): [number | null, number][][] => melody.split('|').map((bar) => bar.trim().split(' ').map((one) => {
  const [name, length] = one.split('.') as [string, string];
  return [name === '-' ? null : midi(name), Number(length)];
}));

export interface Passage { place: Place; melody: number; lead: Lead; /** Bells an octave above the tune. */ doubled: boolean; drums: 0 | 1 | 2; /** Nobody plays the tune. */ bare: boolean }

/** Says what to play next, for ever. */
export function composer(random: () => number): () => Passage {
  const heard = new Map<string, number>();
  let last: Passage | null = null, count = 0, busy = 0;
  const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
  return () => {
    const before = last;
    // The same place at most twice running, and something quiet after four full ones.
    let places: readonly Place[] = before ? KINDS[before.place].next : ['quay'];
    if (busy >= 4) places = ['calm', 'lurk'];
    const options = places.flatMap((place) => KINDS[place].melodies.map((_, melody) => ({ place, melody, age: count - (heard.get(place + melody) ?? -6 - random() * 4) })));
    // One of the two that were away longest.
    options.sort((a, b) => b.age - a.age);
    const { place, melody } = before ? options[random() < 0.7 || options[1]!.age < 4 ? 0 : 1]! : { place: 'quay' as const, melody: 0 };
    heard.set(place + melody, count++);
    const quiet = place === 'calm' || place === 'lurk', leads = KINDS[place].leads, others = leads.filter((lead) => lead !== before?.lead);
    busy = quiet ? 0 : busy + 1;
    return last = {
      place, melody, lead: pick(others), doubled: !quiet && random() < 0.3,
      drums: place === 'calm' ? 0 : place === 'lurk' ? 1 : before && random() < 0.6 ? 2 : 1,
      bare: !!before && !before.bare && !quiet && random() < 0.15,
    };
  };
}

export type Sound = [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>];

/** Plays one passage. What it leaves ringing is in the `TAIL` at its end. */
export function perform({ place, melody, lead, doubled, drums, bare }: Passage, random: () => number): Sound {
  const length = Math.round((PASSAGE + TAIL) * RATE), left = new Float32Array(length), right = new Float32Array(length), echo = new Float32Array(length);
  const TAU = 2 * Math.PI;
  /** `pan`: -1 is left. `wet`: how much of it the room gives back. */
  const add = (at: number, seconds: number, loud: number, pan: number, wet: number, wave: (t: number) => number) => {
    // Nobody is on time to the millisecond, or as loud every time.
    const start = Math.round(Math.max(0, at + (random() - 0.5) * 0.012) * RATE), end = Math.min(length, start + Math.round(seconds * RATE));
    const force = loud * (0.9 + random() * 0.2), l = force * Math.sqrt((1 - pan) / 2), r = force * Math.sqrt((1 + pan) / 2), w = force * wet;
    for (let i = start; i < end; i++) {
      const t = (i - start) / RATE, s = wave(t) * Math.min(1, t * 400, (seconds - t) * 50);
      left[i]! += s * l; right[i]! += s * r; echo[i]! += s * w;
    }
  };
  /** Its overtones are all that a phone's speaker gives of a low note. */
  const bass = (at: number, n: number, seconds: number, loud: number) => {
    const w = TAU * hertz(n);
    add(at, seconds, loud * 0.3, 0, 0.05, (t) => Math.exp(-t * 3.2) * (Math.sin(w * t) + 0.5 * Math.exp(-t * 5) * Math.sin(2 * w * t) + 0.35 * Math.exp(-t * 9) * Math.sin(3 * w * t) + 0.2 * Math.exp(-t * 12) * Math.sin(4 * w * t)));
  };
  const reed = (at: number, n: number, seconds: number, loud: number, pan: number) => {
    const w = TAU * hertz(n), shake = random() * TAU;
    add(at, seconds + 0.08, loud, pan, 0.35, (t) => {
      const p = w * t + 0.05 * Math.sin(TAU * 5.2 * t + shake) * Math.min(1, t * 3), q = w * 1.004 * t;
      return Math.min(1, t * 22, (seconds + 0.08 - t) * 14) * (0.6 * Math.sin(p) + 0.4 * Math.sin(q) + 0.34 * Math.sin(2 * p) + 0.24 * Math.sin(3 * q) + 0.1 * Math.sin(4 * p) + 0.06 * Math.sin(5 * p));
    });
  };
  const bell = (at: number, n: number, loud: number, pan: number) => {
    const w = TAU * hertz(n);
    add(at, 1.8, loud, pan, 0.5, (t) => Math.exp(-t * 3) * Math.sin(w * t) + 0.25 * Math.exp(-t * 9) * Math.sin(2.76 * w * t));
  };
  const wood = (at: number, n: number, loud: number, pan: number) => {
    const w = TAU * hertz(n);
    add(at, 0.9, loud, pan, 0.3, (t) => Math.exp(-t * 5) * Math.sin(w * t) + 0.3 * Math.exp(-t * 16) * Math.sin(3.93 * w * t) + 0.15 * Math.exp(-t * 40) * Math.sin(9.2 * w * t));
  };
  const whistle = (at: number, n: number, seconds: number, loud: number) => {
    const w = TAU * hertz(n);
    let air = 0;
    add(at, seconds + 0.06, loud, 0.15, 0.55, (t) => {
      air += (random() * 2 - 1 - air) * 0.5;
      // It slides up into the note, and shakes only when it is held.
      const p = w * t - 1.1 * Math.exp(-t * 30) + 0.16 * Math.sin(TAU * 5.6 * t) * Math.min(1, Math.max(0, t - 0.2) * 4);
      return Math.min(1, t * 30, (seconds + 0.06 - t) * 16) * (Math.sin(p) + 0.1 * Math.sin(2 * p) + 0.05 * air);
    });
  };
  const brush = (at: number, loud: number, seconds: number, pan: number) => {
    let low = 0;
    add(at, seconds, loud, pan, 0.15, (t) => { const n = random() * 2 - 1; low += (n - low) * 0.4; return (n - low) * Math.exp(-t * 5 / seconds); });
  };
  const drum = (at: number, loud: number) => add(at, 0.3, loud, 0, 0.1, (t) => Math.exp(-t * 14) * Math.sin(TAU * (62 * t + 1.6 * (1 - Math.exp(-t * 30)))));
  const block = (at: number, loud: number) => add(at, 0.09, loud, -0.35, 0.3, (t) => Math.exp(-t * 60) * (Math.sin(TAU * 980 * t) + 0.5 * Math.sin(TAU * 1610 * t)));

  const { chords, comp, melodies } = KINDS[place];
  chords.forEach((name, k) => {
    const at = (eighth: number) => k * BAR + eighth * EIGHTH, [low, other, over] = CHORDS[name], root = midi(low), fifth = midi(other), notes = over.split(' ').map(midi);
    if (comp === 'lilt') {
      bass(at(0), root, 0.7, 1); bass(at(3), fifth, 0.6, 0.8);
      if (k % 4 === 3) bass(at(5), root, 0.24, 0.5);
      for (const beat of [2, 5]) for (const n of notes) reed(at(beat), n, 0.13, 0.028, -0.3);
      if (drums === 2) { drum(at(0), 0.3); brush(at(3), 0.1, 0.16, 0.25); }
      for (const beat of [0, 2, 3, 5]) brush(at(beat), beat % 3 ? 0.05 : 0.03, 0.07, 0.3);
    } else if (comp === 'long') {
      bass(at(0), root, 1.4, 0.8);
      for (const n of notes) reed(at(0), n, BAR - 0.06, 0.018, -0.25);
      notes.forEach((n, i) => wood(at(1 + i), n, 0.035, -0.4));
    } else {
      bass(at(0), root, 0.22, 1); bass(at(2), root, 0.2, 0.6); bass(at(3), fifth, 0.22, 0.8);
      if (k % 2) bass(at(5), fifth, 0.2, 0.5);
      if (k % 2) for (const n of notes) reed(at(3), n, 0.1, 0.02, -0.3);
      block(at(k % 2 ? 4 : 0), 0.05); block(at(k % 2 ? 5 : 3), 0.03);
    }
  });
  if (!bare) read(melodies[melody]!).forEach((bar, k) => {
    let eighth = 0;
    for (const [n, long] of bar) {
      const at = k * BAR + eighth * EIGHTH, seconds = long * EIGHTH, weight = eighth % 3 ? 0.85 : 1;
      eighth += long;
      if (n === null) continue;
      if (lead === 'whistle') whistle(at, n, seconds * 0.92, (comp === 'long' ? 0.07 : 0.1) * weight);
      else if (lead === 'concertina') reed(at, n, seconds * 0.9, 0.11 * weight, 0.15);
      else if (lead === 'bells') bell(at, n, 0.15 * weight, 0.2);
      else {
        wood(at, n, 0.2 * weight, 0.15);
        // A wooden bar cannot hold a note, so it is struck again, softly.
        if (long >= 3) for (let i = 2; i < long; i++) wood(at + i * EIGHTH, n - (i % 2 ? 0 : 12), 0.06, 0.15);
      }
      if (doubled) bell(at, n + 12, 0.03, 0.45);
    }
  });

  // A small room: what goes around in four loops of different lengths, a little duller each time.
  for (const [out, spread] of [[left, 0], [right, 23]] as const) for (const delay of [713, 809, 887, 977]) {
    const line = new Float32Array(delay + spread);
    let dull = 0;
    for (let i = 0, j = 0; i < length; i++, j = (j + 1) % line.length) {
      const back = line[j]!;
      dull += (back - dull) * 0.6;
      line[j] = echo[i]! + dull * 0.78;
      out[i]! += back * 0.16;
    }
  }
  // Silent by the very end.
  const fade = 0.5 * RATE;
  for (let i = 0; i < fade; i++) { left[length - 1 - i]! *= i / fade; right[length - 1 - i]! *= i / fade; }
  return [left, right];
}
