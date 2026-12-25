import { Container, Graphics, type EventBoundary, type FederatedPointerEvent, type FederatedWheelEvent } from 'pixi.js';
import { onInputInterrupted } from '#rules/GameActivity';
import { rightToLeft } from '../../localization/direction';
import type { HudInput } from '../HudInput';
import { hudNavigation } from '../HudModal';

const glideFriction = 5.5;
const springRate = 21;
const maxSpeed = 2600;
const stretchResistance = .4;

type Drag = { id: number; startX: number; origin: number; lastTime: number; moved: boolean; boundary: EventBoundary; events: AbortController };

/**
 * A clipped row of equal tiles that the player drags along the reading direction.
 * The tiles' controls stay in the dialog's HudInput: their hit spans follow the row and stop at its clip,
 * so a tile scrolled out of view cannot be tapped but stays reachable from the keyboard.
 */
export class RewardStrip {
  readonly root = new Container();
  readonly content = new Container();
  private readonly mask = new Graphics();
  private readonly tiles = new Map<string, number>();
  private readonly watched: Container[] = [];
  private input?: HudInput;
  private originX = 0;
  private offset = 0;
  private velocity = 0;
  private drag?: Drag;

  constructor(private readonly width: number, private readonly height: number, private readonly tileSize: number,
    private readonly contentWidth: number) {
    this.root.addChild(this.content, this.mask);
    this.content.mask = this.mask;
    // Only the inline ends clip. Tile shadows and two-line captions keep their room.
    this.mask.rect(0, -4, width, height + 8).fill(0xffffff);
    this.root.on('destroyed', () => this.detach());
  }

  get scroll() { return this.offset; }
  private get max() { return Math.max(0, this.contentWidth - this.width); }
  private clamp(x: number) { return Math.max(0, Math.min(this.max, x)); }

  /** Register a tile's control by its physical x inside the row. */
  add(id: string, x: number) { this.tiles.set(id, x); }

  /** Start following the dialog's pointer input once every control in the row exists. */
  attach(input: HudInput, x: number, offset = 0) {
    this.input = input;
    this.originX = x;
    for (const id of ['panel-surface', ...this.tiles.keys()]) {
      const node = input.get(id);
      if (!node) continue;
      node.on('pointerdown', this.start).on('wheel', this.wheel);
      this.watched.push(node);
    }
    this.place(this.clamp(offset));
  }

  private detach() {
    this.endDrag();
    for (const node of this.watched.splice(0)) node.off('pointerdown', this.start).off('wheel', this.wheel);
  }

  private inside(e: { global: { x: number; y: number } }) {
    const at = this.root.toLocal(e.global);
    return at.x >= 0 && at.x <= this.width && at.y >= 0 && at.y <= this.height ? at : undefined;
  }

  private readonly start = (e: FederatedPointerEvent) => {
    if (!e.isPrimary || e.button !== 0 || !this.max) return;
    const at = this.inside(e);
    if (!at) return;
    this.endDrag();
    const edge = this.clamp(this.offset), stretch = this.offset - edge;
    // A touch that catches a moving row stops it instead of pressing the tile underneath.
    if (this.velocity !== 0 || stretch !== 0) hudNavigation.cancel();
    this.velocity = 0;
    const events = new AbortController();
    this.drag = { id: e.pointerId, startX: at.x, origin: edge + stretch / stretchResistance, lastTime: e.timeStamp, moved: false, boundary: e.manager, events };
    e.manager.dispatch.on('pointermove', this.move);
    const options = { signal: events.signal, capture: true };
    window.addEventListener('pointerup', event => { if (event.pointerId === this.drag?.id) this.release(event.timeStamp); }, options);
    const interrupt = (event: PointerEvent) => { if (event.pointerId === this.drag?.id) this.stop(); };
    window.addEventListener('pointercancel', interrupt, options);
    window.addEventListener('lostpointercapture', interrupt, options);
    onInputInterrupted(() => this.stop(), events.signal);
  };

  private readonly move = (e: FederatedPointerEvent) => {
    const drag = this.drag;
    if (!drag || drag.id !== e.pointerId) return;
    const dx = this.root.toLocal(e.global).x - drag.startX;
    if (!drag.moved && Math.abs(dx) <= 8) return;
    // A swipe never also taps the reward it started on.
    if (!drag.moved) hudNavigation.cancel();
    const raw = drag.origin + (rightToLeft() ? dx : -dx);
    const edge = this.clamp(raw), next = edge + (raw - edge) * stretchResistance;
    const dt = Math.max(.004, (e.timeStamp - drag.lastTime) / 1000);
    const speed = Math.max(-maxSpeed, Math.min(maxSpeed, (next - this.offset) / dt));
    this.velocity = drag.moved ? this.velocity + (speed - this.velocity) * -Math.expm1(-dt / .045) : speed;
    drag.lastTime = e.timeStamp;
    drag.moved = true;
    this.place(next);
  };

  private release(time: number) {
    const drag = this.drag;
    if (!drag) return;
    this.velocity *= Math.max(0, 1 - Math.max(0, time - drag.lastTime) / 90);
    this.endDrag();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.stop();
  }

  private readonly wheel = (e: FederatedWheelEvent) => {
    if (!this.max || !this.inside(e)) return;
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    const delta = sideways ? (rightToLeft() ? -e.deltaX : e.deltaX) : e.deltaY;
    const unit = e.deltaMode === 2 ? this.width : e.deltaMode === 1 ? 16 : 1 / Math.max(.01, this.root.worldTransform.a);
    this.scrollTo(this.offset + delta * unit);
  };

  private endDrag() {
    this.drag?.boundary.dispatch.off('pointermove', this.move);
    this.drag?.events.abort();
    this.drag = undefined;
  }

  update(dt: number) {
    if (this.drag || dt <= 0 || this.root.destroyed) return;
    const x = this.offset, edge = this.clamp(x), stretch = x - edge;
    if (stretch !== 0) {
      // Critically damped return from a pull past either end.
      const decay = Math.exp(-springRate * dt);
      const slope = this.velocity + springRate * stretch;
      const next = (stretch + slope * dt) * decay;
      this.velocity = (this.velocity - springRate * slope * dt) * decay;
      if (stretch * next < 0 || (Math.abs(next) < .2 && Math.abs(this.velocity) < 6)) this.scrollTo(edge);
      else this.place(edge + next);
      return;
    }
    if (this.velocity === 0) return;
    const next = x + this.velocity * -Math.expm1(-glideFriction * dt) / glideFriction;
    if (next !== this.clamp(next)) return this.scrollTo(next);
    this.place(next);
    this.velocity *= Math.exp(-glideFriction * dt);
    if (Math.abs(this.velocity) < 5) this.velocity = 0;
  }

  private place(offset: number) {
    this.offset = offset;
    this.content.x = rightToLeft() ? offset : -offset;
    if (!this.input) return;
    for (const [id, left] of this.tiles) {
      const x = left + this.content.x, from = Math.max(0, x), to = Math.min(this.width, x + this.tileSize);
      this.input.span(id, this.originX + from, Math.max(0, to - from));
    }
  }

  scrollTo(offset: number) {
    this.endDrag();
    this.velocity = 0;
    this.place(this.clamp(offset));
  }

  stop() { this.scrollTo(this.offset); }

  /** Bring a keyboard-focused tile fully into view. */
  reveal(id: string) {
    const left = this.tiles.get(id);
    if (left === undefined) return;
    const x = left + this.content.x;
    const shift = x < 0 ? -x : x + this.tileSize > this.width ? this.width - this.tileSize - x : 0;
    if (!shift) return;
    const contentX = this.content.x + shift;
    this.scrollTo(rightToLeft() ? contentX : -contentX);
  }
}
