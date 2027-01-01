import { Color, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';

interface Bit { at: Vector3; speed: Vector3; life: number; size: number; color: string; gravity: number; drag: number; grow: number; spin: number; /** Where it bounces, or null. */ floor: number | null }
const matrix = new Matrix4(), turn = new Quaternion(), euler = new Euler(), scale = new Vector3(), color = new Color();

/** Flying pieces of one shape, drawn in one go. */
export class Bits {
  private mesh: InstancedMesh;
  private all: (Bit & { t: number; angle: Vector3 })[] = [];

  constructor(parent: Object3D, shape: BufferGeometry, material: Material, private max: number) {
    this.mesh = new InstancedMesh(shape, material, max);
    this.mesh.setColorAt(0, color.set('#fff'));
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    parent.add(this.mesh);
  }
  get busy(): boolean { return this.all.length > 0; }

  throw(bit: Pick<Bit, 'at' | 'speed' | 'life' | 'size' | 'color'> & Partial<Bit>): void {
    if (this.all.length === this.max) this.all.shift();
    this.all.push({ gravity: 17, drag: 0, grow: 0, spin: 0, floor: null, ...bit, t: 0, angle: new Vector3(between(0, 6), between(0, 6), between(0, 6)) });
  }
  clear(): void { this.all = []; this.mesh.count = 0; }

  step(dt: number): void {
    if (!this.all.length && !this.mesh.count) return;
    this.all = this.all.filter((bit) => (bit.t += dt) < bit.life);
    this.all.forEach((bit, i) => {
      bit.speed.y -= bit.gravity * dt;
      bit.speed.multiplyScalar(Math.max(0, 1 - bit.drag * dt));
      bit.at.addScaledVector(bit.speed, dt);
      if (bit.floor !== null && bit.at.y < bit.floor && bit.speed.y < 0) {
        bit.at.y = bit.floor;
        bit.speed.set(bit.speed.x * 0.7, bit.speed.y * -0.42, bit.speed.z * 0.7);
        bit.spin *= 0.5;
      }
      const k = bit.t / bit.life, size = bit.size * (1 + bit.grow * k) * Math.min(1, (1 - k) * 4);
      bit.angle.addScalar(bit.spin * dt);
      turn.setFromEuler(euler.set(bit.angle.x, bit.angle.y * 0.7, bit.angle.z * 1.3));
      this.mesh.setMatrixAt(i, matrix.compose(bit.at, turn, scale.setScalar(Math.max(size, 1e-4))));
      this.mesh.setColorAt(i, color.set(bit.color));
    });
    this.mesh.count = this.all.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

export const between = (from: number, to: number) => from + Math.random() * (to - from);
