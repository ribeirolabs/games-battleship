// The end of a match: a small sea of its own, where a giant peg comes down in the middle of your fleet.
import { BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, TorusGeometry, Vector3 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FLEET, type SeaView } from '@batalha-naval/rules';
import { cellsOfShip } from '../sea.ts';
import { between, Bits } from './bits.ts';
import type { Jolt } from './board.ts';
import { fall, smooth, spring, type Clock } from './clock.ts';
import { CHIP, COLORS, DROP, paintShip, peg, plastic, shipModel, STAR, TILE } from './models.ts';
import { sounds } from './sounds.ts';

const SIDE = 9, TILES = SIDE * SIDE, TURN = -0.42, PEG_SIZE = 4.2, PEG_Y = 0.95, FLOAT = 0.1;
/** Around the peg, in the order of FLEET: x, z, and lying along z or not. */
const SPOTS = [[0, -3.2, 0], [-3.2, 0.1, 1], [3.2, -0.2, 1], [-1.9, 3.3, 0], [1.8, 3.3, 0]] as const;
const LOOKS = {
  won: { floor: ['#ffcb1f', '#ffb81a'], tile: '#2f74e0', box: '#1547a6', bits: [COLORS.yellow, '#ffffff', COLORS.hit, '#57b0ff', COLORS.orange] },
  lost: { floor: ['#15163a', '#1a1c47'], tile: '#31509f', box: '#1c2c66', bits: ['#4b4f5c', '#8b95a5', COLORS.hit, '#31509f'] },
};

interface Ship { model: Group; /** The model without the marks on it. */ hull: Group; x: number; z: number; /** Over or under where it floats. */ up: number; roll: number; pitch: number }

/** A floor of wide rays, to be turned. */
function rays(part: number): BufferGeometry {
  const at: number[] = [], count = 28, far = 75;
  for (let i = part; i < count; i += 2) {
    const a = (i / count) * Math.PI * 2, b = ((i + 1) / count) * Math.PI * 2;
    at.push(0, 0, 0, Math.cos(b) * far, 0, Math.sin(b) * far, Math.cos(a) * far, 0, Math.sin(a) * far);
  }
  const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(at, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export class Finale {
  readonly group = new Group();
  private floor = new Group();
  private stand = new Group();
  private tiles: InstancedMesh;
  private chips: Bits;
  private drops: Bits;
  private ships: Ship[];
  private peg: Mesh;
  private t = 0;
  /** Since the peg came down, seconds. */
  private shock = -Infinity;
  private bursts = 0;
  private next = Infinity;
  private gone = false;

  /** `sea`: yours, as the match left it. `calm`: nothing moves. */
  constructor(private clock: Clock, private jolt: Jolt, sea: SeaView, private won: boolean, private calm: boolean) {
    const look = LOOKS[won ? 'won' : 'lost'];
    look.floor.forEach((color, i) => { const mesh = new Mesh(rays(i), plastic(color, 0.9)); mesh.receiveShadow = true; this.floor.add(mesh); });
    this.floor.position.y = -1.3;
    const box = new Mesh(new RoundedBoxGeometry(SIDE + 0.8, 1.1, SIDE + 0.8, 5, 0.42), plastic(look.box));
    box.position.y = -0.72;
    this.tiles = new InstancedMesh(TILE, plastic(look.tile), TILES);
    this.tiles.frustumCulled = false;
    for (const mesh of [box, this.tiles]) mesh.castShadow = mesh.receiveShadow = true;
    this.peg = peg(!won);
    if (won) this.peg.material = new MeshStandardMaterial({ color: '#ffc31a', roughness: 0.16, metalness: 0.55, emissive: '#a86400', emissiveIntensity: 0.35 });
    this.peg.scale.setScalar(PEG_SIZE);
    this.peg.position.y = PEG_Y;
    this.ships = SPOTS.map(([x, z, down], ship) => {
      const model = new Group(), hull = shipModel(ship), berth = (sea.fleet ?? sea.sunk)[ship];
      model.add(hull);
      model.rotation.order = 'YXZ';
      model.rotation.y = down ? -Math.PI / 2 : 0;
      // It keeps the marks of the battle.
      if (berth) cellsOfShip(ship, berth).forEach((cell, i) => {
        if (!sea.hits.includes(cell)) return;
        const mark = peg(true);
        mark.position.set(i - FLEET[ship]!.length / 2 + 0.5, 0.3, 0);
        model.add(mark);
      });
      this.stand.add(model);
      return { model, hull, x, z, up: 0, roll: 0, pitch: 0 };
    });
    this.lost = won ? sea.sunk.map((one) => one !== null) : FLEET.map(() => true);
    this.stand.rotation.y = TURN;
    this.stand.add(box, this.tiles, this.peg);
    this.group.add(this.floor, this.stand);
    this.chips = new Bits(this.stand, CHIP, new MeshStandardMaterial({ roughness: 0.25 }), 320);
    this.drops = new Bits(this.stand, DROP, new MeshStandardMaterial({ roughness: 0.25 }), 160);
  }
  /** Which ships end up under the water. */
  private lost: boolean[];

  /** The ground it takes, for the camera. */
  get corners(): Vector3[] {
    this.group.updateMatrixWorld();
    return [[-4.9, -4.9], [4.9, -4.9], [-4.9, 4.9], [4.9, 4.9]].map(([x, z]) => new Vector3(x, 0, z).applyAxisAngle(new Vector3(0, 1, 0), TURN).add(this.group.position));
  }

  /** `landed`: the peg is in, and the page may tell the result. */
  async play(landed: () => void): Promise<void> {
    const { clock, jolt, won, ships } = this;
    if (this.calm) {
      ships.forEach((ship, i) => this.lost[i] && this.under(i, 1));
      sounds.finale(won);
      return landed();
    }
    if (won) for (const ship of ships) ship.up = -2;
    this.peg.position.y = 24;
    await clock.wait(0.35);
    if (this.gone) return;
    sounds.falling();
    await clock.run(0.5, (k) => { this.peg.position.y = 24 + (PEG_Y - 24) * k; this.peg.rotation.y = k * 5; this.peg.scale.set(PEG_SIZE * (1 - 0.25 * k), PEG_SIZE * (1 + 0.4 * k), PEG_SIZE * (1 - 0.25 * k)); }, fall);
    if (this.gone) return;
    void clock.run(0.9, (k) => { const tall = 1 - Math.exp(-5 * k) * Math.cos(k * 22) * 0.45 * (1 - k); this.peg.scale.set(PEG_SIZE * (2 - tall), PEG_SIZE * tall, PEG_SIZE * (2 - tall)); });
    sounds.boom(1);
    clock.hold(0.1);
    jolt.shake(won ? 0.5 : 0.6);
    jolt.flash(won ? 0.7 : 0.35);
    this.shock = 0;
    this.star();
    this.ring(won ? '#ffffff' : COLORS.hit);
    this.burst(0, 0, won ? 130 : 70, 1.5);
    this.splash(0, 0, 50, 1.8);
    landed();
    sounds.finale(won);
    await clock.wait(won ? 0.3 : 0.55);
    await Promise.all(ships.map(async (ship, i) => {
      await clock.wait(i * (won ? 0.13 : 0.24));
      if (this.gone) return;
      if (won) await this.leap(ship, i); else await this.sink(ship, i);
    }));
    if (won) this.next = this.t + 0.3;
  }

  /** Out of the water in an arc, and down with a splash. */
  private async leap(ship: Ship, i: number): Promise<void> {
    sounds.splash();
    this.splash(ship.x, ship.z, 14, 1);
    if (this.lost[i]) { this.under(i, 1); return this.clock.run(0.8, (k) => { ship.up = -2 + k * 1.72; }, spring); }
    await this.clock.run(0.62, (k) => { ship.up = -2 * (1 - k) + Math.sin(k * Math.PI) * 3; ship.pitch = Math.cos(k * Math.PI) * 0.55 * Math.min(1, (1 - k) * 4); });
    if (this.gone) return;
    sounds.drop();
    this.splash(ship.x, ship.z, 18, 1.1);
    this.jolt.shake(0.08);
    await this.clock.run(0.6, (k) => { ship.up = -0.22 * Math.sin(k * 9) * (1 - k); ship.roll = Math.sin(k * 12) * 0.16 * (1 - k); ship.pitch = 0; });
  }
  /** One end up, and then down to half of it. */
  private async sink(ship: Ship, i: number): Promise<void> {
    sounds.glug();
    this.splash(ship.x, ship.z, 16, 0.9);
    await this.clock.run(1.3, (k) => this.under(i, k), smooth);
  }
  private under(i: number, k: number): void {
    const ship = this.ships[i]!, side = i % 2 ? 1 : -1, half = FLEET[i]!.length / 2;
    if (k > 0.35) paintShip(ship.hull, 'sunk');
    ship.pitch = side * (0.16 + 0.34 / half) * k;
    ship.roll = side * 0.22 * k;
    ship.up = -0.28 * k;
  }

  private burst(x: number, z: number, count: number, force: number): void {
    const { bits } = LOOKS[this.won ? 'won' : 'lost'];
    for (let i = 0; i < count; i++) {
      const angle = between(0, Math.PI * 2), out = between(1, 5.5) * force;
      this.chips.throw({ at: new Vector3(x, 1, z), speed: new Vector3(Math.cos(angle) * out, between(7, 14) * Math.sqrt(force), Math.sin(angle) * out), life: between(1.6, 2.8), size: between(0.2, 0.46), color: bits[i % bits.length]!, gravity: 14, drag: 0.4, spin: between(2, 9) });
    }
  }
  private splash(x: number, z: number, count: number, force: number): void {
    for (let i = 0; i < count; i++) {
      const angle = between(0, Math.PI * 2), out = between(0.5, 2.4) * force;
      this.drops.throw({ at: new Vector3(x, 0.3, z), speed: new Vector3(Math.cos(angle) * out, between(3, 7) * force, Math.sin(angle) * out), life: between(0.6, 1.1), size: between(0.12, 0.3), color: ['#ffffff', '#bfe2ff', '#7fc0ff'][i % 3]!, floor: 0.15 });
    }
  }
  private star(): void {
    for (const [color, part, y] of [['#ff6a1a', 1, 0.6], [this.won ? '#ffffff' : COLORS.yellow, 0.74, 0.64]] as const) {
      const mesh = new Mesh(STAR, new MeshBasicMaterial({ color }));
      mesh.position.y = y;
      this.briefly(mesh, 0.38, (k) => mesh.scale.setScalar(Math.max(0.01, 5.5 * part * (k < 0.35 ? 0.5 + k / 0.7 : 1 - ((k - 0.35) / 0.65) ** 2))));
    }
  }
  private ring(color: string): void {
    const mesh = new Mesh(new TorusGeometry(1, 0.05, 8, 64).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color, transparent: true }));
    mesh.position.y = 0.4;
    this.briefly(mesh, 0.8, (k) => { mesh.scale.setScalar(1 + 9 * (1 - (1 - k) ** 3)); mesh.material.opacity = 1 - k; });
  }
  private briefly(mesh: Mesh<BufferGeometry, MeshBasicMaterial>, length: number, draw: (k: number) => void): void {
    this.stand.add(mesh);
    void this.clock.run(length, draw).then(() => { this.stand.remove(mesh); mesh.material.dispose(); if (mesh.geometry !== STAR) mesh.geometry.dispose(); });
  }

  private heightAt(x: number, z: number): number {
    const r = Math.hypot(x, z), since = this.shock - r / 11;
    return Math.sin(this.t * 1.7 + x * 0.6 + z * 0.45) * 0.07 + (since > 0 ? Math.exp(-since * 3.2 - r * 0.12) * Math.sin(since * 13) * 0.75 : 0);
  }

  step(dt: number): void {
    if (!this.calm) this.t += dt;
    this.shock += dt;
    // A few more rounds of confetti, and then the sea alone.
    if (this.t > this.next && this.bursts < 5) {
      const side = this.bursts++ % 2 ? 1 : -1;
      this.next = this.t + 0.75;
      this.burst(side * 4.6, between(-3, 3), 34, 1);
      sounds.popper();
    }
    const matrix = new Matrix4(), half = (SIDE - 1) / 2;
    for (let i = 0; i < TILES; i++) {
      const x = (i % SIDE) - half, z = Math.floor(i / SIDE) - half;
      this.tiles.setMatrixAt(i, matrix.makeTranslation(x, this.heightAt(x, z) - 0.05, z));
    }
    this.tiles.instanceMatrix.needsUpdate = true;
    for (const { model, x, z, up, roll, pitch } of this.ships) {
      model.position.set(x, FLOAT + up + this.heightAt(x, z) * 1.3, z);
      model.rotation.x = roll + Math.sin(this.t * 1.3 + x) * 0.035;
      model.rotation.z = pitch + Math.sin(this.t * 1.1 + z) * 0.025;
    }
    if (this.won) this.floor.rotation.y = this.t * 0.07;
    this.stand.rotation.y = TURN + Math.sin(this.t * 0.4) * 0.09;
    this.chips.step(dt);
    this.drops.step(dt);
  }

  dispose(): void {
    this.gone = true;
    this.group.removeFromParent();
    this.tiles.dispose();
    for (const mesh of this.floor.children as Mesh[]) mesh.geometry.dispose();
  }
}
