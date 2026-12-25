import { LinearSRGBColorSpace, UnsignedByteType, WebGPURenderer } from 'three/webgpu';
import type { SceneSettings } from '../game/settings';
import { UiViewport } from '../ui/UiViewport';
import type { RendererBackendOptions } from './rendererBackend';
import { RescueWorld } from './RescueWorld';

/** The original two-canvas renderer, with one puzzle scene and one Pixi pass. */
export class RescueView {
  readonly world: RescueWorld;
  readonly ui = new UiViewport();
  readonly renderer: WebGPURenderer;
  frameRateLimit = 60;
  private worldScale = 1;
  private readonly observer = new ResizeObserver(() => this.resize());

  constructor(private readonly host: HTMLElement, settings: SceneSettings,
    private readonly options: RendererBackendOptions) {
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas'; canvas.dataset.layer = 'world';
    this.renderer = new WebGPURenderer({ canvas, antialias: false, alpha: true,
      stencil: false, outputBufferType: UnsignedByteType, ...options });
    this.renderer.outputColorSpace = LinearSRGBColorSpace;
    this.renderer.setClearAlpha(1);
    this.world = new RescueWorld(settings);
  }

  async init() {
    await this.renderer.init();
    const canvas = document.createElement('canvas');
    canvas.className = 'game-canvas'; canvas.dataset.layer = 'ui';
    this.ui.init(canvas);
    this.host.prepend(this.renderer.domElement, canvas);
    this.resize();
    await this.ui.activate();
    this.observer.observe(this.host);
    this.host.addEventListener('hud-insets', this.resize);
  }

  setQuality(quality: string) {
    this.worldScale = quality === 'Low' ? .65 : quality === 'Medium' ? .82 : 1;
    this.resize();
  }

  private readonly resize = () => {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    const resolution = Math.min(window.devicePixelRatio, 1080 / Math.min(width, height),
      Math.sqrt(2_600_000 / (width * height)));
    this.renderer.setDrawingBufferSize(width, height, resolution * this.worldScale);
    this.world.resize(width, height);
    this.ui.resize(width, height, resolution);
  };

  start(update: (dt: number) => void, renderPuzzle: () => boolean, afterRender: (now: number) => void) {
    let previous: number | undefined, next = 0;
    const frame = (now: number) => {
      if (document.hidden) { previous = undefined; return; }
      if (this.frameRateLimit && now + .5 < next) return;
      const interval = 1000 / this.frameRateLimit;
      next = this.frameRateLimit ? (now - next < interval ? next : now) + interval : 0;
      const dt = previous === undefined ? 0 : Math.min((now - previous) / 1000, .08);
      previous = now;
      update(dt);
      if (!renderPuzzle()) this.renderer.render(this.world.scene, this.world.camera);
      this.ui.render();
      afterRender(now);
    };
    frame(performance.now());
    void this.renderer.setAnimationLoop(frame);
  }

  destroy() {
    void this.renderer.setAnimationLoop(null);
    this.observer.disconnect();
    this.host.removeEventListener('hud-insets', this.resize);
    this.world.dispose(); this.ui.destroy();
    void this.renderer.dispose().finally(() => this.options.device?.destroy());
    this.renderer.domElement.remove();
  }
}
