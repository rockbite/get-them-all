import { prepareCanvasUi } from './prepareCanvasUi';
import { Application, Container, Point, Rectangle } from 'pixi.js';

const DESIGN_WIDTH = 390;

export class UiViewport {
  readonly stage = new Container({ eventMode: 'passive' });
  readonly worldInput = new Container({ label: 'World gestures', eventMode: 'static' });
  private readonly worldArea = new Rectangle();
  private readonly pointer = new Point();
  private canvas!: HTMLCanvasElement;
  private app?: Application;
  private initializing = false;
  private disposed = false;
  private width = 1;
  private height = 1;
  private density = 1;

  init(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.canvas.hidden = true;
  }

  resize(width: number, height: number, resolution: number) {
    this.width = width;
    this.height = height;
    this.density = resolution;
    this.stage.scale.set(width / DESIGN_WIDTH);
    this.worldArea.width = DESIGN_WIDTH;
    this.worldArea.height = height / this.stage.scale.y;
    this.app?.renderer.resize(width, height, resolution);
  }

  render() {
    // An empty HUD needs neither a second GPU context nor a composited canvas.
    const empty = this.stage.children.length === 0;
    if (this.canvas.hidden !== empty) this.canvas.hidden = empty;
    if (empty) return;
    if (this.app) this.app.render();
    else if (!this.initializing) void this.activate();
  }

  get inputCanvas() { return this.canvas; }

  /** Draw and take input above the loading screen, for a window the player answers before the game starts. */
  raiseAboveLoading(raised: boolean) {
    this.canvas.style.zIndex = raised ? '1' : '';
  }

  /** Observe completed taps independently of which Pixi control handles the action. */
  onScreenTap(play: (x: number, y: number) => void) {
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    let start: PointerEvent | undefined;
    const cancel = () => { start = undefined; };
    const moved = (e: PointerEvent) => {
      if (start?.pointerId === e.pointerId && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 8) cancel();
    };
    this.canvas.addEventListener('pointerdown', e => { start = e.isPrimary && e.button === 0 ? e : undefined; }, options);
    this.canvas.addEventListener('pointermove', moved, options);
    this.canvas.addEventListener('pointerup', e => {
      moved(e);
      if (!start || start.pointerId !== e.pointerId) return;
      const held = e.timeStamp - start.timeStamp >= 450;
      cancel();
      if (held || !this.app) return;
      this.app.renderer.events.mapPositionToPoint(this.pointer, e.clientX, e.clientY);
      this.stage.toLocal(this.pointer, undefined, this.pointer);
      play(this.pointer.x, this.pointer.y);
    }, options);
    this.canvas.addEventListener('pointercancel', cancel, options);
    this.canvas.addEventListener('pointerleave', cancel, options);
    window.addEventListener('blur', cancel, options);
    return () => listeners.abort();
  }

  /** The world shares the top canvas with Pixi. Only a hit on its backmost surface starts a gesture. */
  readonly hitsWorld = (clientX: number, clientY: number) => {
    if (!this.app) return false;
    const { events } = this.app.renderer;
    events.mapPositionToPoint(this.pointer, clientX, clientY);
    events.rootBoundary.rootTarget = this.app.stage;
    return events.rootBoundary.hitTest(this.pointer.x, this.pointer.y) === this.worldInput;
  };

  get renderer() {
    if (!this.app) throw Error('The HUD renderer has not been initialized');
    return this.app.renderer;
  }

  async activate() {
    if (this.app || this.initializing) return;
    this.initializing = true;
    if (this.disposed) return;
    await prepareCanvasUi();
    const app = new Application();
    await app.init({
      canvas: this.canvas, width: this.width, height: this.height, resolution: this.density,
      eventFeatures: { globalMove: false },
      autoStart: false, backgroundAlpha: 0, antialias: false, preference: 'webgl',
    });
    if (this.disposed) { app.destroy(true); return; }
    this.worldInput.hitArea = this.worldArea;
    this.stage.addChildAt(this.worldInput, 0);
    app.stage.addChild(this.stage);
    this.app = app;
    this.resize(this.width, this.height, this.density);
  }

  destroy() {
    this.disposed = true;
    if (this.app) this.app.destroy(true, { children: true });
    else this.stage.destroy({ children: true });
    this.canvas?.remove();
  }
}
