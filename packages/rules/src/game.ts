import { CELLS, cellsOf, FLEET, isCell, isLegal, randomFleet, shipAt, type Fleet, type RandomInt } from './board.ts';
import { AWAY_SECONDS, type Settings } from './settings.ts';

const SECOND = 1000;
/** Something sent just before the clock ends still counts when it lands this much later. */
export const GRACE_MS = SECOND;
const GAME_VERSION = 1;

/**
 * place: both put their ships where they want, at the same time.
 * battle: `current` shoots.
 * finished: the match is over.
 */
export type Phase = 'place' | 'battle' | 'finished';

/** The two players are 0 and 1. */
export type Player = 0 | 1;
export const otherOf = (player: Player): Player => (player === 0 ? 1 : 0);

export interface Side {
  /** Always a legal one: it starts at random, so there is a fleet even for someone who never places theirs. */
  fleet: Fleet;
  /** Where the other player has shot, in order. */
  shots: number[];
  /** false: their turns play themselves. */
  present: boolean;
  /** In `place`: done placing. */
  ready: boolean;
}

/** What just happened, for the animations. Only the last step's, and only what both may know. */
export type Move =
  | { type: 'ready'; player: Player }
  /** The battle begins. */
  | { type: 'began'; player: Player }
  /** `player` shot at `cell` of the other's sea. `sunk`: the ship that went down with it. `auto`: their time ran out, and the cell was drawn. */
  | { type: 'fired'; player: Player; cell: number; hit: boolean; sunk: number | null; auto: boolean }
  /** Out of the match for good. */
  | { type: 'left'; player: Player };

/** One match. Plain JSON, so a host can store it anywhere. Holds both fleets: never send it to anyone, send `viewFor`. */
export interface Game {
  v: number;
  phase: Phase;
  settings: Settings;
  sides: [Side, Side];
  /** Another number for every shot to be taken. */
  turn: number;
  current: Player;
  /** When this phase or turn ends by itself, ms. null when no clock runs. */
  deadline: number | null;
  /** In `finished`. */
  winner: Player | null;
  /** The next step replaces them. */
  moves: Move[];
}

export type Action =
  /** Where the ships are, so far. `ready: false` also takes back an earlier `ready: true`, until the battle begins. */
  | { type: 'place'; fleet: Fleet; ready: boolean }
  /** `turn` says what the player was looking at, so that a shot that arrives late is not taken for another. */
  | { type: 'fire'; turn: number; cell: number };

export type GameEvent =
  | { type: 'action'; player: Player; action: Action }
  /** Someone went away or came back. How long to wait before calling a lost connection "away" is up to the host. */
  | { type: 'presence'; player: Player; present: boolean }
  /** Out of the match for good, such as someone the host removed. The other one wins. */
  | { type: 'leave'; player: Player }
  /** The time `wakeAt` asked for has come. Too early or too often does no harm. */
  | { type: 'wake' };

/** bad-fleet: a ship leaves the sea or lies over another. already-fired: at that cell. */
export type GameRefusal = 'not-your-turn' | 'bad-fleet' | 'already-fired' | 'bad-move';

/** What the rules need from outside. */
export interface RulesEnv { now: number; randomInt: RandomInt }

export interface Step {
  game: Game;
  /** Something changed: send both their view again. */
  tell: boolean;
  /** Tell this player only. The game is as it was. A late message is no error: it is quietly ignored. */
  error: GameRefusal | null;
}

export function createGame(settings: Settings, { now, randomInt }: RulesEnv): Game {
  const side = (): Side => ({ fleet: randomFleet(randomInt), shots: [], present: true, ready: false });
  return {
    v: GAME_VERSION, phase: 'place', settings: { ...settings }, sides: [side(), side()],
    turn: 0, current: 0, deadline: settings.place ? now + settings.place * SECOND : null, winner: null, moves: [],
  };
}

/** A stored game, or null when there is none or another version wrote it. */
export function restoreGame(stored: unknown): Game | null {
  const g = stored as Game | null | undefined;
  return g?.v === GAME_VERSION ? g : null;
}

/** When to send the next `wake`. null: not until something else happens. With nobody there, the game stands still. */
export function wakeAt(g: Game): number | null {
  return g.deadline === null || !g.sides.some((s) => s.present) ? null : g.deadline + GRACE_MS;
}

/** The only way a game changes. The one passed in is left as it was. */
export function step(before: Game, event: GameEvent, env: RulesEnv): Step {
  const g = JSON.parse(JSON.stringify(before)) as Game;
  g.moves = [];
  const did = event.type === 'action' ? act(g, event.player, event.action, env)
    : event.type === 'presence' ? presence(g, event.player, event.present, env)
    : event.type === 'leave' ? leave(g, event.player)
    : wake(g, env);
  if (did === 'done') return { game: g, tell: true, error: null };
  return { game: before, tell: false, error: did === 'ignored' ? null : did };
}

/** How many of this ship's cells were hit. */
export const hitsOn = ({ fleet, shots }: Pick<Side, 'fleet' | 'shots'>, ship: number): number =>
  cellsOf(FLEET[ship]!.length, fleet[ship]!)!.filter((cell) => shots.includes(cell)).length;

export const isSunk = (side: Pick<Side, 'fleet' | 'shots'>, ship: number): boolean => hitsOn(side, ship) === FLEET[ship]!.length;

type Outcome = 'done' | 'ignored' | GameRefusal;

function act(g: Game, player: Player, a: Action, env: RulesEnv): Outcome {
  const me = g.sides[player];
  if (!me) return 'bad-move';
  if (a.type === 'place') {
    if (g.phase !== 'place') return 'ignored';
    if (!isLegal(a.fleet)) return 'bad-fleet';
    me.fleet = a.fleet.map(({ cell, down }) => ({ cell, down }));
    if (a.ready && !me.ready) g.moves.push({ type: 'ready', player });
    me.ready = a.ready;
    beginIfReady(g, env);
    return 'done';
  }
  if (g.phase !== 'battle' || a.turn !== g.turn) return 'ignored';
  if (g.current !== player) return 'not-your-turn';
  if (!isCell(a.cell)) return 'bad-move';
  if (g.sides[otherOf(player)].shots.includes(a.cell)) return 'already-fired';
  fire(g, a.cell, false, env);
  return 'done';
}

function fire(g: Game, cell: number, auto: boolean, env: RulesEnv): void {
  const player = g.current, target = g.sides[otherOf(player)], ship = shipAt(target.fleet, cell);
  target.shots.push(cell);
  g.moves.push({ type: 'fired', player, cell, hit: ship !== null, sunk: ship !== null && isSunk(target, ship) ? ship : null, auto });
  if (FLEET.every((_, i) => isSunk(target, i))) finish(g, player);
  else startTurn(g, ship !== null && g.settings.again ? player : otherOf(player), env);
}

/** Nobody waits for someone who is away: the fleet they have is a legal one. */
function beginIfReady(g: Game, env: RulesEnv): void {
  if (g.sides.some((s) => s.ready) && g.sides.every((s) => s.ready || !s.present)) begin(g, env);
}

function begin(g: Game, env: RulesEnv): void {
  g.phase = 'battle';
  const first = env.randomInt(2) as Player;
  g.moves.push({ type: 'began', player: first });
  startTurn(g, first, env);
}

function startTurn(g: Game, player: Player, { now }: RulesEnv): void {
  g.turn++;
  g.current = player;
  const clock = g.sides[player].present ? g.settings.turn : AWAY_SECONDS;
  g.deadline = clock ? now + clock * SECOND : null;
}

const finish = (g: Game, winner: Player): void => { Object.assign(g, { phase: 'finished', winner, deadline: null }); };

// ---- Coming and going

function presence(g: Game, player: Player, present: boolean, env: RulesEnv): Outcome {
  const them = g.sides[player];
  if (!them || them.present === present) return 'ignored';
  const wasEmpty = !g.sides.some((s) => s.present);
  them.present = present;
  if (g.phase === 'place') {
    // The game stood still, so the time to place starts afresh.
    if (wasEmpty && g.settings.place) g.deadline = env.now + g.settings.place * SECOND;
    beginIfReady(g, env);
  } else if (g.phase === 'battle') {
    const clock = g.sides[g.current].present ? g.settings.turn : AWAY_SECONDS, fresh = clock ? env.now + clock * SECOND : null;
    if (wasEmpty) g.deadline = fresh;
    // Coming back does not add time: losing signal must not be a way to think longer.
    else if (g.current === player && !present) g.deadline = Math.min(g.deadline ?? Infinity, fresh!);
    else if (g.current === player && !g.settings.turn) g.deadline = null;
  }
  return 'done';
}

function leave(g: Game, player: Player): Outcome {
  if (!g.sides[player] || g.phase === 'finished') return 'ignored';
  g.sides[player].present = false;
  g.moves.push({ type: 'left', player });
  finish(g, otherOf(player));
  return 'done';
}

// ---- Time

function wake(g: Game, env: RulesEnv): Outcome {
  const at = wakeAt(g);
  if (at === null || env.now < at) return 'ignored';
  if (g.phase === 'place') begin(g, env);
  else {
    // Out of time: a shot at random, so that every match comes to an end.
    const { shots } = g.sides[otherOf(g.current)], free = Array.from({ length: CELLS }, (_, cell) => cell).filter((cell) => !shots.includes(cell));
    fire(g, free[env.randomInt(free.length)]!, true, env);
  }
  return 'done';
}
