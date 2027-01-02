import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { createTestHarness } from 'wrangler';
import { cellsOf, DEFAULT_SETTINGS, FLEET, type Action, type Player } from '@batalha-naval/rules';
import { game, type RoomAction, type RoomView } from '../src/room.ts';

// The real Worker with real rooms, on this computer, and the library's own client for each device. Needs `dist`: build first.

// What the client needs from a browser. The storage forgets, so that each connection is another device.
vi.stubGlobal('document', new EventTarget());
vi.stubGlobal('window', new EventTarget());
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });

const harness = createTestHarness({ workers: [{ configPath: new URL('../wrangler.jsonc', import.meta.url).pathname }] });
let server: string;
beforeAll(async () => { server = (await harness.listen()).url.href; }, 60_000);
afterAll(() => harness.close());

interface Device {
  state(): { link: string; view: RoomView | null; room: { you: string; creator: string } | null; problem: unknown };
  send(action: RoomAction): void;
  close(): void;
}
/** Its types need a browser's, which clash with the Worker's here, so TypeScript must not follow the path. */
const clientPath: string = '@ribeirolabs/multiplayer/client';
const client = (await import(clientPath)) as {
  newRoom(server: string): Promise<{ code: string }>;
  connect(options: { server: string; code: string; name: string; gameVersion: number }): Device;
};
const until = (check: () => void) => vi.waitFor(check, { timeout: 10_000, interval: 10 });

test('two devices play a whole match, a third stays out, and they go back to the lobby', async () => {
  const { code } = await client.newRoom(server);
  const enter = (name: string) => client.connect({ server, code, name, gameVersion: game.version });
  const ana = enter('Ana');
  await until(() => expect(ana.state().view?.people).toHaveLength(1));
  const bia = enter('Bia');
  await until(() => expect(ana.state().view?.people).toHaveLength(2));
  const late = enter('Caio');
  await until(() => expect(late.state()).toMatchObject({ link: 'closed', problem: 'full' }));

  const devices = [ana, bia], match = (d: Device) => d.state().view!.match!, play = (d: Device, action: Action) => d.send({ type: 'play', action });
  ana.send({ type: 'settings', settings: { ...DEFAULT_SETTINGS, cards: 1 } });
  ana.send({ type: 'start' });
  await until(() => devices.forEach((d) => expect(match(d)?.phase).toBe('place')));
  const fleets = devices.map((d) => match(d).seas[match(d).you].fleet!);
  devices.forEach((d, i) => play(d, { type: 'place', fleet: fleets[i]!, ready: true }));
  await until(() => devices.forEach((d) => expect(match(d).phase).toBe('battle')));

  // The one who begins knows where the other's ships are, only because this test does.
  const first = match(ana).turn!.player, other: Player = first === 0 ? 1 : 0;
  const good = fleets[other]!.flatMap((berth, i) => cellsOf(FLEET[i]!.length, berth)!), bad = Array.from({ length: 100 }, (_, cell) => cell);
  let gotCard = false;
  for (let turn = 1; match(ana).phase === 'battle'; turn++) {
    await until(() => devices.forEach((d) => expect(match(d).turn!.id).toBe(turn)));
    devices.forEach((d, i) => expect(match(d).seas[i === 0 ? 1 : 0].fleet).toBeNull());
    const shooter = match(ana).turn!.player;
    // Cards go through the real server too, and the other device only hears that there is one.
    const me = devices[shooter]!, them = devices[shooter === 0 ? 1 : 0]!, { hand } = match(me).cards!;
    expect(match(them).seas[shooter].cards).toBe(hand.length);
    if (hand.includes('salvo')) {
      play(me, { type: 'card', turn, play: { card: 'salvo' } });
      await until(() => expect(match(them).moves).toEqual([{ type: 'card', player: shooter, card: 'salvo', hid: false }]));
      expect(match(them).turn!.shots).toBe(2);
    }
    gotCard ||= hand.length > 0;
    play(devices[shooter]!, { type: 'fire', turn, cell: shooter === first ? good.shift()! : bad.shift()! });
    await until(() => expect(match(ana).turn?.id).not.toBe(turn));
    // With a full hand, both wait until one was swapped.
    const { choosing } = match(ana);
    if (choosing !== null) {
      const d = devices[choosing]!;
      await until(() => expect(match(d).cards!.offer).not.toBeNull());
      const { offer, hand: [drop] } = match(d).cards!;
      play(d, { type: 'swap', offer: offer!.id, drop: drop! });
      await until(() => devices.forEach((one) => expect(match(one).choosing).toBeNull()));
    }
  }
  expect(gotCard).toBe(true);
  await until(() => devices.forEach((d) => expect(match(d)).toMatchObject({ phase: 'finished', winner: first, seas: [{ fleet: fleets[0] }, { fleet: fleets[1] }] })));

  ana.send({ type: 'again' });
  await until(() => devices.forEach((d) => expect(d.state().view!.match).toBeNull()));
  devices.forEach((d) => d.close());
}, 60_000);
