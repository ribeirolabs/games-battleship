// The one canvas behind every screen: the table, both boards, the light and the camera.
import { Color, DirectionalLight, Mesh, MathUtils, PCFShadowMap, PerspectiveCamera, Plane, PlaneGeometry, PMREMGenerator, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SIZE, type Fleet, type GameView, type SeaView } from '@batalha-naval/rules';
import { CARD_SHOWS, DEAL_SHOWS, newShots, type Shot } from '../sea.ts';
import { Board, type Impact, type Jolt } from './board.ts';
import { Clock, smooth } from './clock.ts';
import { Finale } from './finale.ts';
import { COLORS, plastic, SKINS, type Skin } from './models.ts';
import { sounds } from './sounds.ts';

/** home: the other's board as a picture. mine, theirs: that board. On a wide window a battle always shows both. */
export type Look = 'home' | 'mine' | 'theirs';
interface Pose { at: Vector3; to: Vector3; shiftX: number; shiftY: number }
/** What the page covers, px. */
export interface Insets { top: number; right: number; bottom: number; left: number }

/** The pace of a battle, seconds. To find the ships one missed, at the end. To see what a shot did, to find one's way there before the next shot. */
const LAST_LOOK = 1.5, LINGER = 0.9, SETTLE = 0.9;

const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** How much of the home board is turned, and the camera's height angle. */
const HOME_TURN = -0.5, HOME_ANGLE = 0.78, PLAY_ANGLE = 1.1, END_ANGLE = 0.68;

export class Stage {
  private clock = new Clock();
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 1, 2, 120);
  private sun = new DirectionalLight('#fff4e0', 1.75);
  private jolt: Jolt;
  readonly mine: Board;
  readonly theirs: Board;
  private shot: Look = 'home';
  private battle = false;
  /** On a narrow window both boards share one place, and this is the one there. */
  private top: Board;
  private changing = false;
  /** Changes go one after the other. */
  private changes: Promise<void> = Promise.resolve();
  private change = 0;
  private tablePaint = plastic(COLORS.table, 0.8);
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private pose: Pose = { at: new Vector3(0, 20, 20), to: new Vector3(), shiftX: 0, shiftY: 0 };
  private flight = 0;
  private shaking = 0;
  private dirty = true;
  private last = 0;
  /** The animations stand still where they are. */
  paused = false;
  private shown: GameView | null = null;
  /** Away from the boards, which stay as they are. */
  private finale: Finale | null = null;
  private waiting: GameView[] = [];
  private playing = false;
  /** When the camera got to where it is, ms. */
  private arrived = 0;
  private match = 0;
  /** A view is on the table, animations and all. */
  onShown: (view: GameView) => void = () => {};
  /** What the cards did in this view is about to be played. */
  onCards: (view: GameView) => void = () => {};
  /** You get a card, which is about to be shown over everything. */
  onDealt: (view: GameView) => void = () => {};
  /** A shot landed, or its ship went down. `mine`: on your board. */
  onImpact: (what: Impact, shot: Shot, mine: boolean) => void = () => {};
  onFlash: (force: number) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const { scene, sun } = this;
    scene.background = new Color('#1d55b8');
    scene.environmentIntensity = 0.42;
    const reflect = () => {
      const rooms = new PMREMGenerator(this.renderer);
      scene.environment = rooms.fromScene(new RoomEnvironment(), 0.04).texture;
      rooms.dispose();
      this.dirty = true;
    };
    reflect();
    // Phones may take the graphics away from a page in the background.
    canvas.addEventListener('webglcontextrestored', reflect);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 40 });
    Object.assign(sun.shadow, { radius: 4, bias: -0.0006, normalBias: 0.03 });
    const table = new Mesh(new PlaneGeometry(200, 200).rotateX(-Math.PI / 2), this.tablePaint);
    table.position.y = -1.3;
    table.receiveShadow = true;
    this.jolt = {
      shake: (force: number) => { if (!calm.matches) this.shaking = Math.max(this.shaking, force); },
      flash: (force: number) => { if (!calm.matches) this.onFlash(force); },
    };
    this.mine = new Board(this.clock, this.jolt, SKINS.mine, 'SEU MAR');
    this.theirs = this.top = new Board(this.clock, this.jolt, SKINS.mine, null);
    scene.add(sun, sun.target, table, this.mine.group, this.theirs.group);
    addEventListener('resize', () => this.layout(false));
    requestAnimationFrame((now) => { this.last = now; this.frame(now); });
  }

  // ---- What is on the table

  /** The board of the first screen, halfway through a match. */
  showHome(sea: SeaView): void {
    this.forget();
    this.theirs.show(sea);
    this.look('home', false);
  }

  /** Forgets the match, so that the next view is laid out at once. */
  forget(): void {
    this.match++;
    this.shown = null;
    this.waiting = [];
    this.playing = false;
    this.finale?.dispose();
    this.finale = null;
    this.mine.clear();
    this.theirs.clear();
    this.dirty = true;
  }

  /** Plays what changed since the last view, one view after the other. */
  show(view: GameView): void {
    // Coming back from another tab: go straight to how things stand.
    if (this.waiting.length > 1) this.waiting = [];
    this.waiting.push(view);
    if (!this.playing) void this.play();
  }

  private async play(): Promise<void> {
    const { match } = this;
    this.playing = true;
    for (let view: GameView | undefined; (view = this.waiting.shift());) {
      await this.playOne(view, match);
      if (match !== this.match) return;
    }
    this.playing = false;
  }

  private async playOne(view: GameView, match: number): Promise<void> {
    const before = this.shown, { you } = view, other = you === 0 ? 1 : 0, gone = () => match !== this.match;
    if (!before || (before.phase === 'place' && view.phase !== 'place') || before.phase === 'finished') {
      this.mine.show(view.seas[you]);
      this.theirs.show(view.seas[other]);
    } else for (const player of [other, you] as const) {
      const sea = view.seas[player], board = player === you ? this.mine : this.theirs, news = newShots(before.seas[player], sea);
      if (!news.length) continue;
      // After a long silence, only the last one is worth the wait.
      if (news.length > 2) { board.show({ ...sea, fleet: player === you ? sea.fleet : null }); continue; }
      await this.look(player === you ? 'mine' : 'theirs', true);
      await this.clock.wait(Math.max(0.01, SETTLE - (performance.now() - this.arrived) / 1000));
      for (const shot of news) { if (gone()) return; await board.shoot(shot, shot.sunk === null ? null : sea.sunk[shot.sunk]!, player !== you, (what) => gone() || this.onImpact(what, shot, player === you)); }
      if (gone()) return;
    }
    if (before?.phase === 'battle') {
      this.onCards(view);
      const played = view.moves.find((move) => move.type === 'card');
      if (played) {
        const own = played.player === you, { card } = played;
        // To the sea where it happens, while the card is over it: what is hidden or moved is in the player's own.
        const at = (!card || card === 'mirror' || card === 'mines' || card === 'manoeuvre') === own ? 'mine' : 'theirs', board = this[at];
        sounds.play(own);
        this.theirs.aim([]);
        this.mine.aim([]);
        await Promise.all([this.look(at, true), this.clock.wait(own ? CARD_SHOWS.mine : CARD_SHOWS.theirs)]);
        if (gone()) return;
        if (!card) await board.stir();
        else if (card === 'sonar') await board.sweep(own);
        else if (card === 'salvo') await board.load();
        if (gone()) return;
      }
      // First where the shot fell, then what it set off in the other sea.
      for (const player of before.turn?.player === you ? [other, you] as const : [you, other] as const) {
        const sea = view.seas[player], board = player === you ? this.mine : this.theirs;
        if (!board.stirs(sea)) { await board.follow(sea); continue; }
        await this.look(player === you ? 'mine' : 'theirs', true);
        board.aim([]);
        await board.follow(sea);
        if (gone()) return;
      }
    }
    const dealt = before?.phase === 'battle' && view.moves.some((move) => move.type === 'dealt' && move.player === you);
    if (dealt) {
      this.onDealt(view);
      sounds.shuffle();
      await this.clock.wait(DEAL_SHOWS);
      if (gone()) return;
    }
    if (view.phase === 'finished' && before && before.phase !== 'finished') {
      await this.look('theirs', true);
      await this.theirs.reveal(view.seas[other].fleet!);
      if (gone()) return;
      await this.clock.wait(LAST_LOOK);
      if (gone()) return;
    }
    const next = view.turn && (view.turn.player === you ? 'theirs' : 'mine');
    // Nobody can follow a board that leaves as soon as the shot lands.
    // With a card to swap, that comes first.
    if (next && before?.phase === 'battle' && this.shot !== next && !view.cards?.offer) {
      if (!dealt) await this.clock.wait(LINGER);
      if (gone()) return;
      await this.look(next, true);
      if (gone()) return;
    }
    this.shown = view;
    this.onShown(view);
    if (view.phase === 'place') void this.look('mine', false);
    else if (next) void this.look(next, true);
  }

  /** Turns to one of the boards while a card is being placed. */
  peek(look: 'mine' | 'theirs'): void { if (!this.playing) void this.look(look, true); }
  setFleet(fleet: Fleet, held: number | null = null): void { fleet.forEach((berth, ship) => this.mine.move(ship, berth, held === ship)); }

  /** Leaves the boards for the scene that ends the match. `sea`: yours. */
  showEnd(sea: SeaView, won: boolean, landed: () => void): void {
    this.finale?.dispose();
    this.finale = new Finale(this.clock, this.jolt, sea, won, calm.matches);
    this.finale.group.position.x = 200;
    this.scene.add(this.finale.group);
    void this.layout(false);
    void this.finale.play(landed);
  }
  /** Back to the boards, as the match left them. */
  leaveEnd(): void {
    if (!this.finale) return;
    this.finale.dispose();
    this.finale = null;
    void this.layout(false);
  }

  // ---- The camera

  setInsets(insets: Insets): void {
    const same = (Object.keys(insets) as (keyof Insets)[]).every((side) => Math.abs(insets[side] - this.insets[side]) < 1);
    this.insets = insets;
    if (!same) void this.layout(this.flight > 0);
  }

  /** Both boards side by side when there is room for them. */
  private get wide(): boolean { return this.battle && innerWidth > innerHeight * 1.1; }

  private async look(shot: Look, battle: boolean): Promise<void> {
    // Already going there, perhaps: nobody plays on a board with its pieces still under the floor.
    if (this.shot === shot && this.battle === battle) return this.changes;
    const still = this.wide && battle && this.battle, fromHome = this.shot === 'home';
    Object.assign(this, { shot, battle });
    // The board of the first screen is nobody's.
    if (shot === 'home') this.theirs.dress(SKINS.mine, null); else this.theirs.dress(SKINS.night, 'MAR DO RIVAL');
    if (fromHome) this.top = this.facing;
    const moved = this.layout(!still);
    await Promise.all([moved, (this.changes = this.changes.then(() => this.bring()))]);
    this.arrived = performance.now();
  }

  // ---- One place for both boards

  private get facing(): Board { return this.shot === 'mine' ? this.mine : this.theirs; }
  private get apart(): boolean { return this.wide || this.shot === 'home'; }

  private paintTable(from: Skin, to: Skin, k: number): void {
    const color = new Color();
    this.tablePaint.color.set(from.table).lerp(color.set(to.table), k);
    (this.scene.background as Color).set(from.sky).lerp(color.set(to.sky), k);
  }
  /** Each board where it belongs, with nothing halfway. */
  private arrange(): void {
    const { mine, theirs, wide, shot, apart } = this;
    if (this.changing) { this.change++; this.changing = false; mine.rest(); theirs.rest(); }
    if (apart) this.top = this.facing;
    mine.group.position.set(wide ? 11.6 : 0, 0, wide ? 1.1 : 0);
    mine.group.scale.setScalar(wide ? 0.8 : 1);
    theirs.group.rotation.y = shot === 'home' ? HOME_TURN : 0;
    mine.group.visible = wide || (!apart && this.top === mine);
    theirs.group.visible = apart || this.top === theirs;
    const { skin } = apart ? mine : this.top;
    this.paintTable(skin, skin, 1);
    this.dirty = true;
  }
  /** The pieces of one sea go through the floor, and those of the other come out of it. */
  private async bring(): Promise<void> {
    const old = this.top, next = this.facing;
    if (this.apart || old === next) return;
    this.top = next;
    if (calm.matches) return this.arrange();
    const change = ++this.change;
    this.changing = true;
    await old.tuck();
    if (change !== this.change) return;
    old.group.visible = false;
    next.group.visible = true;
    old.rest();
    await next.emerge(old.skin, (k) => { if (change === this.change) this.paintTable(old.skin, next.skin, k); });
    if (change === this.change) this.changing = false;
  }

  private async layout(moves: boolean): Promise<void> {
    const w = innerWidth, h = innerHeight, { camera, mine, theirs, wide, shot, insets } = this;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // A change under way ends by itself, unless there is now room for both.
    if (!this.changing || this.apart) this.arrange();
    mine.group.updateMatrixWorld();
    theirs.group.updateMatrixWorld();
    // The plate with the name sticks out in front.
    const front = shot === 'home' ? 5.75 : 6.35, corners = this.finale ? this.finale.corners : (wide ? [theirs, mine] : [shot === 'mine' ? mine : theirs]).flatMap(({ group }) => [[-6.3, -6.3], [5.75, -6.3], [-6.3, front], [5.75, front]].map(([x, z]) => new Vector3(x, 0, z).applyMatrix4(group.matrixWorld)));
    const from = this.pose, to = this.fit(corners, this.finale ? END_ANGLE : shot === 'home' ? HOME_ANGLE : PLAY_ANGLE, w - insets.left - insets.right, h - insets.top - insets.bottom);
    const flight = ++this.flight;
    this.dirty = true;
    if (!moves || calm.matches) { this.pose = to; return; }
    await this.clock.run(0.55, (k) => {
      if (flight !== this.flight) return;
      this.pose = { at: from.at.clone().lerp(to.at, k), to: from.to.clone().lerp(to.to, k), shiftX: MathUtils.lerp(from.shiftX, to.shiftX, k), shiftY: MathUtils.lerp(from.shiftY, to.shiftY, k) };
    }, smooth);
  }

  /** The closest the camera gets with every corner inside the free part of the window. */
  private fit(corners: Vector3[], angle: number, freeW: number, freeH: number): Pose {
    const { camera, insets } = this, w = innerWidth, h = innerHeight, center = corners.reduce((sum, corner) => sum.add(corner), new Vector3()).divideScalar(corners.length);
    const way = new Vector3(0, Math.sin(angle), Math.cos(angle)), at = new Vector3();
    camera.zoom = 1;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    let left = 0, right = 0, top = 0, bottom = 0;
    for (let away = 12; away < 100; away += 0.25) {
      camera.position.copy(at.copy(center).addScaledVector(way, away));
      camera.lookAt(center);
      camera.updateMatrixWorld();
      const points = corners.map((corner) => corner.clone().project(camera)), xs = points.map((p) => ((p.x + 1) / 2) * w), ys = points.map((p) => ((1 - p.y) / 2) * h);
      [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (right - left <= freeW - 8 && bottom - top <= freeH - 8) break;
    }
    return { at: at.clone(), to: center, shiftX: (left + right) / 2 - (insets.left + freeW / 2), shiftY: (top + bottom) / 2 - (insets.top + freeH / 2) };
  }

  // ---- Touch

  /** The cell of a board under a point of the window. `loose` also takes a point outside it. */
  cellAt(board: Board, x: number, y: number, loose = false): { column: number; row: number } | null {
    if (!this.apart && (this.changing || board !== this.top)) return null;
    const ray = new Raycaster(), hit = new Vector3();
    ray.setFromCamera(new Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), this.camera);
    if (!ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), 0), hit)) return null;
    board.group.worldToLocal(hit);
    const column = Math.floor(hit.x + 5), row = Math.floor(hit.z + 5), inside = (n: number) => n >= 0 && n < SIZE;
    return loose || (inside(column) && inside(row)) ? { column, row } : null;
  }

  // ---- Every frame

  private frame(now: number): void {
    requestAnimationFrame((next) => this.frame(next));
    const dt = this.paused ? 0 : Math.min(0.05, (now - this.last) / 1000), swaying = this.shot === 'home' && !calm.matches;
    this.last = now;
    // Nothing moves for most of a match: then nothing is drawn, and the battery lasts.
    const moving = this.dirty || (!this.paused && (this.clock.busy || this.mine.busy || this.theirs.busy || (this.finale && !calm.matches) || this.shaking > 0.002 || swaying));
    if (!moving) return;
    this.dirty = false;
    const felt = this.clock.step(dt);
    this.mine.step(felt);
    this.theirs.step(felt);
    this.finale?.step(felt);
    this.shaking *= Math.exp(-7 * dt);
    if (swaying) this.theirs.group.rotation.y = HOME_TURN + Math.sin(now / 2600) * 0.1;
    const { camera, pose, sun } = this, t = now / 1000, w = innerWidth, h = innerHeight, force = this.shaking;
    camera.position.copy(pose.at).add(new Vector3(Math.sin(t * 71), Math.sin(t * 57 + 1) * 0.6, Math.sin(t * 83 + 2)).multiplyScalar(force));
    camera.lookAt(pose.to);
    camera.zoom = 1 + force * 0.12;
    camera.setViewOffset(w, h, pose.shiftX, pose.shiftY, w, h);
    sun.target.position.copy(pose.to);
    // Low and from the side, or it would glare on the board of the left.
    sun.position.copy(pose.to).add(new Vector3(-11, 15, -4));
    this.renderer.render(this.scene, camera);
  }
}
