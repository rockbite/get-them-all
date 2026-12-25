import { Container, Graphics, type Sprite } from 'pixi.js';

type Ease = 'smooth' | 'in' | 'out';
// Scale vertically about the contact point. Reciprocal horizontal scale keeps the swirl's volume.
const pose = (
  at: number,
  x = 0,
  y = 0,
  stretch = 1,
  tilt = 0,
  size = 1,
  alpha = 1,
  ease: Ease = 'smooth'
) => ({ at, x, y, stretch, tilt, size, alpha, ease });
const arrival = [
  pose(0, -13, -51, 0.93, -13, 0.82, 0),
  pose(0.11, -8, -56, 0.99, -8, 1, 1, 'out'),
  pose(0.37, 0, 0, 1.12, 3, 1, 1, 'in'),
  pose(0.425, 1, 0, 0.74, 5),
  pose(0.49, 1, -1, 1.08, -3),
  pose(0.6, 0, -6, 1, -4, 1, 1, 'out'),
  pose(0.71, 0, 0, 1.02, 1, 1, 1, 'in'),
  pose(0.76, 0, 0, 0.94, 2),
  pose(0.91),
];
const hop = [
  pose(0),
  pose(0.14, -0.5, 0, 0.84, -5),
  pose(0.22, 1, -2, 1.11, 3),
  pose(0.37, 2, -6, 1, 5, 1, 1, 'out'),
  pose(0.52, 1, 0, 1.02, -2, 1, 1, 'in'),
  pose(0.58, 0, 0, 0.9, -3),
  pose(0.76),
];
const look = [
  pose(0),
  pose(0.22, -1, 0, 0.98, -7),
  pose(0.5, -1, 0, 1.025, -8),
  pose(0.69, 0, 0, 0.96, 3),
  pose(0.88),
];
const cleanup = [
  pose(0),
  pose(0.12, -1, 0, 0.77, -8),
  pose(0.21, 1, -3, 1.15, 1),
  pose(0.38, 8, -18, 1.03, 15, 0.73, 1, 'out'),
  pose(0.54, 13, -24, 0.92, 22, 0.15, 0),
];
export const cleanDuration = 0.65;

export class PoopMotion {
  private readonly scale: number;
  private readonly glints = new Container();
  private idleTime: number;
  private turn: number;
  private readonly idleTempo: number;
  private readonly pause: number;
  private readonly direction: number;
  private readonly from = pose(0);
  private readonly current = pose(0);

  constructor(private art: Sprite, private shadow: Graphics, seed: number) {
    this.scale = art.scale.x;
    this.turn = (seed >>> 8) % 2;
    this.idleTempo = 0.93 + ((seed >>> 12) % 181) / 1000;
    this.direction = seed % 2 ? 1 : -1;
    this.pause = 4.5 + (seed % 2701) / 1000;
    this.idleTime = 2.4 + (seed % 3503) / 1000;
    this.glints.visible = false;
    art.parent!.addChild(this.glints);
    for (let i = 0; i < 3; i++) {
      this.glints.addChild(
        new Graphics().star(0, 0, 4, 4.4 - i * 0.65, 1.2).fill(i === 1 ? 0xffdb91 : 0xfff7df)
      );
    }
  }
  startClean() {
    Object.assign(this.from, this.current);
  }

  update(age: number, clean: number, reduced: boolean) {
    if (reduced) {
      this.art.position.set(0, 0);
      this.art.rotation = 0;
      this.art.scale.set(this.scale);
      this.art.alpha = clean < 0 ? 1 : Math.max(0, 1 - clean / 0.2);
      this.glints.visible = false;
      this.shadow.scale.set(1);
      this.shadow.alpha = this.art.alpha;
      return;
    }
    let frames = arrival,
      time = age;
    if (clean >= 0) {
      frames = cleanup;
      time = clean;
    } else if (age >= arrival[arrival.length - 1].at) {
      if (age >= this.idleTime + 1) {
        this.turn++;
        this.idleTime = age + this.pause + (this.turn % 3) * 0.79;
      }
      frames = this.turn % 2 ? look : hop;
      time = Math.max(0, age - this.idleTime) * this.idleTempo;
    }
    let i = 0;
    while (i < frames.length - 2 && time > frames[i + 1].at) i++;
    const a = clean >= 0 && i === 0 ? this.from : frames[i],
      b = frames[i + 1];
    const u = Math.min(1, Math.max(0, (time - frames[i].at) / (b.at - frames[i].at)));
    const k = b.ease === 'in' ? u * u : b.ease === 'out' ? 1 - (1 - u) ** 2 : u * u * (3 - 2 * u);
    const v = this.current;
    for (const key of ['x', 'y', 'stretch', 'tilt', 'size', 'alpha'] as const)
      v[key] = a[key] + (b[key] - a[key]) * k;
    this.art.position.set(v.x * this.direction, v.y);
    this.art.rotation = (v.tilt * this.direction * Math.PI) / 180;
    this.art.scale.set((this.scale * v.size) / v.stretch, this.scale * v.size * v.stretch);
    this.art.alpha = v.alpha;
    const footprint = Math.max(0.25, 1 + v.y / 80);
    this.shadow.scale.set(footprint / v.stretch, footprint);
    this.shadow.alpha = footprint * v.alpha;
    this.glints.visible = clean >= 0.22 && clean < cleanDuration;
    if (this.glints.visible) {
      const t = (clean - 0.22) / (cleanDuration - 0.22);
      for (let n = 0; n < 3; n++) {
        const star = this.glints.children[n],
          angle = ((-150 + n * 61) * Math.PI) / 180;
        star.position.set(
          this.direction * (4 + Math.cos(angle) * (7 + 16 * t)),
          -12 + Math.sin(angle) * (8 + 17 * t)
        );
        star.scale.set(Math.sin(Math.PI * t) * (1 - t * 0.4));
        star.rotation = t * 0.48;
      }
    }
  }
}
