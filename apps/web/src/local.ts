import {
  createGame, DEAL_SECONDS, decide, step, viewFor, wakeAt,
  type Action, type Game, type GameRefusal, type GameView, type Level, type Player, type RandomInt, type RulesEnv, type Settings,
} from '@batalha-naval/rules';

const YOU: Player = 0, COMPUTER: Player = 1;
/** About as long as a person takes to shoot, ms. */
const THINKS = { from: 900, to: 1_800 };

/** Everything needed to go on with a match later. Plain JSON, and it holds the computer's fleet. */
export interface Standing { game: Game; level: Level }

export interface LocalMatch {
  view(): GameView;
  /** Why the last action did nothing, or null. */
  problem(): GameRefusal | null;
  subscribe(listener: () => void): () => void;
  act(action: Action): void;
  /** To be kept on the device. */
  standing(): Standing;
  /** Nothing moves any more. */
  stop(): void;
}

const randomInt: RandomInt = (below) => Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32) * below);

export const newMatch = (settings: Settings, level: Level): Standing => ({ game: createGame(settings, { now: Date.now(), randomInt }), level });

/** Runs a match against the computer on this device, with no server. Works with React's `useSyncExternalStore`. */
export function playLocal({ game, level }: Standing, random: RandomInt = randomInt): LocalMatch {
  const env = (): RulesEnv => ({ now: Date.now(), randomInt: random });
  const listeners = new Set<() => void>();
  let view = viewFor(game, YOU), problem: GameRefusal | null = null;
  let clock: ReturnType<typeof setTimeout> | undefined, thinking: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function run(player: Player | null, action?: Action): void {
    if (stopped) return;
    const out = step(game, player === null || !action ? { type: 'wake' } : { type: 'action', player, action }, env());
    if (player === YOU) problem = out.error;
    if (out.tell) {
      game = out.game;
      view = viewFor(game, YOU);
      plan();
    }
    listeners.forEach((listener) => listener());
  }

  function plan(): void {
    clearTimeout(clock);
    clearTimeout(thinking);
    const at = wakeAt(game);
    if (at !== null) clock = setTimeout(() => run(null), Math.max(0, at - Date.now()) + 5);
    if (game.paused) return;
    const theirs = viewFor(game, COMPUTER);
    if (theirs.phase === 'place') {
      const placing = decide(theirs, level, random);
      if (placing) run(COMPUTER, placing);
    } else if (theirs.turn && (theirs.choosing ?? theirs.turn.player) === COMPUTER) {
      // One step at a time, so that each can be seen: swapping a card, playing one, shooting. It also waits while you get a card.
      const watching = game.moves.some((move) => move.type === 'dealt' && move.player === YOU) ? DEAL_SECONDS * 1000 : 0;
      thinking = setTimeout(() => run(COMPUTER, decide(theirs, level, random)!), watching + THINKS.from + random(THINKS.to - THINKS.from));
    }
  }

  plan();
  return {
    view: () => view,
    problem: () => problem,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    act: (action) => run(YOU, action),
    standing: () => ({ game, level }),
    stop() {
      stopped = true;
      clearTimeout(clock);
      clearTimeout(thinking);
    },
  };
}
