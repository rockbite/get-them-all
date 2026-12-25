import { Container, type Sprite } from 'pixi.js';
import type { HudKit } from '../../HudKit';
import type { ParkCamera } from './ParkCamera';

/** Fixed atlas-sprite pool: one bounded construction burst, no extra render target. */
export class ParkConstructionFx {
  readonly root = new Container({ eventMode: 'none' });
  private readonly particles: { sprite: Sprite; life: number; x: number; z: number; y: number; vx: number; vz: number; vy: number }[] = [];
  private readonly point = { x: 0, y: 0, visible: false };
  constructor(kit: HudKit, private readonly camera: ParkCamera) {
    for (let i = 0; i < 32; i++) {
      const sprite = kit.icon(this.root, i % 3 ? 'star-orange' : 'star', 0, 0, 12, 0xffffff);
      sprite.visible = false;
      this.particles.push({ sprite, life: 0, x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0 });
    }
  }
  emit(x: number, z: number, complete: boolean) {
    const count = complete ? 32 : 16;
    for (let i = 0; i < count; i++) {
      const p = this.particles[i], angle = i * 2.39996, speed = complete ? 2 : 1.1;
      p.life = 1.2; p.x = x; p.z = z; p.y = .6;
      p.vx = Math.cos(angle) * speed; p.vz = Math.sin(angle) * speed; p.vy = 2.7 + i % 4 * .4;
      p.sprite.alpha = 1; p.sprite.visible = true;
    }
  }
  update(dt: number) {
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life = Math.max(0, p.life - dt); p.x += p.vx * dt; p.z += p.vz * dt;
      p.vy -= dt * 6; p.y += p.vy * dt;
      this.camera.project(p.x, Math.max(.1, p.y), p.z, this.point);
      p.sprite.visible = p.life > 0 && this.point.visible;
      p.sprite.position.set(this.point.x, this.point.y); p.sprite.rotation += dt * 2;
      p.sprite.alpha = Math.min(1, p.life * 2);
    }
  }
  clear() { for (const p of this.particles) { p.life = 0; p.sprite.visible = false; } }
  destroy() { this.root.destroy({ children: true }); }
}
