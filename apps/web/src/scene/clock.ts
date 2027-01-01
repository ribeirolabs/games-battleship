/** Runs the animations. Its time can slow down or stand still, which is what gives an impact its weight. */
export class Clock {
  now = 0;
  private held = 0;
  private running = new Set<{ t: number; length: number; draw(k: number): void; ease(k: number): number; done(): void }>();

  get busy(): boolean { return this.running.size > 0 || this.held > 0; }

  run(length: number, draw: (k: number) => void, ease: (k: number) => number = (k) => k): Promise<void> {
    return new Promise((done) => this.running.add({ t: 0, length, draw, ease, done }));
  }
  wait(length: number): Promise<void> { return this.run(length, () => {}); }
  hold(length: number): void { this.held = Math.max(this.held, length); }

  /** Goes on by `dt` seconds and gives how much of it the animations felt. */
  step(dt: number): number {
    if (this.held > 0) { this.held = Math.max(0, this.held - dt); return 0; }
    this.now += dt;
    for (const one of [...this.running]) {
      one.t += dt;
      const k = Math.min(1, one.t / one.length);
      one.draw(one.ease(k));
      if (k === 1) { this.running.delete(one); one.done(); }
    }
    return dt;
  }
}

export const smooth = (k: number) => k * k * (3 - 2 * k);
export const fall = (k: number) => k * k * k;
export const spring = (k: number) => (k >= 1 ? 1 : 1 - Math.exp(-6 * k) * Math.cos(k * 13));
