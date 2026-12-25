import { Container, Graphics, Sprite } from 'pixi.js';
import { MathUtils, Vector2 } from 'three/webgpu';
import type { World } from '../../game/World';
import { rightToLeft } from '../../localization/direction';
import type { HudEffects } from '../../vfx/HudEffects';
import { HudKit, ink } from '../HudKit';
import { HudModal } from '../HudModal';
import { upgradeRowButtonSize } from '../UpgradeRow';
import type { CardBonusLine } from './cardBonusLine';
import type { UpgradeShot } from './cardUpgradeResult';

// Figma's station bonus bubble (Renovation section, file Fm6gdzTyeQmDQ9BZUJzUQ4) matches the Transit Chief callout:
// a #fdf3e8 body with a 12-unit radius and the Panel/Card shadow, and the shared cream pointer under its middle.
// Rows of a 20-unit icon, an ExtraBold 15 name and a Black 18 value are 21 tall and 4 apart, padded 8 × 10–12.
// Names share one width so the values line up.
const rowHeight = 21, rowGap = 4, padY = 8, padStart = 10, padEnd = 12, iconSize = 20, gap = 6;
const maxContent = 198, bodyRadius = 12, bodyColor = 0xfdf3e8;
/** Room the shadow images leave for their blur, as `pad` in tools/bake-card-shadow.mjs. */
const shadowPad = 8;
/** The pointer is 16 × 9 under the body and its cream starts one unit inside it, as baked by tools/bake-card-shadow.mjs. */
const pointerWidth = 16, pointerHeight = 9, pointerOverlap = 1;
const zoomInSeconds = .55;
const currentHoldSeconds = .9;
const anticipationSeconds = .16;
const settleSeconds = .34;
const nextHoldSeconds = 1;
const zoomOutSeconds = .65;
const impact = zoomInSeconds + currentHoldSeconds + anticipationSeconds;
const exitStart = impact + settleSeconds + nextHoldSeconds;
const shotDuration = exitStart + zoomOutSeconds;
const earnedGreen = 0x228044;
const stationViewWidth = 6;
const screenCenter = new Vector2();

function upgradeValueRow(kit: HudKit, card: Container, stat: CardBonusLine, y: number) {
  const row = card.addChild(new Container());
  row.y = y;
  const icon = kit.icon(row, stat.icon, 0, 0, iconSize, 0xffffff);
  const label = stat.label ? kit.label(row, stat.label, 0, 0, 15, ink, true, 0) : undefined;
  const value = kit.label(row, stat.current, 0, 0, 18, ink, 'black', .5);
  // Reserve the wider value so the icon and label stay still when the number changes.
  const valueWidth = Math.max(value.measureWidth(stat.current), stat.next ? value.measureWidth(stat.next) : 0);
  const pop = Math.min(.24, 12 / valueWidth);
  return { row, icon, label, value, stat, valueWidth, pop };
}

/**
 * Places each row from the bubble's start edge: icon, the shared name column, then the value centred in its
 * reserved room. Returns the widest row.
 */
function placeRows(rows: readonly ReturnType<typeof upgradeValueRow>[]) {
  const rtl = rightToLeft();
  const labelWidth = Math.max(0, ...rows.map(r => r.label?.width ?? 0));
  const valueStart = (row: typeof rows[number]) => iconSize + gap + (row.label ? labelWidth + gap : 0);
  const widest = Math.max(...rows.map(row => valueStart(row) + row.valueWidth));
  // Right-to-left rows mirror within the widest row, so they share the bubble's start edge.
  const at = (offset: number, extent: number) => rtl ? widest - offset - extent : offset;
  for (const row of rows) {
    const { icon, label, value, valueWidth } = row;
    icon.position.set(at(0, iconSize) + iconSize / 2, 0);
    if (label) {
      label.anchor.x = rtl ? 1 : 0;
      label.position.set(rtl ? widest - iconSize - gap : iconSize + gap, 0);
    }
    value.position.set(at(valueStart(row), valueWidth) + valueWidth / 2, 0);
  }
  return widest;
}

/** Briefly follow each affected station with its earned card bonus above the vehicle. */
export class EventCardUpgradeReveal {
  readonly root = new Container({ visible: false });
  private readonly scene = new Container({ visible: false, eventMode: 'none' });
  private readonly dim;
  private readonly card = new Container({ eventMode: 'none' });
  private readonly burst;
  private readonly bodyShadow;
  private readonly pointerShadow;
  private readonly body = new Graphics();
  private readonly pointer;
  private readonly modal = new HudModal(this.root, () => {});
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private shots: UpgradeShot[] = [];
  private index = 0;
  private elapsed = 0;
  private startingZoom?: number;
  private cardHeight = 0;
  private cardWidth = 0;
  private values: ReturnType<typeof upgradeValueRow>[] = [];

  constructor(private kit: HudKit, private world: Pick<World, 'focusStation' | 'stationScreenBounds' | 'camera' | 'zoomCamera'>,
    fx?: HudEffects) {
    this.root.addChild(this.scene);
    this.dim = kit.rule(this.scene, 0, 0, 390, 1, 0x322a23);
    this.scene.addChild(this.card);
    // Keep the stars and rays behind the bubble so they never cross the digits.
    this.burst = fx?.createLocalUpgrade('max-upgrade');
    if (this.burst) this.card.addChild(this.burst.root);
    // Both shadows lie under the body, and the pointer's cream over it, so bubble and pointer read as one shape.
    this.bodyShadow = kit.panel(this.card, 'card-shadow-r12', 0, 0, 2 * shadowPad + 2 * bodyRadius, 2 * shadowPad + 2 * bodyRadius);
    this.pointerShadow = this.card.addChild(new Sprite(kit.texture('callout-pointer-shadow')));
    this.pointerShadow.anchor.set(.5, 0);
    this.pointerShadow.width = pointerWidth + 2 * shadowPad;
    this.pointerShadow.height = pointerHeight + 2 * shadowPad;
    this.card.addChild(this.body);
    this.pointer = this.card.addChild(new Sprite(kit.texture('callout-pointer')));
    this.pointer.anchor.set(.5, 0);
    this.pointer.width = pointerWidth;
    this.pointer.height = pointerHeight + pointerOverlap;
    this.pointer.y = -pointerOverlap;
    this.pointerShadow.y = 2 - shadowPad;
  }

  get active() { return this.modal.open; }

  play(shots: UpgradeShot[]) {
    this.shots = shots;
    this.root.visible = true;
    this.modal.showModal(false);
  }

  get waitingForStation() { return this.active && !this.scene.visible; }

  showStation() {
    this.startingZoom = !this.reduced.matches && this.shots.some(shot => shot.slot !== undefined)
      ? this.world.camera.zoom : undefined;
    this.index = 0;
    this.scene.visible = true;
    this.startShot();
  }

  private startShot() {
    const shot = this.shots[this.index];
    this.elapsed = 0;
    this.world.focusStation(this.reduced.matches ? undefined : shot.slot);
    for (const { row } of this.values) row.destroy({ children: true });
    const count = shot.stats.length;
    const h = this.cardHeight = 2 * padY + count * rowHeight + (count - 1) * rowGap;
    this.values = shot.stats.map((stat, i) =>
      upgradeValueRow(this.kit, this.card, stat, -h + padY + (rowHeight + rowGap) * i + rowHeight / 2));
    const content = placeRows(this.values);
    // Very long copy shrinks to the widest bubble the station view allows.
    const scale = Math.min(1, maxContent / content);
    const width = this.cardWidth = content * scale + padStart + padEnd;
    const rtl = rightToLeft();
    for (const { row } of this.values) {
      row.scale.set(scale);
      row.x = rtl ? -width / 2 + padEnd : -width / 2 + padStart;
    }
    this.body.clear().roundRect(-width / 2, -h, width, h, bodyRadius).fill(bodyColor);
    this.bodyShadow.position.set(-width / 2 - shadowPad, -h + 2 - shadowPad);
    this.bodyShadow.width = width + 2 * shadowPad;
    this.bodyShadow.height = h + 2 * shadowPad;
    if (this.burst) this.burst.root.y = -h / 2;
    this.card.accessibleTitle = [shot.title, shot.caption, ...shot.stats.map(stat =>
      stat.label + ' ' + (stat.next ? stat.current + ' → ' + stat.next : stat.current))].join(' · ');
  }

  private setZoom(zoom: number) {
    const current = this.world.camera.zoom;
    if (Math.abs(zoom - current) > 1e-6) this.world.zoomCamera(screenCenter, screenCenter, zoom / current);
  }

  private updateZoom() {
    const start = this.startingZoom;
    if (start === undefined) return;
    const camera = this.world.camera;
    const close = Math.max(start, Math.min(5, (camera.right - camera.left) / stationViewWidth));
    const enter = this.index === 0 ? MathUtils.smootherstep(this.elapsed, 0, zoomInSeconds) : 1;
    const leave = this.index === this.shots.length - 1
      ? MathUtils.smootherstep(this.elapsed, exitStart, shotDuration) : 0;
    this.setZoom(MathUtils.lerp(start, close, enter * (1 - leave)));
  }

  private placeValues(step: number) {
    const t = this.elapsed - impact;
    const still = this.reduced.matches;
    // Compress the old number, then let the earned value spring up and settle.
    const rise = MathUtils.smoothstep(t, 0, .12);
    const press = still ? 0 : MathUtils.smoothstep(t, -anticipationSeconds, 0) - rise;
    const lift = still ? 0 : rise - MathUtils.smoothstep(t, .12, settleSeconds);
    let changed = false;
    for (const { value, stat, pop } of this.values) {
      if (!stat.next) continue;
      if (t >= 0 && value.text !== stat.next) {
        value.text = stat.next;
        value.tint = earnedGreen;
        changed = true;
      }
      value.scale.set(1 - .1 * press + pop * lift, 1 - .24 * press + .24 * lift);
      value.y = 3 * press - 3 * lift;
    }
    if (changed && !still) {
      this.burst?.play(this.cardWidth / upgradeRowButtonSize.width, this.cardHeight / upgradeRowButtonSize.height);
    }
    if (still && this.burst?.root.visible) this.burst.stop();
    this.burst?.update(step);
  }

  update(dt: number, height: number, top: number, bottom: number) {
    if (!this.scene.visible) return;
    const step = Math.min(dt, .05);
    this.elapsed += step;
    this.updateZoom();
    const { slot } = this.shots[this.index];
    const bounds = slot === undefined || this.reduced.matches ? undefined : this.world.stationScreenBounds(slot);
    const x = bounds ? (1 + (bounds.min.x + bounds.max.x) * .5) * 195 : 195;
    const y = bounds ? (1 - bounds.max.y) * height / 2 - 28 : (top + height - bottom + this.cardHeight) / 2;
    const width = this.cardWidth;
    this.card.position.set(Math.min(390 - width / 2 - 6, Math.max(width / 2 + 6, x)),
      Math.max(top + 58 + this.cardHeight, Math.min(height - bottom - 12, y)));
    this.dim.height = height;
    const appear = this.reduced.matches ? 1 : MathUtils.smoothstep(this.elapsed, 0, .4);
    const enter = this.reduced.matches ? 1 : MathUtils.smoothstep(this.elapsed, .33, zoomInSeconds);
    const fade = this.reduced.matches ? 1 : MathUtils.smoothstep(shotDuration - this.elapsed, 0, zoomOutSeconds);
    const exit = this.reduced.matches ? 0 : MathUtils.smoothstep(this.elapsed, exitStart, exitStart + .33);
    this.card.alpha = enter * (1 - exit);
    this.card.scale.set(.84 + .16 * enter - .08 * exit);
    this.card.y += 10 * (1 - enter) - 8 * exit;
    // The pointer slides along the body's straight bottom edge to stay under the station, clear of the corners.
    this.pointer.visible = this.pointerShadow.visible = !!bounds && Math.abs(x - this.card.x) <= width / 2 - bodyRadius - pointerWidth / 2;
    this.pointer.x = this.pointerShadow.x = (x - this.card.x) / this.card.scale.x;
    this.dim.alpha = .24 * (this.index === 0 ? appear : 1) * (this.index === this.shots.length - 1 ? fade : 1);
    this.placeValues(step);
    if (this.elapsed < shotDuration) return;
    if (++this.index < this.shots.length) this.startShot();
    else this.close();
  }

  close() {
    if (!this.active) return;
    if (this.startingZoom !== undefined) this.setZoom(this.startingZoom);
    this.startingZoom = undefined;
    this.burst?.stop();
    this.modal.close(false);
    this.scene.visible = this.root.visible = false;
    this.world.focusStation();
    this.shots = [];
  }

  destroy() { this.close(); this.burst?.destroy(); this.modal.destroy(); }
}
