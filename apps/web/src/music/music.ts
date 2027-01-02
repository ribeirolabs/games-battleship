// Plays the music of a match: passages from the worker, one after the other on the audio's own clock. It has its own audio,
// so that stopping it for a pause leaves the sounds alone, and it goes on from the very same note.
import { PASSAGE, RATE, type Sound } from './tune.ts';

const KEY = 'batalha-naval:sem-musica';
/** Against the sounds, which must stay on top. */
const LEVEL = 0.25;
/** Seconds to come and go. */
const IN = 1.2, OUT = 0.4, END = 2;

let wanted = true;
try { wanted = localStorage.getItem(KEY) !== '1'; } catch { /* Storage may be blocked. */ }
let audio: AudioContext | null = null, fade: GainNode, room: GainNode;
/** Matches on the screen. Only ever one, but React may start the next before it ends the last. */
let matches = 0, held = false, silent = false;
let worker: Worker | null = null, asked = false, nextAt = 0, leaving: ReturnType<typeof setTimeout> | undefined;
const queue = new Set<AudioBufferSourceNode>();

export const musicOn = () => wanted;
export function setMusic(on: boolean): void {
  wanted = on;
  try { localStorage.setItem(KEY, on ? '0' : '1'); } catch { /* It lasts until the page closes. */ }
  sync();
}
/** From sounds.ts: all sound is off. */
export function silence(muted: boolean): void { silent = muted; sync(); }
/** The game stands still, and so does the music. */
export function holdMusic(still: boolean): void { held = still; sync(); }
/** From now until the function it returns is called. */
export function playMusic(): () => void {
  matches++;
  sync();
  return () => { matches--; sync(); };
}

/** On an iPhone 'playback' is heard in silent mode too, but stops the music of other apps. So only while this plays. */
function treatAs(type: 'playback' | 'auto'): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  try { if (session) session.type = type; } catch { /* Then silent mode mutes it. */ }
}
/** The page was out of sight. An iPhone may then say its audio runs and play nothing, so there it is made again at the next touch. */
let away = false;

/** Only works during a touch: sounds.ts calls it from one. */
export function wakeMusic(): void {
  if (away && audio && 'audioSession' in navigator) { cut(); audio.close().catch(() => {}); audio = null; }
  away = false;
  if (!audio) {
    audio = new AudioContext();
    fade = audio.createGain();
    fade.gain.value = 0;
    room = audio.createGain();
    fade.connect(room).connect(audio.destination);
  }
  sync();
}

function sync(): void {
  if (!audio) return;
  clearTimeout(leaving);
  const { gain } = fade, now = audio.currentTime;
  if (matches && wanted && !silent && !held && !document.hidden) {
    treatAs('playback');
    if (audio.state !== 'running') audio.resume().catch(() => {});
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(LEVEL, now, IN / 3);
    fill();
    return;
  }
  const stop = () => {
    if (!matches) cut();
    treatAs('auto');
    audio?.suspend().catch(() => {});
  };
  if (document.hidden || audio.state !== 'running') { stop(); return; }
  const seconds = matches ? OUT : END;
  gain.cancelScheduledValues(now);
  gain.setTargetAtTime(0, now, seconds / 4);
  leaving = setTimeout(stop, seconds * 1000);
}

/** Keeps one passage waiting behind the one that plays. */
function fill(): void {
  if (asked || queue.size >= 2) return;
  if (!worker) {
    try { worker = new Worker(new URL('./tune.worker.ts', import.meta.url), { type: 'module' }); } catch { return; }
    worker.onmessage = ({ data }: MessageEvent<Sound>) => { asked = false; add(data); fill(); };
  }
  asked = true;
  worker.postMessage(0);
}
function add(sides: Sound): void {
  const buffer = new AudioBuffer({ length: sides[0].length, numberOfChannels: 2, sampleRate: RATE }), source = audio!.createBufferSource();
  sides.forEach((side, i) => buffer.copyToChannel(side, i));
  source.buffer = buffer;
  source.connect(fade);
  nextAt = Math.max(nextAt, audio!.currentTime + 0.1);
  source.start(nextAt);
  nextAt += PASSAGE;
  queue.add(source);
  source.onended = () => { queue.delete(source); source.disconnect(); fill(); };
}
/** At once. The next match begins with the first melody again. */
function cut(): void {
  for (const source of queue) { source.onended = null; source.stop(); source.disconnect(); }
  queue.clear();
  worker?.terminate();
  worker = null;
  asked = false;
  nextAt = 0;
}

/** Steps back for something that matters: down to `to` for some seconds, then slowly up again. */
export function hush(to: number, seconds: number): void {
  if (audio?.state !== 'running') return;
  const { gain } = room, now = audio.currentTime;
  gain.cancelScheduledValues(now);
  gain.setTargetAtTime(to, now, 0.05);
  gain.setTargetAtTime(1, now + seconds, 0.6);
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) away = true; sync(); });
