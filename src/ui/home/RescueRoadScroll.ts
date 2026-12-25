import { Container, Rectangle, type EventBoundary, type FederatedPointerEvent, type FederatedWheelEvent } from 'pixi.js';
import { onInputInterrupted } from '../../game/GameActivity';
import { HudModal, hudNavigation } from '../HudModal';
import { rescueRoadWidth } from './RescueRoadLayout';

/** Gesture/offset owner only. The map clips its cached texture and hit areas without a mask. */
export class RescueRoadScroll {
  readonly root = new Container({ label: 'Rescue road viewport', eventMode: 'static' });
  private readonly bounds = new Rectangle(0, 0, rescueRoadWidth, 1);
  private readonly events = new AbortController();
  private drag?: { id: number; startY: number; origin: number; lastTime: number; moved: boolean; boundary: EventBoundary };
  private velocity = 0;
  private scale = 1;
  private y = 0;

  constructor(readonly contentHeight: number, private readonly changed: () => void) {
    this.root.hitArea = this.bounds;
    this.root.on('wheel', this.wheel);
    this.root.on('pointerdowncapture', this.start);
    this.root.on('pointerup', this.release).on('pointerupoutside', this.release);
    this.root.on('pointercancel', () => this.stop());
    const { signal } = this.events;
    window.addEventListener('pointercancel', this.interrupt, { signal });
    window.addEventListener('lostpointercapture', this.interrupt, { signal });
    window.addEventListener('keydown', this.key, { signal });
    onInputInterrupted(() => this.stop(), signal);
  }

  get offset() { return this.y; }
  get height() { return this.bounds.height; }
  get max() { return Math.max(0, this.contentHeight - this.height); }
  private get active() {
    if (HudModal.active) return false;
    for (let p: Container | null = this.root; p; p = p.parent) if (!p.visible || !p.renderable) return false;
    return !!this.root.parent;
  }

  layout(y: number, height: number, scale: number) {
    this.root.y = y;
    this.bounds.height = Math.max(1, Math.min(this.contentHeight, height));
    this.scale = scale;
    this.stop(); this.changed();
  }

  scrollTo(offset: number) { this.endDrag(); this.velocity = 0; this.place(offset); }
  reveal(top: number, height: number) {
    if (top < this.offset) this.scrollTo(top);
    else if (top + height > this.offset + this.height) this.scrollTo(top + height - this.height);
  }
  private place(offset: number) {
    const next = Math.max(0, Math.min(this.max, offset));
    if (next === this.y) return;
    this.y = next; this.changed();
  }
  private readonly wheel = (e: FederatedWheelEvent) => {
    if (!this.active) return;
    e.preventDefault(); hudNavigation.cancel();
    const unit = e.deltaMode === 2 ? this.height : e.deltaMode === 1 ? 16 : 1 / this.scale;
    this.scrollTo(this.offset + e.deltaY * unit);
  };
  private readonly start = (e: FederatedPointerEvent) => {
    if (!this.active || !e.isPrimary || e.button !== 0 || !this.max) return;
    if (this.velocity) { e.stopPropagation(); hudNavigation.cancel(); }
    this.stop();
    this.drag = { id: e.pointerId, startY: e.global.y, origin: this.offset, lastTime: e.timeStamp,
      moved: false, boundary: e.manager };
    e.manager.dispatch.on('pointermove', this.move);
  };
  private readonly move = (e: FederatedPointerEvent) => {
    const drag = this.drag;
    if (!drag || e.pointerId !== drag.id) return;
    if (!this.active) { this.stop(); return; }
    const dy = e.global.y - drag.startY;
    if (!drag.moved && Math.abs(dy) <= 8) return;
    hudNavigation.cancel();
    const previous = this.offset;
    this.place(drag.origin - dy / this.scale);
    const dt = Math.max(.004, (e.timeStamp - drag.lastTime) / 1000);
    const speed = Math.max(-2200, Math.min(2200, (this.offset - previous) / dt));
    this.velocity = drag.moved ? this.velocity + (speed - this.velocity) * -Math.expm1(-dt / .045) : speed;
    drag.lastTime = e.timeStamp; drag.moved = true;
  };
  private readonly release = (e: FederatedPointerEvent) => {
    if (e.pointerId !== this.drag?.id) return;
    this.velocity *= Math.max(0, 1 - Math.max(0, e.timeStamp - this.drag.lastTime) / 90);
    this.endDrag();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.velocity = 0;
  };
  private readonly interrupt = (e: PointerEvent) => { if (e.pointerId === this.drag?.id) this.stop(); };
  private endDrag() { this.drag?.boundary.dispatch.off('pointermove', this.move); this.drag = undefined; }
  stop() { this.endDrag(); this.velocity = 0; this.place(this.offset); }
  private readonly key = (e: KeyboardEvent) => {
    if (!this.active || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest('input,textarea,[contenteditable="true"]')) return;
    let offset = this.offset;
    switch (e.key) {
      case 'ArrowUp': offset -= 60; break;
      case 'ArrowDown': offset += 60; break;
      case 'PageUp': offset -= this.height * .8; break;
      case 'PageDown': offset += this.height * .8; break;
      case 'Home': offset = 0; break;
      case 'End': offset = this.max; break;
      default: return;
    }
    e.preventDefault(); hudNavigation.cancel(); this.scrollTo(offset);
  };
  update(dt: number) {
    if (!this.active) { this.stop(); return; }
    if (this.drag || !this.velocity || dt <= 0) return;
    this.place(this.offset + this.velocity * -Math.expm1(-5.5 * dt) / 5.5);
    this.velocity *= Math.exp(-5.5 * dt);
    if (Math.abs(this.velocity) < 5 || this.offset === 0 || this.offset === this.max) this.velocity = 0;
  }
  destroy() { this.stop(); this.events.abort(); this.root.destroy({ children: true }); }
}
