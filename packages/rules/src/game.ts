import { CELLS, cellsOf, FLEET, isCell, isLegal, randomFleet, shipAt, type Fleet, type RandomInt } from './board.ts';
import { MISSES_PER_CARD, countMiss, playCard, spring, swap, type Card, type Glimpse, type Offer, type Play, type StoredGlimpse, type Trap } from './cards.ts';
import { AWAY_SECONDS, DEAL_SECONDS, PAUSE_SECONDS, PAUSES, SWAP_SECONDS, type Settings } from './settings.ts';

const SECOND = 1000;
/** Something sent just before the clock ends still counts when it lands this much later. */
export const GRACE_MS = SECOND;
/** The least time on the clock after a pause. */
const BACK_MS = 5 * SECOND;
const GAME_VERSION = 3;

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
  // The rest is for the cards, and stays empty without them.
  hand: Card[];
  /** Waiting for a choice. Until then nobody shoots. */
  offer: Offer | null;
  /** How many offers there were. */
  offers: number;
  /** Shots in the water that have not brought a card yet. */
  misses: number;
  /** What this player hid in their sea. */
  traps: Trap[];
  /** What the other player was shown of this sea, oldest first. Apart from `shots`: it stays as it was seen. */
  seen: StoredGlimpse[];
  /** How many times a ship moved. */
  moved: number;
  /** Loses the next turn. */
  skip: boolean;
}

/** What just happened, in order, for the animations. Only the last step's. Some of it is secret: `viewFor` takes that out. */
export type Move =
  | { type: 'ready'; player: Player }
  /** The battle begins. */
  | { type: 'began'; player: Player }
  /** `player` shot at `cell` of the other's sea. `sunk`: the ship that went down with it. `auto`: their time ran out, and the cell was drawn. */
  | { type: 'fired'; player: Player; cell: number; hit: boolean; sunk: number | null; auto: boolean }
  /** Got a card, which is null for the other player. `full`: it waits until they choose what to give up for it. */
  | { type: 'dealt'; player: Player; card: Card | null; full: boolean }
  /** `took: false`: they kept what they had. */
  | { type: 'swapped'; player: Player; took: boolean }
  /** Played a card. `card` is null for the other player when something was hidden: a mirror or mines, they don't learn which. */
  | { type: 'card'; player: Player; card: Card | null; hid: boolean }
  /** A ship of `player` left, mended. `cell`: where it was hit, now water. */
  | { type: 'moved'; player: Player; cell: number }
  /** The other one shot at a mirror or a mine of `player`. */
  | { type: 'mirror' | 'mine'; player: Player; cell: number }
  /** `player` was shown these cells of the other's sea. The other one does not hear where a sonar looked. */
  | { type: 'revealed'; player: Player; by: 'mirror' | 'sonar'; cells: Glimpse[] }
  /** Lost this turn to a mine. */
  | { type: 'skipped'; player: Player }
  /** Out of the match for good. */
  | { type: 'left'; player: Player };

/** The game stands still. */
export interface Pause {
  /** Only they can end it early. */
  by: Player;
  /** What was left on the clock, ms. null when none ran. */
  left: number | null;
  /** When it ends by itself, ms. null: it does not. */
  until: number | null;
}

/** One match. Plain JSON, so a host can store it anywhere. Holds both fleets: never send it to anyone, send `viewFor`. */
export interface Game {
  v: number;
  phase: Phase;
  settings: Settings;
  sides: [Side, Side];
  /** Another number for every shot to be taken. */
  turn: number;
  current: Player;
  /** `current` may still play a card: one each turn, before shooting. */
  mayPlay: boolean;
  /** Shots that `current` has after this one. */
  extra: number;
  /** When this phase or turn ends by itself, ms. null when no clock runs. */
  deadline: number | null;
  paused: Pause | null;
  /** How many times each player has paused. */
  pauses: [number, number];
  /** In `finished`. */
  winner: Player | null;
  /** The next step replaces them. */
  moves: Move[];
}

export type Action =
  /** Where the ships are, so far. `ready: false` also takes back an earlier `ready: true`, until the battle begins. */
  | { type: 'place'; fleet: Fleet; ready: boolean }
  /** `turn` says what the player was looking at, so that a shot that arrives late is not taken for another. */
  | { type: 'fire'; turn: number; cell: number }
  /** Gives up `drop` from the hand for the card of this offer. null: keeps the hand as it is. */
  | { type: 'swap'; offer: number; drop: Card | null }
  | { type: 'card'; turn: number; play: Play }
  /** Stops the game for both, or goes on. */
  | { type: 'pause'; on: boolean };

export type GameEvent =
  | { type: 'action'; player: Player; action: Action }
  /** Someone went away or came back. How long to wait before calling a lost connection "away" is up to the host. */
  | { type: 'presence'; player: Player; present: boolean }
  /** Out of the match for good, such as someone the host removed. The other one wins. */
  | { type: 'leave'; player: Player }
  /** The time `wakeAt` asked for has come. Too early or too often does no harm. */
  | { type: 'wake' };

/**
 * bad-fleet: a ship leaves the sea or lies over another. already-fired: at that cell.
 * no-card: not in their hand. card-used: one each turn, before shooting. bad-target: the card can't go there.
 */
export type GameRefusal = 'no-card' | 'card-used' | 'bad-target' | 'not-your-turn' | 'bad-fleet' | 'already-fired' | 'bad-move';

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
  const side = (): Side => ({ fleet: randomFleet(randomInt), shots: [], present: true, ready: false, hand: [], offer: null, offers: 0, misses: 0, traps: [], seen: [], moved: 0, skip: false });
  return {
    v: GAME_VERSION, phase: 'place', settings: { ...settings }, sides: [side(), side()],
    turn: 0, current: 0, mayPlay: false, extra: 0, deadline: settings.place ? now + settings.place * SECOND : null, paused: null, pauses: [0, 0], winner: null, moves: [],
  };
}

/** A stored game, or null when there is none or another version wrote it. */
export function restoreGame(stored: unknown): Game | null {
  const g = stored as Game | null | undefined;
  if (g?.v !== GAME_VERSION && g?.v !== 2) return null;
  // Matches kept before there was a pause lack its fields.
  const game: Game = { ...g, v: GAME_VERSION, paused: g.paused ?? null, pauses: g.pauses ?? [0, 0] };
  // An offer used to be two cards to choose from: the next miss brings a card instead.
  if (g.v === 2) { game.moves = []; game.sides = g.sides.map((side) => (side.offer ? { ...side, offer: null, misses: MISSES_PER_CARD } : side)) as [Side, Side]; }
  return game;
}

/** When to send the next `wake`. null: not until something else happens. With nobody there, the game stands still. */
export function wakeAt(g: Game): number | null {
  if (!g.sides.some((s) => s.present)) return null;
  if (g.paused) return g.paused.until;
  return g.deadline === null ? null : g.deadline + GRACE_MS;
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
  if (a.type === 'pause') return a.on ? pause(g, player, env) : g.paused?.by === player ? resume(g, env) : 'ignored';
  if (a.type === 'place') {
    if (g.phase !== 'place') return 'ignored';
    if (!isLegal(a.fleet)) return 'bad-fleet';
    me.fleet = a.fleet.map(({ cell, down }) => ({ cell, down }));
    // Moved as the pause began: the ships stay there, but nobody gets ready.
    if (g.paused) return 'done';
    if (a.ready && !me.ready) g.moves.push({ type: 'ready', player });
    me.ready = a.ready;
    beginIfReady(g, env);
    return 'done';
  }
  if (g.phase !== 'battle' || g.paused) return 'ignored';
  if (a.type === 'swap') {
    const swapped = swap(g, player, a.offer, a.drop);
    if (swapped === 'done') startClock(g, env);
    return swapped;
  }
  if (a.turn !== g.turn || choosing(g) !== null) return 'ignored';
  if (g.current !== player) return 'not-your-turn';
  if (a.type === 'card') {
    const played = playCard(g, a.play);
    if (played === 'spent') passTurn(g, env);
    return played === 'spent' || played === 'free' ? 'done' : played;
  }
  if (!isCell(a.cell)) return 'bad-move';
  if (g.sides[otherOf(player)].shots.includes(a.cell)) return 'already-fired';
  fire(g, a.cell, false, env);
  return 'done';
}

function fire(g: Game, cell: number, auto: boolean, env: RulesEnv): void {
  const player = g.current, target = g.sides[otherOf(player)], ship = shipAt(target.fleet, cell);
  target.shots.push(cell);
  g.mayPlay = false;
  g.moves.push({ type: 'fired', player, cell, hit: ship !== null, sunk: ship !== null && isSunk(target, ship) ? ship : null, auto });
  if (FLEET.every((_, i) => isSunk(target, i))) return finish(g, player);
  if (ship === null) {
    spring(g, player, cell);
    countMiss(g, player, env.randomInt);
  } else if (g.settings.again) return startTurn(g, player, env);
  if (!g.extra) return passTurn(g, env);
  g.extra--;
  startTurn(g, player, env);
}

/** To the other one, unless they lose this turn. */
function passTurn(g: Game, env: RulesEnv): void {
  let next = otherOf(g.current);
  // Ends even when both lose one: each is lost only once.
  while (g.sides[next].skip) {
    g.sides[next].skip = false;
    g.moves.push({ type: 'skipped', player: next });
    next = otherOf(next);
  }
  g.extra = 0;
  g.mayPlay = true;
  startTurn(g, next, env);
}

/** Nobody waits for someone who is away: the fleet they have is a legal one. */
function beginIfReady(g: Game, env: RulesEnv): void {
  if (g.sides.some((s) => s.ready) && g.sides.every((s) => s.ready || !s.present)) begin(g, env);
}

function begin(g: Game, env: RulesEnv): void {
  g.phase = 'battle';
  const first = env.randomInt(2) as Player;
  g.moves.push({ type: 'began', player: first });
  g.mayPlay = true;
  startTurn(g, first, env);
}

/** The clock starts again for every shot. */
function startTurn(g: Game, player: Player, env: RulesEnv): void {
  g.turn++;
  g.current = player;
  startClock(g, env);
  // Nobody loses time to watching a card come in.
  if (g.deadline !== null && g.moves.some((move) => move.type === 'dealt')) g.deadline += DEAL_SECONDS * SECOND;
}

/** Who has to choose what to give up for a new card. Nothing else goes on meanwhile. */
export const choosing = (g: Game): Player | null => (g.sides[0].offer ? 0 : g.sides[1].offer ? 1 : null);
/** The one everybody waits for, in `battle`. */
const awaited = (g: Game): Player => choosing(g) ?? g.current;

function startClock(g: Game, { now }: RulesEnv): void {
  const clock = !g.sides[awaited(g)].present ? AWAY_SECONDS : g.settings.turn && choosing(g) !== null ? SWAP_SECONDS : g.settings.turn;
  g.deadline = clock ? now + clock * SECOND : null;
}

const finish = (g: Game, winner: Player): void => { Object.assign(g, { phase: 'finished', winner, deadline: null, paused: null }); };

// ---- Pausing

export const pausesLeft = (g: Game, player: Player): number | null => (g.settings.turn ? PAUSES - g.pauses[player] : null);

function pause(g: Game, player: Player, { now }: RulesEnv): Outcome {
  if (g.phase === 'finished' || g.paused || pausesLeft(g, player) === 0) return 'ignored';
  g.pauses[player]++;
  g.paused = { by: player, left: g.deadline === null ? null : Math.max(0, g.deadline - now), until: g.settings.turn ? now + PAUSE_SECONDS * SECOND : null };
  g.deadline = null;
  return 'done';
}

/** The clock goes on from where it was, with a moment at least to find one's way back. */
function resume(g: Game, env: RulesEnv): Outcome {
  const { left } = g.paused!, away = g.phase === 'battle' && !g.sides[awaited(g)].present;
  g.paused = null;
  const clock = away ? AWAY_SECONDS * SECOND : left === null ? null : Math.max(left, BACK_MS);
  g.deadline = clock === null ? null : env.now + clock;
  // Someone may have gone away meanwhile.
  if (g.phase === 'place') beginIfReady(g, env);
  return 'done';
}

// ---- Coming and going

function presence(g: Game, player: Player, present: boolean, env: RulesEnv): Outcome {
  const them = g.sides[player];
  if (!them || them.present === present) return 'ignored';
  const wasEmpty = !g.sides.some((s) => s.present);
  them.present = present;
  // `resume` sees to who is there.
  if (g.paused) return 'done';
  if (g.phase === 'place') {
    // The game stood still, so the time to place starts afresh.
    if (wasEmpty && g.settings.place) g.deadline = env.now + g.settings.place * SECOND;
    beginIfReady(g, env);
  } else if (g.phase === 'battle') {
    const left = g.deadline;
    if (wasEmpty) startClock(g, env);
    else if (awaited(g) === player && !present) { startClock(g, env); g.deadline = Math.min(left ?? Infinity, g.deadline!); }
    // Coming back does not add time: losing signal must not be a way to think longer.
    else if (awaited(g) === player && !g.settings.turn) g.deadline = null;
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
  if (g.paused) return resume(g, env);
  const chooser = choosing(g);
  if (g.phase === 'place') begin(g, env);
  else if (chooser !== null) {
    // Out of time: they keep what they had.
    swap(g, chooser, g.sides[chooser].offer!.id, null);
    startClock(g, env);
  } else {
    // Out of time: a shot at random, so that every match comes to an end.
    const { shots } = g.sides[otherOf(g.current)], free = Array.from({ length: CELLS }, (_, cell) => cell).filter((cell) => !shots.includes(cell));
    fire(g, free[env.randomInt(free.length)]!, true, env);
  }
  return 'done';
}
