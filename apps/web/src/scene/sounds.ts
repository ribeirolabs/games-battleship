// Every sound is made on the spot: there are no audio files. The music is in ../music.
import { hush, silence, wakeMusic } from '../music/music.ts';

const KEY = 'batalha-naval:mudo';
let context: AudioContext | undefined, out: GainNode | undefined, noise: AudioBuffer | undefined;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { /* Storage may be blocked. */ }
silence(muted);

export const isMuted = () => muted;
export function setMuted(next: boolean): void {
  muted = next;
  if (out) out.gain.value = muted ? 0 : 0.8;
  silence(muted);
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* It lasts until the page closes. */ }
}

/** Browsers only allow sound after a touch: call it from one. */
export function wakeSound(): void {
  if (!context) {
    if (!('AudioContext' in window)) return;
    context = new AudioContext();
    out = context.createGain();
    out.gain.value = muted ? 0 : 0.8;
    out.connect(context.createDynamicsCompressor()).connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (context.state !== 'running') context.resume().catch(() => {});
  wakeMusic();
}

function swell(at: number, volume: number, attack: number, length: number): GainNode {
  const gain = context!.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  gain.connect(out!);
  return gain;
}
function tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0, attack = 0.004): void {
  if (context?.state !== 'running') return;
  const at = context.currentTime + delay, source = context.createOscillator();
  source.type = type;
  source.frequency.setValueAtTime(from, at);
  source.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(swell(at, volume, attack, length));
  source.start(at);
  source.stop(at + length + 0.05);
}
function hiss(type: BiquadFilterType, from: number, to: number, length: number, volume: number, delay = 0, attack = 0.004): void {
  if (context?.state !== 'running') return;
  const at = context.currentTime + delay, source = context.createBufferSource(), filter = context.createBiquadFilter();
  source.buffer = noise!;
  filter.type = type;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(filter).connect(swell(at, volume, attack, length));
  source.start(at, Math.random());
  source.stop(at + length + 0.05);
}

export const sounds = {
  aim: () => tone('sine', 900, 1300, 0.05, 0.15),
  lift: () => tone('sine', 420, 620, 0.07, 0.15),
  drop: () => { hiss('bandpass', 1800, 700, 0.05, 0.6); tone('triangle', 260, 110, 0.09, 0.5); },
  /** A ship goes through the floor, and another comes out. */
  tuck: (delay: number) => { hiss('bandpass', 1300, 500, 0.05, 0.28, delay); tone('triangle', 240, 90, 0.08, 0.22, delay); },
  pop: (delay: number) => { hiss('bandpass', 1700, 2600, 0.04, 0.2, delay); tone('triangle', 170, 380, 0.08, 0.26, delay); },
  launch: () => { hiss('lowpass', 1600, 120, 0.3, 0.6); tone('sine', 190, 50, 0.22, 0.4); tone('sine', 1500, 420, 0.62, 0.08, 0, 0.1); },
  peg: () => { hiss('bandpass', 2600, 900, 0.05, 0.8); tone('triangle', 320, 120, 0.1, 0.7); },
  splash: () => { tone('sine', 260, 70, 0.16, 0.5); hiss('bandpass', 500, 2400, 0.5, 0.6, 0.02, 0.05); hiss('highpass', 2500, 5000, 0.7, 0.13, 0.25, 0.1); },
  boom: (volume: number) => { hush(0.35, 1); hiss('lowpass', 2600, 70, 0.9, volume); tone('sine', 130, 30, 0.6, volume * 0.9); hiss('highpass', 3000, 900, 0.12, volume * 0.5); },
  card: () => { hiss('highpass', 3000, 6000, 0.09, 0.25); tone('triangle', 520, 780, 0.1, 0.3, 0.05); },
  /** The deck is shuffled, and one card turns over. The times follow `.dealt` in style.css. */
  shuffle: () => {
    for (let i = 0; i < 12; i++) hiss('bandpass', 1800 + (i % 3) * 500, 3600, 0.05, 0.3, 0.25 + i * 0.095);
    hiss('bandpass', 600, 3400, 0.3, 0.5, 1.65, 0.15);
    [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, i === 3 ? 0.5 : 0.12, 0.28, 1.95 + i * 0.08));
  },
  /** A card comes down on the table. The other's is a warning. */
  play: (own: boolean) => { hiss('bandpass', 700, 3200, 0.28, 0.5, 0, 0.12); (own ? [392, 587] : [330, 247, 330]).forEach((f, i) => tone('square', f, f, 0.16, 0.07, 0.25 + i * 0.13)); tone('triangle', 200, 70, 0.16, 0.6, 0.25); },
  /** A spanner, and then all is well. */
  mend: () => { [0, 0.09, 0.18].forEach((at) => { hiss('bandpass', 3200, 1600, 0.04, 0.7, at); tone('square', 900, 700, 0.03, 0.08, at); }); [523, 784].forEach((f, i) => tone('triangle', f, f, 0.22, 0.25, 0.3 + i * 0.1)); },
  load: () => { hiss('bandpass', 1500, 500, 0.07, 0.8); tone('square', 150, 90, 0.1, 0.18); tone('triangle', 420, 640, 0.14, 0.35, 0.05); },
  ping: () => { tone('sine', 1180, 1150, 1.1, 0.35); tone('sine', 1180, 1150, 0.9, 0.12, 0.35); },
  glass: () => { hiss('highpass', 4500, 7500, 0.35, 0.45); [2100, 2900, 3700, 2500].forEach((f, i) => tone('sine', f, f * 0.96, 0.25, 0.14, i * 0.05)); },
  falling: () => { tone('sine', 1900, 240, 0.55, 0.16, 0, 0.05); hiss('bandpass', 3000, 500, 0.5, 0.25, 0, 0.3); },
  glug: () => { [0, 0.16, 0.34].forEach((at, i) => tone('sine', 150 + i * 30, 320 + i * 40, 0.12, 0.28, at, 0.02)); hiss('lowpass', 500, 150, 0.7, 0.4, 0, 0.1); },
  popper: () => { hiss('bandpass', 2200, 700, 0.09, 0.45); tone('triangle', 500, 900, 0.07, 0.15); },
  /** The end of a match: a march with a chord on top, or the slide of a toy running out of battery. */
  finale: (won: boolean) => {
    if (!won) return [[392, 0], [370, 0.3], [349, 0.6], [330, 0.9]].forEach(([f, at], i) => { tone('triangle', f!, f! * (i === 3 ? 0.5 : 0.985), i === 3 ? 1.3 : 0.28, 0.32, 0.35 + at!); tone('square', f! / 2, (f! / 2) * (i === 3 ? 0.5 : 0.985), i === 3 ? 1.3 : 0.28, 0.06, 0.35 + at!); });
    [[523, 0, 0.13], [523, 0.15, 0.13], [523, 0.3, 0.13], [659, 0.45, 0.28], [523, 0.75, 0.13], [659, 0.9, 0.13], [784, 1.05, 0.3]].forEach(([f, at, length]) => { tone('triangle', f!, f!, length!, 0.32, 0.3 + at!); tone('square', f! / 2, f! / 2, length!, 0.06, 0.3 + at!); });
    for (const f of [523, 659, 784, 1047]) tone('triangle', f, f * 1.003, 1.5, 0.2, 1.7, 0.01);
  },
  /** A fanfare, or its sad sister. */
  sunk: (good: boolean) => { hush(0.15, 1.6); (good ? [392, 523, 659, 784, 1047] : [392, 349, 311, 262]).forEach((f, i, all) => tone('triangle', f, f * (good ? 1.005 : 0.98), i === all.length - 1 ? 0.5 : 0.16, 0.3, i * (good ? 0.085 : 0.13))); },
};
