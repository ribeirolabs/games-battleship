import { composer, perform } from './tune.ts';

// One passage for each message.
const next = composer(Math.random);
onmessage = () => {
  const sound = perform(next(), Math.random);
  postMessage(sound, { transfer: sound.map((side) => side.buffer) });
};
