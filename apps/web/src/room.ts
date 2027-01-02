import {
  createGame, DEFAULT_SETTINGS, readAction, readSettings, step, viewFor, wakeAt,
  type Action, type Game as Match, type GameEvent, type GameRefusal, type GameView, type Player, type RulesEnv, type Settings,
} from '@batalha-naval/rules';
import type { Env, Game } from '@ribeirolabs/multiplayer';

const PLAYERS = 2;

/** `id` is the place in the room. The rules know a player by their position in this list. */
interface Person { id: string; name: string; away: boolean; /** Removed during the match. */ gone: boolean }

export interface RoomState {
  settings: Settings;
  people: Person[];
  /** null: in the lobby. Holds both fleets. */
  match: Match | null;
}

export type RoomAction =
  | { type: 'settings'; settings: Settings }
  | { type: 'start' }
  /** Back to the lobby after a match. */
  | { type: 'again' }
  | { type: 'play'; action: Action };

export type RoomRefusal = GameRefusal | 'started' | 'name-taken' | 'too-few-players';

export interface RoomView {
  settings: Settings;
  /** In a match, by player: `people[match.you]` is you. */
  people: { id: string; name: string }[];
  match: GameView | null;
}

const rulesEnv = ({ now, random }: Env): RulesEnv => ({ now, randomInt: (below) => Math.floor(random() * below) });
const refuse = (refused: RoomRefusal) => ({ refused });

/** Joins the rules to a room. No rule of the game belongs here. */
export const game: Game<RoomState, RoomAction, RoomView> = {
  /** Raise it when the state, the actions or the view change, also in the rules. */
  version: 4,
  maxSeats: PLAYERS,

  create: () => ({ settings: DEFAULT_SETTINGS, people: [], match: null }),
  inLobby: (state) => state.match === null,
  players: (state) => state.people.filter((p) => !p.gone).map(({ id, away }) => ({ id, away })),

  readAction(raw) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { type, settings, action } = raw as Record<string, unknown>;
    if (type === 'start' || type === 'again') return { type };
    if (type === 'settings') {
      const read = readSettings(settings);
      return read && { type, settings: read };
    }
    const read = type === 'play' ? readAction(action) : null;
    return read && { type: 'play', action: read };
  },

  act(state, action, from, env) {
    switch (action.type) {
      case 'settings':
        return from.isCreator && !state.match ? { ...state, settings: action.settings } : state;
      case 'start':
        if (!from.isCreator || state.match) return state;
        if (state.people.filter((p) => !p.away).length < PLAYERS) return refuse('too-few-players');
        return { ...state, match: createGame(state.settings, rulesEnv(env)) };
      case 'again':
        if (!from.isCreator || state.match?.phase !== 'finished') return state;
        return { ...state, match: null, people: state.people.filter((p) => !p.gone) };
      case 'play': {
        if (!state.match) return state;
        const out = step(state.match, { type: 'action', player: playerOf(state, from.id), action: action.action }, rulesEnv(env));
        return out.error ? refuse(out.error) : withMatch(state, out.game);
      }
    }
  },

  seat(state, event, env) {
    const { id } = event, player = playerOf(state, id);
    const mark = (change: Partial<Person>): RoomState => ({ ...state, people: state.people.map((p) => (p.id === id ? { ...p, ...change } : p)) });
    const tell = (next: RoomState, e: GameEvent): RoomState => (next.match ? withMatch(next, step(next.match, e, rulesEnv(env)).game) : next);
    switch (event.type) {
      case 'joined':
        if (state.match) return refuse('started');
        if (state.people.some((p) => p.name.toLowerCase() === event.name.toLowerCase())) return refuse('name-taken');
        return { ...state, people: [...state.people, { id, name: event.name, away: false, gone: false }] };
      case 'away':
        return tell(mark({ away: true }), { type: 'presence', player, present: false });
      case 'back':
        return tell(mark({ away: false }), { type: 'presence', player, present: true });
      case 'left':
      case 'removed':
        // During a match the other one keeps their position.
        return state.match ? tell(mark({ away: true, gone: true }), { type: 'leave', player }) : { ...state, people: state.people.filter((p) => p.id !== id) };
    }
  },

  wakeAt: (state) => state.match && wakeAt(state.match),
  wake: (state, env) => (state.match ? withMatch(state, step(state.match, { type: 'wake' }, rulesEnv(env)).game) : state),

  view: (state, to) => ({
    settings: state.settings,
    people: state.people.map(({ id, name }) => ({ id, name })),
    match: state.match && viewFor(state.match, playerOf(state, to.id)),
  }),
};

/** During a match there are always two people in the list, so for anyone in it this is 0 or 1. */
const playerOf = (state: RoomState, id: string): Player => state.people.findIndex((p) => p.id === id) as Player;

/** The same state when the rules ignored it, which tells the library that nothing happened. */
const withMatch = (state: RoomState, match: Match): RoomState => (match === state.match ? state : { ...state, match });
