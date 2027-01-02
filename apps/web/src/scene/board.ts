import {
  CanvasTexture, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, PointLight, BoxGeometry, SRGBColorSpace, TorusGeometry, Vector3, type Object3D,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CELLS, FLEET, SIZE, type Berth, type SeaView } from '@batalha-naval/rules';
import { cellsOfShip, type Shot } from '../sea.ts';
import { between, Bits } from './bits.ts';
import { fall, smooth, spring, type Clock } from './clock.ts';
import { aimFrame, BEAM, CHIP, COLORS, DROP, HOLE, paintShip, peg, plastic, seenMark, shipModel, trapModel, STAR, TILE, type Paint } from './models.ts';
import { sounds } from './sounds.ts';

/** The height of a peg's foot in an empty cell, and of a ship lying in the board. */
const PEG_Y = 0.1, SHIP_Y = -0.04, LOW = 0.5;
const columnOf = (cell: number) => cell % SIZE, rowOf = (cell: number) => Math.floor(cell / SIZE);
const middle = (cell: number, y = 0) => new Vector3(columnOf(cell) - 4.5, y, rowOf(cell) - 4.5);
function berthAt(ship: number, { cell, down }: Berth, y = SHIP_Y): Vector3 {
  const extra = (FLEET[ship]!.length - 1) / 2;
  return middle(cell, y).add(down ? new Vector3(0, 0, extra) : new Vector3(extra, 0, 0));
}

/** What an impact does outside the board: shakes the camera and lights up the screen, from 0 to 1. */
export interface Jolt { shake(force: number): void; flash(force: number): void }

export type Impact = 'miss' | 'hit' | 'sunk';

interface Peg { mesh: Mesh; cell: number; hit: boolean; loose: boolean }
/** Something lying on a cell: a mark or a trap. */
interface Piece { model: Object3D; kind: string }
interface Ship { model: Group; berth: Berth; /** From 0, under the board, to 1, in place. */ up: number; held: boolean }

/** One half of the case: a sea of a hundred tiles, its ships and its pegs. */
export class Board {
  readonly group = new Group();
  private tiles = new InstancedMesh(TILE, plastic('#2f74e0'), CELLS);
  private holes = new InstancedMesh(HOLE, new MeshBasicMaterial({ color: COLORS.hole }), CELLS);
  private light = new PointLight(COLORS.orange, 0, 9, 1.4);
  private frames = [aimFrame(), aimFrame(), aimFrame(), aimFrame()];
  private chips: Bits;
  private drops: Bits;
  private low = new Float32Array(CELLS);
  private waves: { cell: number; t: number; force: number }[] = [];
  private pegs = new Map<number, Peg>();
  private ships: (Ship | null)[] = FLEET.map(() => null);
  private traps = new Map<number, Piece>();
  private sprung = new Set<number>();
  private seen = new Map<number, Piece>();
  private brief = new Set<Object3D>();
  private stale = true;

  constructor(private clock: Clock, private jolt: Jolt) {
    const box = new Mesh(new RoundedBoxGeometry(11.9, 1.1, 11.9, 5, 0.42), plastic(COLORS.box)), well = new Mesh(new BoxGeometry(10.1, 0.05, 10.1), plastic(COLORS.well, 0.6));
    box.position.set(-0.28, -0.72, -0.28);
    well.position.y = -0.18;
    for (const mesh of [box, well, this.tiles]) mesh.receiveShadow = true;
    box.castShadow = this.tiles.castShadow = true;
    this.tiles.frustumCulled = this.holes.frustumCulled = false;
    for (const frame of this.frames) frame.visible = false;
    this.group.add(box, well, this.tiles, this.holes, this.light, ...this.frames);
    this.chips = new Bits(this.group, CHIP, new MeshStandardMaterial({ roughness: 0.25 }), 260);
    this.drops = new Bits(this.group, DROP, new MeshStandardMaterial({ roughness: 0.25 }), 120);
    for (let i = 0; i < SIZE; i++) { this.letter('ABCDEFGHIJ'[i]!, i - 4.5, -5.42); this.letter(String(i + 1), -5.42, i - 4.5); }
  }

  get busy(): boolean { return this.stale || this.waves.length > 0 || this.chips.busy || this.drops.busy; }

  private letter(text: string, x: number, z: number): void {
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!;
    canvas.width = canvas.height = 96;
    pen.fillStyle = '#fff';
    pen.font = "62px 'Bowlby One', Impact, sans-serif";
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.fillText(text, 48, 51);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 4;
    const mesh = new Mesh(new PlaneGeometry(0.62, 0.62).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    mesh.position.set(x, -0.155, z);
    this.group.add(mesh);
  }

  clear(): void {
    this.pegs.forEach(({ mesh }) => this.group.remove(mesh));
    this.pegs.clear();
    this.ships.forEach((ship) => ship && this.group.remove(ship.model));
    this.ships.fill(null);
    for (const pieces of [this.traps, this.seen]) { pieces.forEach(({ model }) => this.group.remove(model)); pieces.clear(); }
    this.sprung.clear();
    this.brief.forEach((one) => this.group.remove(one));
    this.brief.clear();
    this.waves = [];
    this.chips.clear();
    this.drops.clear();
    this.low.fill(0);
    this.light.intensity = 0;
    this.aim([]);
  }

  /** The sea as it stands, with no animation. */
  show(sea: SeaView): void {
    const { hits, misses, sunk, fleet } = sea;
    this.clear();
    (fleet ?? sunk).forEach((berth, ship) => {
      if (!berth) return;
      const one = this.launch(ship, berth);
      one.up = 1;
      one.model.position.copy(berthAt(ship, berth));
      if (sunk[ship]) this.paint(ship, 'sunk');
      for (const cell of cellsOfShip(ship, berth)) this.low[cell] = LOW;
    });
    for (const cell of misses) this.plant(cell, false);
    for (const cell of hits) this.plant(cell, true);
    for (const trap of sea.traps) if (trap.sprung) this.sprung.add(trap.cell); else this.lay(this.traps, trap.cell, trap.kind, trapModel(trap.kind));
    for (const { cell, ship, old } of sea.seen) this.lay(this.seen, cell, markOf(ship, old), seenMark(ship, old));
    this.stale = true;
  }

  /** Frames these cells, four at most. */
  aim(cells: number[]): void {
    this.stale = true;
    this.frames.forEach((frame, i) => {
      const cell = cells[i];
      frame.visible = cell !== undefined;
      if (cell === undefined) return;
      frame.position.copy(middle(cell, 0.16));
      void this.clock.run(0.25, (k) => frame.scale.setScalar(1.25 - 0.25 * k), spring);
    });
  }

  // ---- What the cards do

  private lay(pieces: Map<number, Piece>, cell: number, kind: string, model: Object3D): Piece {
    const made = { model, kind };
    this.take(pieces, cell);
    model.position.copy(middle(cell, PEG_Y));
    this.group.add(model);
    pieces.set(cell, made);
    this.stale = true;
    return made;
  }
  private take(pieces: Map<number, Piece>, cell: number): void {
    const piece = pieces.get(cell);
    if (piece) this.group.remove(piece.model);
    pieces.delete(cell);
    this.stale = true;
  }
  private pop({ model }: Piece): void { void this.clock.run(0.5, (k) => model.scale.setScalar(Math.max(0.01, k)), spring); }

  /** What in this sea is not on the board yet, apart from shots. */
  private news({ hits, misses, traps, seen, fleet, sunk }: SeaView) {
    return {
      mended: misses.filter((cell) => this.pegs.get(cell)?.hit),
      wounded: hits.filter((cell) => this.pegs.get(cell)?.hit === false),
      hidden: traps.filter(({ cell, sprung }) => !sprung && !this.traps.has(cell)),
      sprung: traps.filter(({ cell, sprung }) => sprung && !this.sprung.has(cell)),
      shown: seen.filter(({ cell, ship, old }) => this.seen.get(cell)?.kind !== markOf(ship, old)),
      moved: (fleet ?? sunk).flatMap((berth, ship) => {
        const one = this.ships[ship];
        return berth && one && (one.held || one.berth.cell !== berth.cell || one.berth.down !== berth.down) ? [{ ship, berth }] : [];
      }),
    };
  }
  stirs(sea: SeaView): boolean { return Object.values(this.news(sea)).some((list) => list.length > 0); }

  /** The other one hid something here: the whole sea moves, so that nothing tells where. */
  async stir(): Promise<void> {
    sounds.splash();
    this.jolt.shake(0.12);
    for (let column = 0; column < SIZE; column++) {
      for (let row = column % 2; row < SIZE; row += 2) { this.waves.push({ cell: row * SIZE + column, t: 0, force: 0.3 }); this.spray(middle(row * SIZE + column), 2); }
      await this.clock.wait(0.07);
    }
    await this.clock.wait(0.35);
  }

  /** A sonar goes over the whole sea, once and a half. Its owner never learns where it looked. */
  async sweep(good: boolean): Promise<void> {
    const color = good ? COLORS.yellow : '#ff5a4c', center = new Vector3(0, 0.34, 0), length = 1.7, turns = Math.PI * 3;
    const beam = new Mesh(BEAM, new MeshBasicMaterial({ color, vertexColors: true, transparent: true, depthTest: false, side: DoubleSide }));
    beam.position.copy(center);
    let next = 0;
    this.briefly(beam, length, (k) => {
      beam.scale.setScalar(4.9 * Math.min(1, k * 6));
      beam.rotation.y = -k * turns;
      beam.material.opacity = 0.85 * Math.min(1, (1 - k) * 5);
      // The sea rises under its front.
      if (k < next) return;
      next += 0.035;
      const angle = -k * turns;
      for (const r of [1.6, 3.8]) this.waves.push({ cell: Math.floor(5 - Math.sin(angle) * r) * SIZE + Math.floor(5 + Math.cos(angle) * r), t: 0, force: 0.2 });
    });
    for (let i = 0; i < 3; i++) { sounds.ping(); this.ring(center, color, 4.4, 0.9); await this.clock.wait(length / 3); }
  }

  /** Two shots are made ready over this sea. */
  async load(): Promise<void> {
    const { clock } = this, pegs = [-1.5, 1.5].map((x) => { const mesh = peg(true); mesh.position.set(x, 1.6, 0); mesh.scale.setScalar(0.01); return mesh; });
    for (const mesh of pegs) {
      this.group.add(mesh);
      this.brief.add(mesh);
      sounds.load();
      this.jolt.shake(0.1);
      this.ring(mesh.position, COLORS.yellow, 2, 0.5);
      this.star(mesh.position, 1.7);
      this.waves.push({ cell: mesh.position.x < 0 ? 43 : 46, t: 0, force: 0.5 });
      void clock.run(0.5, (k) => { mesh.scale.setScalar(Math.max(0.01, 3.4 * k)); mesh.rotation.y = k * 3; }, spring);
      await clock.wait(0.3);
    }
    await clock.wait(0.45);
    sounds.launch();
    // Off to the hand that will shoot them.
    await clock.run(0.35, (k) => pegs.forEach((mesh) => { mesh.position.y = 1.6 + Math.sin(k * Math.PI) * 1.5; mesh.position.z = k * 11; mesh.rotation.x = k * 7; mesh.scale.setScalar(3.4 - 2.2 * k); }), fall);
    for (const mesh of pegs) { this.group.remove(mesh); this.brief.delete(mesh); }
  }

  /** The peg of an old hit flies out: its ship is whole again. */
  private async mend(cell: number): Promise<void> {
    const { mesh } = this.pegs.get(cell)!, spot = middle(cell), from = mesh.position.y;
    sounds.mend();
    for (let i = 0; i < 3; i++) await this.clock.run(0.09, (k) => { mesh.rotation.y = (i + k) * 1.2; mesh.position.y = from + (i + k) * 0.08; });
    this.glow(spot, 40);
    this.star(spot, 1.5);
    this.ring(spot, COLORS.yellow, 2.2, 0.6);
    this.scatter(spot, 30, [COLORS.yellow, '#ffffff', '#a9b2bf'], 0.8);
    await this.clock.run(0.5, (k) => { mesh.position.y = from + 0.24 + k * 6; mesh.rotation.set(k * 9, k * 5, 0); mesh.scale.setScalar(Math.max(0.01, 1 + k * 0.8 - Math.max(0, k - 0.7) * 6)); });
    this.group.remove(mesh);
  }

  /** Plays what the cards changed. Shots come first, with `shoot`. */
  async follow(sea: SeaView): Promise<void> {
    const { clock, jolt } = this, { mended, wounded, hidden, sprung, shown, moved } = this.news(sea);
    for (const cell of this.seen.keys()) if (!sea.seen.some((s) => s.cell === cell)) this.take(this.seen, cell);
    for (const { cell, kind } of sprung) {
      const spot = middle(cell);
      this.sprung.add(cell);
      this.take(this.traps, cell);
      this.waves.push({ cell, t: 0, force: 0.8 });
      if (kind === 'mine') {
        sounds.boom(0.9);
        jolt.shake(0.3);
        this.glow(spot, 50);
        this.star(spot, 1.6);
        this.scatter(spot, 50, ['#1b2233', '#3a4560', COLORS.hit, COLORS.orange], 1);
      } else {
        sounds.glass();
        jolt.shake(0.12);
        this.ring(spot, '#c9f2ff', 2.6, 0.6);
        this.scatter(spot, 46, ['#ffffff', '#c9f2ff', '#8fdcf7', COLORS.yellow], 0.85);
      }
      await clock.wait(0.7);
    }
    for (const cell of mended) await this.mend(cell);
    for (const { ship, berth } of moved) {
      const old = this.ships[ship]!.berth;
      if (old.cell !== berth.cell || old.down !== berth.down) {
        sounds.lift();
        this.paint(ship, 'held');
        this.move(ship, this.ships[ship]!.berth, true);
        await clock.wait(0.25);
        this.move(ship, berth, true, 0.6);
        await clock.wait(0.7);
      }
      this.move(ship, berth, false);
      this.paint(ship, sea.sunk[ship] ? 'sunk' : 'plain');
      await clock.wait(0.2);
      sounds.splash();
      for (const cell of cellsOfShip(ship, berth)) { this.waves.push({ cell, t: 0, force: 0.25 }); this.spray(middle(cell), 8); }
      await clock.wait(0.3);
    }
    for (const [cells, hit] of [[mended, false], [wounded, true]] as const) for (const cell of cells) {
      this.group.remove(this.pegs.get(cell)!.mesh);
      const { mesh } = this.plant(cell, hit);
      sounds.splash();
      this.ring(middle(cell), '#ffffff', 1.5, 0.6);
      this.spray(middle(cell), 24);
      await clock.run(0.5, (k) => mesh.scale.setScalar(Math.max(0.01, k)), spring);
    }
    if (shown.length) {
      const center = shown.reduce((sum, { cell }) => sum.add(middle(cell)), new Vector3()).divideScalar(shown.length);
      // Only marks that turned old change in place, with no fuss.
      if (shown.some(({ cell }) => !this.seen.has(cell))) { sounds.ping(); this.ring(center, '#ffffff', 2.4, 0.8); await clock.wait(0.2); this.ring(center, COLORS.yellow, 2.4, 0.8); }
      for (const { cell, ship, old } of shown) { this.pop(this.lay(this.seen, cell, markOf(ship, old), seenMark(ship, old))); await clock.wait(0.05); }
      await clock.wait(0.7);
    }
    for (const { cell, kind } of hidden) {
      const piece = this.lay(this.traps, cell, kind, trapModel(kind)), { model } = piece;
      await clock.run(0.42, (k) => { model.position.y = PEG_Y + 5 * (1 - k); model.rotation.set((1 - k) * 5, (1 - k) * 4, 0); model.scale.setScalar(2.2 - 1.2 * k); }, fall);
      sounds.drop();
      sounds.splash();
      jolt.shake(0.1);
      this.pop(piece);
      this.ring(middle(cell), kind === 'mirror' ? '#c9f2ff' : '#ffffff', 1.7, 0.6);
      this.spray(middle(cell), 26);
      this.waves.push({ cell, t: 0, force: 0.5 });
      await clock.wait(0.45);
    }
  }
  private spray(spot: Vector3, count: number): void {
    for (let i = 0; i < count; i++) this.drops.throw({ ...burst(spot, 0.4, 1.9, 3.5, 8), life: between(0.6, 1.1), size: between(0.1, 0.26), color: ['#ffffff', '#bfe2ff', '#7fc0ff'][i % 3]!, floor: 0.15 });
  }

  // ---- Ships

  paint(ship: number, paint: Paint): void { const one = this.ships[ship]; if (one) { paintShip(one.model, paint); this.stale = true; } }

  private launch(ship: number, berth: Berth): Ship {
    const model = shipModel(ship), made: Ship = { model, berth, up: 0, held: false };
    model.position.copy(berthAt(ship, berth, -1));
    model.rotation.y = berth.down ? -Math.PI / 2 : 0;
    this.group.add(model);
    return (this.ships[ship] = made);
  }

  /** Slides a ship to another berth. While `held`, it floats over the board. */
  move(ship: number, berth: Berth, held: boolean, length = held ? 0.09 : 0.2): void {
    const one = this.ships[ship];
    if (!one || (one.held === held && one.berth.cell === berth.cell && one.berth.down === berth.down)) return;
    Object.assign(one, { berth, held });
    const from = one.model.position.clone(), to = berthAt(ship, berth, held ? 0.75 : SHIP_Y), turned = one.model.rotation.y, turn = berth.down ? -Math.PI / 2 : 0;
    void this.clock.run(length, (k) => {
      if (one.berth !== berth || one.held !== held) return;
      one.model.position.lerpVectors(from, to, k);
      if (turned !== turn) one.model.position.y += Math.sin(k * Math.PI) * 0.7;
      one.model.rotation.y = turned + (turn - turned) * k;
    }, smooth);
  }

  /** Brings up the ships still hidden, such as the other's at the end. */
  async reveal(fleet: Berth[]): Promise<void> {
    await Promise.all(fleet.map(async (berth, ship) => {
      if (this.ships[ship]) return;
      const one = this.launch(ship, berth);
      await this.clock.wait(ship * 0.12);
      await this.rise(ship, one, 0.9);
    }));
  }
  private rise(ship: number, one: Ship, length: number): Promise<void> {
    return this.clock.run(length, (k) => { one.up = Math.min(1, k); one.model.position.copy(berthAt(ship, one.berth, -0.62 + k * (0.62 + SHIP_Y))); }, spring);
  }

  // ---- Shots

  private plant(cell: number, hit: boolean): Peg {
    const mesh = peg(hit), made = { mesh, cell, hit, loose: false };
    mesh.position.copy(middle(cell, PEG_Y));
    this.group.add(mesh);
    this.pegs.set(cell, made);
    return made;
  }

  /** `good`: for whoever is looking. */
  async shoot({ cell, hit, sunk }: Shot, berth: Berth | null, good: boolean, tell: (what: Impact) => void): Promise<void> {
    const { clock, jolt } = this, over = middle(cell, 4.2), from = new Vector3(over.x * 0.3, 1.2, 10.5), one = this.plant(cell, hit), { mesh } = one;
    one.loose = true;
    sounds.launch();
    // Up with a spin, still for a moment, and down hard.
    await clock.run(0.46, (k) => {
      mesh.position.lerpVectors(from, over, k).y += Math.sin(k * Math.PI) * 1.4;
      mesh.rotation.set(k * Math.PI * 4, 0, (1 - k) * 2);
      mesh.scale.setScalar(1.25);
    }, smooth);
    await clock.run(0.1, (k) => { mesh.position.y = 4.2 + k * 0.35; });
    const foot = this.footOf(cell);
    await clock.run(0.13, (k) => { mesh.position.y = 4.55 + (foot - 4.55) * k; mesh.scale.set(1.25 - 0.5 * k, 1.25 + 0.7 * k, 1.25 - 0.5 * k); }, fall);
    mesh.rotation.set(0, 0, 0);
    one.loose = false;
    this.aim([]);
    void clock.run(0.55, (k) => { const tall = 1 - Math.exp(-5 * k) * Math.cos(k * 20) * 0.5 * (1 - k); mesh.scale.set(2 - tall, tall, 2 - tall); });
    sounds.peg();
    this.waves.push({ cell, t: 0, force: hit ? 1 : 0.34 });
    const spot = middle(cell);
    tell(hit ? 'hit' : 'miss');
    if (!hit) {
      sounds.splash();
      clock.hold(0.03);
      jolt.shake(0.08);
      this.ring(spot, '#ffffff', 1.5, 0.6);
      this.spray(spot, 34);
      return clock.wait(0.55);
    }
    sounds.boom(0.85);
    clock.hold(0.09);
    jolt.shake(0.34);
    jolt.flash(0.5);
    this.glow(spot, 60);
    this.ring(spot, COLORS.yellow, 3, 0.5);
    this.star(spot, 1.9);
    this.scatter(spot, 60, [COLORS.hit, COLORS.orange, COLORS.yellow, '#ffffff'], 1);
    await clock.wait(0.6);
    if (sunk !== null && berth) await this.sink(sunk, berth, good, () => tell('sunk'));
  }

  private async sink(ship: number, berth: Berth, good: boolean, tell: () => void): Promise<void> {
    const { clock, jolt } = this, hidden = !this.ships[ship], one = this.ships[ship] ?? this.launch(ship, berth), cells = cellsOfShip(ship, berth);
    for (const cell of cells) {
      const spot = middle(cell);
      sounds.boom(0.5);
      this.waves.push({ cell, t: 0, force: 0.4 });
      this.scatter(spot, 16, [COLORS.hit, COLORS.yellow, '#ffffff', '#c9d0da'], 0.85);
      this.glow(spot, 40);
      this.star(spot, 1.25);
      jolt.shake(0.2);
      await clock.wait(0.11);
    }
    this.paint(ship, 'sunk');
    tell();
    sounds.sunk(good);
    jolt.shake(0.4);
    this.glow(one.model.position, 70);
    for (const cell of cells) this.scatter(middle(cell), 14, [COLORS.yellow, COLORS.hit, '#ffffff', '#57b0ff'], 1.25);
    if (hidden) await this.rise(ship, one, 1.1);
    else await clock.run(0.9, (k) => { one.model.rotation.x = Math.sin(k * 22) * 0.12 * (1 - k); });
    one.model.rotation.x = 0;
  }

  private ring(spot: Vector3, color: string, size: number, length: number): void {
    const material = new MeshBasicMaterial({ color, transparent: true }), mesh = new Mesh(new TorusGeometry(1, 0.07, 8, 48).rotateX(-Math.PI / 2), material);
    mesh.position.copy(spot).setY(0.35);
    this.briefly(mesh, length, (k) => { const r = 0.3 + size * (1 - (1 - k) ** 3); mesh.scale.set(r, 1 - k * 0.7, r); material.opacity = 1 - k; });
  }
  private star(spot: Vector3, size: number): void {
    for (const [color, part, y] of [['#ff6a1a', 1, 0.6], [COLORS.yellow, 0.74, 0.64], ['#ffffff', 0.42, 0.68]] as const) {
      const mesh = new Mesh(STAR, new MeshBasicMaterial({ color }));
      mesh.position.copy(spot).setY(y);
      this.briefly(mesh, 0.3, (k) => { mesh.scale.setScalar(Math.max(0.01, size * part * (k < 0.35 ? 0.5 + k / 0.7 : 1 - ((k - 0.35) / 0.65) ** 2))); mesh.rotation.y = k * 0.5; });
    }
  }
  /** Something that is there only for `length` seconds. */
  private briefly(mesh: Mesh<any, MeshBasicMaterial>, length: number, draw: (k: number) => void): void {
    this.group.add(mesh);
    this.brief.add(mesh);
    void this.clock.run(length, draw).then(() => { this.group.remove(mesh); this.brief.delete(mesh); mesh.material.dispose(); if (mesh.geometry !== STAR && mesh.geometry !== BEAM) mesh.geometry.dispose(); });
  }
  private scatter(spot: Vector3, count: number, colors: string[], force: number): void {
    for (let i = 0; i < count; i++) this.chips.throw({ ...burst(spot, 0.8 * force, 4.2 * force, 4 * force, 9 * force), life: between(0.9, 1.7), size: between(0.2, 0.44), color: colors[i % colors.length]!, floor: 0.16, spin: between(2, 8) });
  }
  private glow(spot: Vector3, force: number): void {
    this.light.position.copy(spot).setY(1.3);
    void this.clock.run(0.4, (k) => { this.light.intensity = force * (1 - k); });
  }

  // ---- Every frame

  private heightOf(cell: number): number {
    let y = 0;
    for (const wave of this.waves) {
      const d = Math.hypot(columnOf(cell) - columnOf(wave.cell), rowOf(cell) - rowOf(wave.cell)), t = wave.t - d / 15;
      if (t > 0) y += wave.force * Math.exp(-d * 0.25 - t * 5) * Math.sin(t * 15) * (d < 0.5 ? -1 : 1);
    }
    return Math.max(-0.16, y);
  }
  /** Pegs stand higher on a ship. */
  private footOf(cell: number): number {
    const ship = this.ships.find((one, i) => one && !one.held && cellsOfShip(i, one.berth).includes(cell));
    return PEG_Y + (ship ? Math.max(0, ship.model.position.y + 0.3 - PEG_Y) * Math.min(1, ship.up * 2) : 0);
  }

  step(dt: number): void {
    if (!this.busy && !this.clock.busy) return;
    this.stale = false;
    this.waves = this.waves.filter((wave) => (wave.t += dt) < 2);
    const under = new Float32Array(CELLS), matrix = new Matrix4();
    this.ships.forEach((ship, i) => { if (ship && !ship.held) for (const cell of cellsOfShip(i, ship.berth)) under[cell] = LOW * ship.up; });
    for (let cell = 0; cell < CELLS; cell++) {
      const gap = under[cell]! - this.low[cell]!;
      if (Math.abs(gap) > 0.002) { this.low[cell]! += gap * Math.min(1, dt * 18); this.stale = true; } else this.low[cell] = under[cell]!;
      const at = middle(cell, this.heightOf(cell) - this.low[cell]!);
      this.tiles.setMatrixAt(cell, matrix.makeTranslation(at.x, at.y - 0.05, at.z));
      this.holes.setMatrixAt(cell, matrix.makeTranslation(at.x, at.y + 0.106, at.z));
    }
    this.tiles.instanceMatrix.needsUpdate = this.holes.instanceMatrix.needsUpdate = true;
    for (const { mesh, cell, loose } of this.pegs.values()) if (!loose) mesh.position.y = this.footOf(cell) + Math.max(0, this.heightOf(cell)) * 1.5;
    for (const [pieces, over] of [[this.traps, 0], [this.seen, 0.03]] as const) for (const [cell, { model }] of pieces) model.position.y = this.footOf(cell) + over + Math.max(0, this.heightOf(cell));
    this.chips.step(dt);
    this.drops.step(dt);
  }
}

const markOf = (ship: boolean, old: boolean) => `${ship}-${old}`;

/** A way out of `spot`, to any side. */
function burst(spot: Vector3, slow: number, fast: number, low: number, high: number): { at: Vector3; speed: Vector3 } {
  const angle = between(0, Math.PI * 2), out = between(slow, fast);
  return { at: spot.clone().setY(0.35), speed: new Vector3(Math.cos(angle) * out, between(low, high), Math.sin(angle) * out) };
}
