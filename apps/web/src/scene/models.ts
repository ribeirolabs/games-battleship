// The plastic pieces. Every shape and material is made once and shared by both boards.
import { CircleGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, Path, Shape, ShapeGeometry, SphereGeometry, SplineCurve, Vector2 } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { FLEET } from '@batalha-naval/rules';

export const plastic = (color: string, roughness = 0.28) => new MeshStandardMaterial({ color, roughness });
const flat = (geometry: CircleGeometry | ShapeGeometry | ExtrudeGeometry) => geometry.rotateX(-Math.PI / 2);

export const COLORS = { table: '#2361c9', box: '#1547a6', well: '#0a2a6b', hole: '#071d52', hit: '#ee2218', miss: '#dde3ec', yellow: '#ffcb1f', orange: '#ff8a1f' };
export const TILE = new RoundedBoxGeometry(0.95, 0.3, 0.95, 3, 0.09);
export const HOLE = flat(new CircleGeometry(0.155, 20));
export const CHIP = new RoundedBoxGeometry(1, 0.55, 0.7, 2, 0.12);
export const DROP = new SphereGeometry(0.5, 12, 9);

const PROFILE = [[0, -0.3], [0.1, -0.3], [0.13, 0.02], [0.15, 0.06], [0.27, 0.1], [0.335, 0.22], [0.335, 0.3], [0.27, 0.43], [0.13, 0.49], [0, 0.5]] as const;
const PEG = new LatheGeometry(new SplineCurve(PROFILE.map(([x, y]) => new Vector2(x, y))).getPoints(32), 24);
const PEGS = { hit: plastic(COLORS.hit, 0.18), miss: plastic(COLORS.miss, 0.2) };
export function peg(hit: boolean): Mesh {
  const mesh = new Mesh(PEG, hit ? PEGS.hit : PEGS.miss);
  mesh.castShadow = true;
  return mesh;
}

function rounded<T extends Path>(path: T, half: number, r: number): T {
  path.moveTo(-half + r, -half).lineTo(half - r, -half).quadraticCurveTo(half, -half, half, -half + r).lineTo(half, half - r).quadraticCurveTo(half, half, half - r, half)
    .lineTo(-half + r, half).quadraticCurveTo(-half, half, -half, half - r).lineTo(-half, -half + r).quadraticCurveTo(-half, -half, -half + r, -half);
  return path;
}
/** The yellow frame around the chosen cell. */
export function aimFrame(): Mesh {
  const shape = rounded(new Shape(), 0.53, 0.14);
  shape.holes.push(rounded(new Path(), 0.41, 0.08));
  const mesh = new Mesh(flat(new ExtrudeGeometry(shape, { depth: 0.06, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 2 })), new MeshStandardMaterial({ color: COLORS.yellow, emissive: '#ffb400', emissiveIntensity: 0.5, roughness: 0.3 }));
  mesh.castShadow = true;
  return mesh;
}

/** The flat star of a comic book's bang. */
export const STAR = (() => {
  const shape = new Shape(), points = 22;
  for (let i = 0; i < points; i++) {
    const angle = (i / points) * Math.PI * 2, r = (i % 2 ? 0.58 : 1) * (i % 4 ? 1 : 1.18);
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * r, Math.sin(angle) * r);
  }
  return flat(new ShapeGeometry(shape));
})();

/** How a ship looks: as new, while it is being moved, where it can't stay, or sunk. */
export type Paint = 'plain' | 'held' | 'bad' | 'sunk';
const PAINTS: Record<Paint, { hull: MeshStandardMaterial; top: MeshStandardMaterial }> = {
  plain: { hull: plastic('#8b95a5', 0.3), top: plastic('#a9b2bf', 0.3) },
  held: { hull: plastic('#e0ab1c', 0.3), top: plastic('#ffd757', 0.3) },
  bad: { hull: plastic('#b5261d', 0.3), top: plastic('#e2564b', 0.3) },
  sunk: { hull: plastic('#4b4f5c', 0.55), top: plastic('#5f6472', 0.55) },
};
const DARK = new MeshBasicMaterial({ color: '#222a38' });
const PIT = flat(new CircleGeometry(0.15, 16)), BARREL = new CylinderGeometry(0.04, 0.04, 0.34, 8).rotateZ(Math.PI / 2);

/** Lies along x, with its middle at the origin. */
export function shipModel(ship: number): Group {
  const { length, name } = FLEET[ship]!, group = new Group(), half = length / 2 - 0.1, side = 0.33, shape = new Shape();
  if (name === 'carrier') shape.moveTo(-half, -side).lineTo(half - 0.5, -side - 0.03).lineTo(half, -0.16).lineTo(half, 0.2).lineTo(half - 0.6, side + 0.03).lineTo(-half, side);
  else if (name === 'submarine') shape.moveTo(-half + 0.3, -0.27).lineTo(half - 0.4, -0.27).quadraticCurveTo(half, -0.24, half, 0).quadraticCurveTo(half, 0.24, half - 0.4, 0.27).lineTo(-half + 0.3, 0.27).quadraticCurveTo(-half, 0.14, -half, 0).quadraticCurveTo(-half, -0.14, -half + 0.3, -0.27);
  else shape.moveTo(-half, -side + 0.1).quadraticCurveTo(-half, -side, -half + 0.14, -side).lineTo(half - 0.75, -side).quadraticCurveTo(half - 0.2, -side + 0.04, half, 0).quadraticCurveTo(half - 0.2, side - 0.04, half - 0.75, side).lineTo(-half + 0.14, side).quadraticCurveTo(-half, side, -half, side - 0.1);
  shape.closePath();
  const add = (mesh: Mesh, x: number, y: number, z: number) => { mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh); };
  const block = (x: number, z: number, w: number, h: number, d: number) => add(new Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.05), PAINTS.plain.top), x, 0.3 + h / 2, z);
  add(new Mesh(flat(new ExtrudeGeometry(shape, { depth: 0.26, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 4, curveSegments: 10 })), PAINTS.plain.hull), 0, 0, 0);
  // What stands on deck goes between the holes, where no peg will be.
  for (let i = 1; i < length; i++) {
    const x = i - length / 2;
    if (name === 'carrier') { if (i === 3) block(x, -0.24, 0.5, 0.42, 0.2); }
    else if (name === 'submarine') { if (i === 1) { block(x, 0, 0.42, 0.34, 0.24); block(x, 0, 0.08, 0.62, 0.08); } }
    else if (i === Math.ceil((length - 1) / 2)) { block(x, 0, 0.44, 0.34, 0.42); block(x - 0.04, 0, 0.22, 0.58, 0.22); }
    else { block(x, 0, 0.3, 0.2, 0.34); add(new Mesh(BARREL, PAINTS.plain.top), x + (x > 0 ? 0.25 : -0.25), 0.43, 0); }
  }
  for (let i = 0; i < length; i++) add(new Mesh(PIT, DARK), i - length / 2 + 0.5, 0.325, 0);
  return group;
}
export function paintShip(model: Group, paint: Paint): void {
  for (const mesh of model.children as Mesh[]) {
    if (mesh.material === DARK) continue;
    const part = Object.values(PAINTS).some(({ hull }) => hull === mesh.material) ? 'hull' : 'top';
    mesh.material = PAINTS[paint][part];
  }
}
