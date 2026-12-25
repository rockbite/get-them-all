import { Container, Graphics, Rectangle, type EventBoundary, type FederatedPointerEvent } from 'pixi.js';
import { onInputInterrupted } from '#rules/GameActivity';

const glideFriction = 5.5;
const springRate = 21;
const maxSpeed = 2600;
const glideSeconds = .55;

type Drag = {
  id: number; startY: number; origin: number; lastTime: number; bar: boolean; moved: boolean;
  boundary: EventBoundary; events: AbortController;
};

export class ShopScroll {
  readonly root = new Container({ eventMode: 'static' });
  readonly content = new Container();
  private readonly bounds = new Rectangle();
  private readonly mask = new Graphics();
  private readonly track?: Graphics;
  private readonly thumb?: Graphics;
  private thumbHeight = 0;
  private scale = 1;
  private velocity = 0;
  private drag?: Drag;
  private glide?: { from: number; to: number; time: number; seconds: number };

  constructor(private contentHeight: number, scrollbar = false,
    private readonly onScroll?: (offset: number, height: number) => void, private readonly width = 390) {
    this.root.addChild(this.content, this.mask);
    this.content.mask = this.mask;
    this.root.hitArea = this.bounds;
    if (scrollbar) {
      this.track = this.root.addChild(new Graphics({ label: 'Scrollbar', eventMode: 'static' }));
      this.track.cursor = 'pointer';
      this.thumb = this.root.addChild(new Graphics({ label: 'Scroll thumb', eventMode: 'none' }));
    }
    this.root.on('wheel', e => {
      const unit = e.deltaMode === 2 ? this.bounds.height : e.deltaMode === 1 ? 16 : 1 / this.scale;
      this.scrollTo(this.offset + e.deltaY * unit);
    });
    this.root.on('pointerdowncapture', this.start);
    this.root.on('pointerup', this.release).on('pointerupoutside', this.release);
    this.root.on('pointercancel', e => this.cancelPointer(e.pointerId));
    this.root.on('destroyed', () => this.endDrag());
  }

  private get offset() { return -this.content.y; }
  private get max() { return Math.max(0, this.contentHeight - this.bounds.height); }
  private clamp(y: number) { return Math.max(0, Math.min(this.max, y)); }
  private get barRatio() { return this.max / Math.max(1, this.bounds.height - this.thumbHeight); }
  private get stretchLimit() { return Math.min(112, this.bounds.height * .35); }

  private readonly start = (e: FederatedPointerEvent) => {
    const gliding = !!this.glide;
    this.glide = undefined;
    if (!e.isPrimary || e.button !== 0 || !this.max) return;
    this.endDrag();
    const bar = e.target === this.track;
    const edge = this.clamp(this.offset);
    const stretch = this.offset - edge;
    // A touch that catches moving content owns the gesture before a card underneath can press.
    if (!bar && (gliding || this.velocity !== 0 || stretch !== 0)) e.stopPropagation();
    this.velocity = 0;
    if (bar && this.thumb) {
      const y = this.root.toLocal(e.global).y;
      if (y < this.thumb.y || y > this.thumb.y + this.thumbHeight)
        this.scrollTo((y - this.thumbHeight / 2) * this.barRatio);
    }
    // Undo the rubber curve so catching a returning edge starts at its current position.
    const origin = bar ? this.clamp(this.offset) : edge + stretch / (.55 * Math.max(.01, 1 - Math.abs(stretch) / this.stretchLimit));
    const events = new AbortController();
    this.drag = { id: e.pointerId, startY: e.global.y, origin, lastTime: e.timeStamp, bar, moved: false, boundary: e.manager, events };
    e.manager.dispatch.on('pointermove', this.move);
    const interrupt = (event: PointerEvent) => this.cancelPointer(event.pointerId);
    window.addEventListener('pointercancel', interrupt, { signal: events.signal, capture: true });
    window.addEventListener('lostpointercapture', interrupt, { signal: events.signal, capture: true });
    onInputInterrupted(() => this.stop(), events.signal);
  };

  private readonly move = (e: FederatedPointerEvent) => {
    const drag = this.drag;
    if (!drag || drag.id !== e.pointerId) return;
    const dy = e.global.y - drag.startY;
    if (!drag.bar && !drag.moved && Math.abs(dy) <= 8) return;
    const raw = drag.origin + dy / this.scale * (drag.bar ? this.barRatio : -1);
    const edge = this.clamp(raw);
    const pull = (raw - edge) * .55;
    const next = drag.bar ? edge : edge + pull / (1 + Math.abs(pull) / this.stretchLimit);
    const dt = Math.max(.004, (e.timeStamp - drag.lastTime) / 1000);
    const speed = Math.max(-maxSpeed, Math.min(maxSpeed, (next - this.offset) / dt));
    this.velocity = drag.moved ? this.velocity + (speed - this.velocity) * -Math.expm1(-dt / .045) : speed;
    drag.lastTime = e.timeStamp;
    drag.moved = true;
    this.place(next);
  };

  private readonly release = (e: FederatedPointerEvent) => {
    if (e.pointerId !== this.drag?.id) return;
    const pause = Math.max(0, e.timeStamp - this.drag.lastTime);
    this.velocity *= this.drag.bar ? 0 : Math.max(0, 1 - pause / 90);
    this.endDrag();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.stop();
  };

  private cancelPointer(id: number) {
    if (id === this.drag?.id) this.stop();
  }

  private endDrag() {
    this.drag?.boundary.dispatch.off('pointermove', this.move);
    this.drag?.events.abort();
    this.drag = undefined;
  }

  update(dt: number) {
    if (this.drag || dt <= 0) return;
    if (this.glide) {
      const glide = this.glide;
      glide.time += dt;
      const t = Math.min(1, glide.time / glide.seconds);
      this.place(glide.from + (glide.to - glide.from) * (1 - (1 - t) ** 3));
      if (t >= 1) this.glide = undefined;
      return;
    }
    const y = this.offset, edge = this.clamp(y), stretch = y - edge;
    if (stretch !== 0 || (this.velocity < 0 && y === 0) || (this.velocity > 0 && y === this.max)) {
      this.spring(edge, stretch, dt);
      return;
    }
    if (this.velocity === 0) return;
    const travel = this.velocity * -Math.expm1(-glideFriction * dt) / glideFriction;
    const next = y + travel, limit = this.clamp(next);
    if (next !== limit) {
      const hitTime = -Math.log1p(-glideFriction * (limit - y) / this.velocity) / glideFriction;
      this.velocity *= Math.exp(-glideFriction * hitTime);
      this.spring(limit, 0, dt - hitTime);
    } else {
      this.place(next);
      this.velocity *= Math.exp(-glideFriction * dt);
      if (Math.abs(this.velocity) < 5) this.velocity = 0;
    }
  }

  private spring(edge: number, stretch: number, dt: number) {
    // Critically damped return. A flick hitting the edge keeps its incoming speed.
    const decay = Math.exp(-springRate * dt);
    const slope = this.velocity + springRate * stretch;
    const next = (stretch + slope * dt) * decay;
    this.velocity = (this.velocity - springRate * slope * dt) * decay;
    if (stretch * next < 0 || (Math.abs(next) < .2 && Math.abs(this.velocity) < 6)) {
      this.velocity = 0;
      this.place(edge);
    } else this.place(edge + next);
  }

  layout(y: number, height: number, scale: number, contentHeight = this.contentHeight) {
    this.contentHeight = contentHeight;
    this.scale = scale;
    this.root.y = y;
    this.bounds.width = this.width;
    this.bounds.height = Math.max(1, height);
    this.mask.clear().rect(0, 0, this.width, this.bounds.height).fill(0xffffff);
    this.updateBar();
    const glide = this.glide;
    this.stop();
    if (glide) this.glide = { ...glide, to: this.clamp(glide.to) };
  }

  private updateBar() {
    if (this.track && this.thumb) {
      this.thumb.visible = this.track.visible = this.max > 0;
      this.track.hitArea = new Rectangle(this.width - 16, 0, 16, this.bounds.height);
      this.track.clear().roundRect(this.width - 10, 0, 5, this.bounds.height, 2.5).fill(0xd7c8b9);
      this.thumbHeight = Math.min(this.bounds.height, Math.max(28, this.bounds.height ** 2 / Math.max(1, this.contentHeight)));
      this.thumb.clear().roundRect(this.width - 10, 0, 5, this.thumbHeight, 2.5).fill(0x877464);
    }
  }

  extendContent(height: number) {
    this.contentHeight = height;
    this.updateBar();
    this.place(this.offset);
  }

  private place(y: number) {
    this.content.y = -y;
    if (this.thumb && this.track?.visible) {
      const edge = this.clamp(y);
      const height = Math.max(this.thumbHeight * .45, this.thumbHeight - Math.abs(y - edge));
      this.thumb.scale.y = height / this.thumbHeight;
      this.thumb.y = edge / this.max * (this.bounds.height - height);
    }
    this.refresh();
  }

  refresh() { this.onScroll?.(this.offset, this.bounds.height); }

  scrollTo(y: number) {
    this.glide = undefined;
    this.endDrag();
    this.velocity = 0;
    this.place(this.clamp(y));
  }

  stop() { this.scrollTo(this.offset); }

  /** A quick eased scroll to `y` that a touch, wheel or jump interrupts. */
  glideTo(y: number, seconds = glideSeconds) {
    this.stop();
    this.glide = { from: this.offset, to: this.clamp(y), time: 0, seconds };
  }

  centeredOffset(contentY: number) {
    return this.clamp(contentY - this.bounds.height / 2);
  }

  reveal(y: number, height: number) {
    this.stop();
    if (y < this.offset) this.scrollTo(y);
    else if (y + height > this.offset + this.bounds.height) this.scrollTo(y + height - this.bounds.height);
  }
}
