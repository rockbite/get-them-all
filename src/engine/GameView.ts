import { LinearSRGBColorSpace, UnsignedByteType, WebGPURenderer } from 'three/webgpu';
import type { ThreeVfxRenderer } from 'nixie-fx/three';
import type { SceneSettings } from '../game/settings';
import { World } from '../game/World';
import { UiViewport } from '../ui/UiViewport';
import { developmentForcesWebGL, type RendererBackendOptions } from './rendererBackend';

function createCanvas(layer: string) {
  const canvas = document.createElement('canvas');
  canvas.className = 'game-canvas';
  canvas.dataset.layer = layer;
  canvas.draggable = false;
  for (const type of ['contextmenu', 'dragstart', 'selectstart']) {
    canvas.addEventListener(type, event => event.preventDefault());
  }
  return canvas;
}

export class GameView {
  readonly world: World;
  readonly ui = new UiViewport();
  readonly renderer: WebGPURenderer;
  private readonly device?: GPUDevice;
  frameRateLimit = 0;
  private worldScale = 1;
  setQuality(quality: string) {
    const scale = quality === 'Low' ? .65 : quality === 'Medium' ? .82 : 1;
    if (this.worldScale === scale) return;
    this.worldScale = scale;
    this.resize();
  }
  beforeWorldRender?: (dt: number) => void;
  /** Fullscreen playable overlays own their clock while the campaign remains in place. */
  pauseWorld?: () => boolean;
  renderOverlayScene?: (renderer: WebGPURenderer, dt: number) => boolean;
  private worldFx?: ThreeVfxRenderer;
  private loadingWorldFx?: Promise<ThreeVfxRenderer>;
  private disposed = false;

  // World effects share this view's renderer, including its WebGL2 fallback.
  // Game startup prepares it before input. The empty design lab skips it.
  getWorldEffects() {
    return this.loadingWorldFx ??= Promise.all([import('nixie-fx/three'), import('nixie-fx/three/webgpu')])
      .then(([{ ThreeVfxRenderer }, { createThreeNodeAdapter }]) => {
        if (this.disposed) throw Error('Cannot attach VFX to a disposed game view');
        return this.worldFx = new ThreeVfxRenderer({
          scene: this.world.scene, camera: this.world.camera, renderAdapter: createThreeNodeAdapter(this.renderer),
        });
      });
  }

  private readonly observer = new ResizeObserver(() => this.resize());

  constructor(private readonly host: HTMLElement, settings?: SceneSettings,
    options: RendererBackendOptions & { compareHumans?: boolean } = {}) {
    this.device = options.device;
    this.renderer = new WebGPURenderer({
      canvas: createCanvas('world'),
      antialias: false,
      // The manager portrait copies the character's alpha before the opaque world frame.
      alpha: true,
      stencil: false,
      outputBufferType: UnsignedByteType,
      device: this.device,
      forceWebGL: options.forceWebGL ?? developmentForcesWebGL(),
    });
    this.renderer.setClearAlpha(1);
    this.world = new World(settings, options.compareHumans);
  }

  async init() {
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    await this.renderer.init();
    const overlay = createCanvas('ui');
    this.ui.init(overlay);
    this.resize();
    await this.world.warmUp(this.renderer);
    this.host.prepend(this.renderer.domElement, overlay);
    this.observer.observe(this.host);
    window.addEventListener('resize', this.resize);
  }

  private readonly resize = () => {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    const resolution = Math.min(
      window.devicePixelRatio,
      1080 / Math.min(width, height),
      Math.sqrt(2_600_000 / (width * height)),
    );
    this.renderer.setDrawingBufferSize(width, height, resolution * this.worldScale);
    this.world.resize(width, height, this.renderer.domElement.height);
    this.ui.resize(width, height, resolution);
  };

  start(afterRender?: (now: number) => void, beforeUi?: (dt: number) => void, isPaused?: () => boolean) {
    let previous: number | undefined;
    let nextFrame = 0;
    const renderFrame = (now: number) => {
      if (isPaused?.()) { previous = undefined; return; }
      if (this.frameRateLimit) {
        if (now + .5 < nextFrame) return;
        // Advance the scheduled deadline so fractional display intervals never accumulate drift.
        const interval = 1000 / this.frameRateLimit;
        nextFrame = (now - nextFrame < interval ? nextFrame : now) + interval;
      } else nextFrame = 0;
      const dt = previous === undefined ? 0 : Math.min((now - previous) * 0.001, 0.08);
      previous = now;
      // The reference gives fixed-tick crowd catch-up 12 ms per displayed frame.
      if (!this.pauseWorld?.()) {
        this.world.update(dt, 12);
        if (this.worldFx?.stats.effectCount) this.worldFx.update(dt);
      }
      if (!this.renderOverlayScene?.(this.renderer, dt)) {
        this.beforeWorldRender?.(dt);
        this.world.prepare(this.renderer);
        this.renderer.render(this.world.scene, this.world.camera);
      }
      beforeUi?.(dt);
      this.ui.render();
      afterRender?.(now);
    };
    // Present the world and HUD underneath the launch canvas before handing off to the loop.
    renderFrame(performance.now());
    void this.renderer.setAnimationLoop(renderFrame);
  }

  destroy() {
    this.disposed = true;
    this.worldFx?.destroy();
    this.observer.disconnect();
    window.removeEventListener('resize', this.resize);
    this.world.dispose();
    // Three only destroys devices it requested itself.
    void this.renderer.dispose().finally(() => this.device?.destroy());
    this.renderer.domElement.remove();
    this.ui.destroy();
  }
}
