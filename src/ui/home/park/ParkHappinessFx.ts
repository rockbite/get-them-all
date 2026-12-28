import { Container, Point, type Sprite } from 'pixi.js';
import { BigNumber } from '../../../game-data/BigNumber';
import { formatRings } from '../../../game-data/formatAmount';
import { parkAttraction } from '../../../game/park/ParkCatalog';
import type { ParkVisitor } from '../../../game/park/ParkTypes';
import type { GameLabel } from '../../GameLabel';
import { ink, type HudKit } from '../../HudKit';
import type { ParkCamera, ParkScreenPoint } from './ParkCamera';

const floatTime = .72, flightTime = .58, lifetime = floatTime + flightTime;
const sparkleAngles = [-2.6, -.65, 1.45];
const easeOut = (t: number) => 1 - (1 - t) ** 3;
interface RewardPop {
  root: Container; icon: Sprite; amount: GameLabel; sparkles: Sprite[];
  value: BigNumber; age: number; id: number; x: number; y: number; z: number;
  flyX: number; flyY: number; flying: boolean;
}

/** Pooled HUD art follows world origins, then flies to the wallet. It never grants currency. */
export class ParkHappinessFx {
  readonly root = new Container({ label: 'Park Happiness rewards', eventMode: 'none' });
  private readonly pops: RewardPop[];
  private readonly iconScale: number;
  private readonly sparkleScale: number;
  private readonly point: ParkScreenPoint = { x: 0, y: 0 };
  private readonly destination = new Point();
  private readonly global = new Point();
  private target?: Sprite;
  private targetScale = 1;
  private pulse = 0;
  private readonly motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(kit: HudKit, private readonly camera: ParkCamera, private readonly headHeight: number,
    private readonly collected: () => void) {
    this.pops = Array.from({ length: 24 }, () => {
      const root = this.root.addChild(new Container({ visible: false }));
      const sparkles = Array.from({ length: 3 }, () => kit.icon(root, 'offer-sparkle', 0, 0, 10, 0xffc550));
      const icon = kit.icon(root, 'park-happiness', -15, 0, 32, 0xffffff);
      const amount = kit.label(root, '', 7, 0, 19, ink, 'black');
      return { root, icon, amount, sparkles, value: new BigNumber(), age: lifetime, id: 0,
        x: 0, y: 0, z: 0, flyX: 0, flyY: 0, flying: false };
    });
    this.iconScale = this.pops[0].icon.scale.x;
    this.sparkleScale = this.pops[0].sparkles[0].scale.x;
  }

  setTarget(target?: Sprite) {
    if (target === this.target) return;
    if (this.target && !this.target.destroyed) this.target.scale.set(this.targetScale);
    this.target = target; this.targetScale = target?.scale.x ?? 1; this.pulse = 0;
  }

  emit(id: number, visitor: ParkVisitor) {
    if (!this.target || document.hidden) return;
    const y = visitor.y + this.headHeight;
    this.camera.project(visitor.x, y, visitor.z, this.point);
    if (!this.point.visible || this.point.x < 24 || this.point.x > 366) return;
    // A simultaneous group earns one readable total; remote visitors keep their own origin.
    let pop = this.pops.find(p => p.id === id && p.age < .18
      && Math.hypot(p.x - visitor.x, p.z - visitor.z) < 1.6);
    if (!pop) {
      pop = this.pops.find(p => p.age >= lifetime);
      if (!pop) return;
      pop.id = id; pop.age = 0; pop.x = visitor.x; pop.y = y; pop.z = visitor.z;
      pop.flying = false; pop.value.set(BigNumber.ZERO);
    }
    pop.value.add(parkAttraction(id).reward);
    pop.amount.text = '+' + formatRings(pop.value);
    pop.amount.scale.set(Math.min(1, 64 / Math.max(1, pop.amount.width / pop.amount.scale.x)));
  }

  update(dt: number) {
    if (!this.target || this.target.destroyed || document.hidden) { this.clear(); return; }
    this.target.getGlobalPosition(this.global);
    this.root.toLocal(this.global, undefined, this.destination);
    this.pulse = Math.max(0, this.pulse - dt);
    this.target.scale.set(this.targetScale * (1 + .16 * Math.sin(Math.PI * this.pulse / .26)));
    for (const pop of this.pops) {
      if (pop.age >= lifetime) continue;
      pop.age += dt;
      const reduced = this.motion.matches;
      if (pop.age >= (reduced ? .8 : lifetime)) {
        pop.age = lifetime; pop.root.visible = false;
        this.pulse = reduced ? 0 : .26; this.collected(); continue;
      }
      const age = pop.age;
      pop.root.visible = true;
      if (age < floatTime || reduced) {
        this.camera.project(pop.x, pop.y, pop.z, this.point);
        if (!this.point.visible) { pop.age = lifetime; pop.root.visible = false; continue; }
        const t = Math.min(1, age / .24), back = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;
        const rise = reduced ? 0 : 25 * easeOut(Math.min(1, age / floatTime));
        pop.root.position.set(this.point.x, this.point.y - 12 - rise);
        pop.root.scale.set(reduced ? 1 : .4 + .6 * back);
        pop.root.alpha = reduced ? Math.min(1, age / .1, (.8 - age) / .2) : Math.min(1, age / .07);
        pop.icon.position.set(-15, 0);
        pop.icon.scale.set(this.iconScale * (reduced ? 1 : 1 + .1 * Math.sin(t * Math.PI)), this.iconScale);
        pop.icon.rotation = reduced ? 0 : -.14 * Math.sin(t * Math.PI);
        pop.amount.alpha = Math.min(1, age / .12);
        pop.flyX = pop.root.x; pop.flyY = pop.root.y;
      } else {
        pop.flying = true;
        const t = Math.min(1, (age - floatTime) / flightTime), fly = t * t, u = 1 - fly;
        const cx = pop.flyX + (pop.flyX < this.destination.x ? -32 : 32);
        const cy = Math.min(pop.flyY - 55, this.destination.y + 50);
        pop.root.position.set(u * u * pop.flyX + 2 * u * fly * cx + fly * fly * this.destination.x,
          u * u * pop.flyY + 2 * u * fly * cy + fly * fly * this.destination.y);
        pop.root.scale.set(1 - .28 * t);
        pop.root.alpha = Math.min(1, (1 - t) / .12);
        pop.icon.x = -15 * (1 - fly); pop.icon.rotation = .12 * Math.sin(t * Math.PI);
        pop.icon.scale.set(this.iconScale);
        pop.amount.alpha = Math.max(0, 1 - t * 5);
      }
      for (let i = 0; i < pop.sparkles.length; i++) {
        const star = pop.sparkles[i], t = Math.max(0, Math.min(1, (age - i * .04) / .48));
        const angle = sparkleAngles[i], distance = 13 + 22 * easeOut(t);
        star.visible = !reduced && age < .6;
        star.position.set(-15 + Math.cos(angle) * distance, Math.sin(angle) * distance);
        star.scale.set(this.sparkleScale * Math.sin(t * Math.PI));
        star.alpha = (1 - t) * .9; star.rotation = t * .6;
      }
    }
  }

  clear() {
    for (const pop of this.pops) { pop.age = lifetime; pop.root.visible = false; }
    this.pulse = 0;
    if (this.target && !this.target.destroyed) this.target.scale.set(this.targetScale);
  }

  inspect() { return { active: this.pops.filter(p => p.age < lifetime).length,
    flying: this.pops.filter(p => p.age < lifetime && p.flying).length, capacity: this.pops.length }; }

  destroy() { this.clear(); this.root.destroy({ children: true }); }
}
