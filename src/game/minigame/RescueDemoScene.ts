import { Light, OrthographicCamera, Scene, type Group, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { artBatches, createSceneArt, type SceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import type { RescueContext } from './RescueContext';
import { RescueCrowd, type RescueCrowdActor } from './RescueCrowd';
import { RescueDemo } from './RescueDemo';
import { RescueGateArt } from './RescueGateArt';

/** Any short scripted lesson; it never advances a real puzzle. */
export interface RescueDemoCast { readonly actors: RescueCrowdActor[]; readonly time: number; readonly complete: boolean; reset(): void }
export interface RescueDemoStage {
  root: Group;
  /** Ground point (x, z) the camera faces. */
  lookAt: readonly [number, number];
  pose(): void;
  frame(camera: OrthographicCamera): void;
  destroy(): void;
}

/** The original revolving-door lesson. */
export function revolvingDoorStage(art: SceneArt, settings: SceneSettings, demo: RescueDemo): RescueDemoStage {
  const gate = new RescueGateArt(art, settings, demo.gate);
  return {
    root: gate.root, lookAt: [-.8, 0],
    pose: () => gate.pose(demo.angle),
    frame(camera) {
      const focus = Math.abs(demo.angle) / (Math.PI / 2);
      camera.position.x = -.8 + 1.9 * focus;
      camera.zoom = 1 + .55 * focus;
    },
    destroy: () => gate.destroy(),
  };
}

/** Like manager portraits, reuse the warmed renderer and copy a small frame into a Pixi texture.
 * One extra scene pass at 30 Hz only while the intro moves; no second GPU context or postprocess. */
export class RescueDemoScene<Demo extends RescueDemoCast> {
  readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-5.7, 5.7, 3.99, -3.99, .1, 80);
  private readonly viewport = new Vector4();
  private readonly projected = new Vector3();
  private readonly batches;
  private readonly stage: RescueDemoStage;
  private readonly crowd;
  private drawnAt = -1;
  private cameraTime = -1;
  onDraw?: () => void;

  constructor(world: RescueContext, settings: SceneSettings, readonly demo: Demo,
    stage: (art: SceneArt, settings: SceneSettings, demo: Demo) => RescueDemoStage,
    /** `interval`: seconds between redraws; a moving camera needs every frame so its overlays stay attached.
     * `feather`: canvas pixels over which the picture's edges melt into the panel. */
    private readonly look: { interval: number; feather: number } = { interval: 1 / 30, feather: 0 }) {
    this.canvas.width = 600; this.canvas.height = 420;
    this.context.globalCompositeOperation = 'copy';
    const art = createSceneArt(world.art.output);
    this.batches = artBatches(art);
    for (const child of world.scene.children) if (child instanceof Light) this.scene.add(child.clone());
    this.stage = stage(art, settings, demo);
    this.scene.add(this.stage.root);
    for (const batch of this.batches) { batch.build(); this.scene.add(batch.mesh); }
    this.crowd = new RescueCrowd(settings, world.art.output, this.demo.actors);
    this.scene.add(this.crowd.batch.root);
    // Match the campaign elevation.
    world.camera.updateMatrixWorld();
    const e = world.camera.matrixWorld.elements;
    const [x, z] = this.stage.lookAt;
    this.camera.position.set(x, Math.abs(e[9]) * 20, z + Math.hypot(e[8], e[10]) * 20);
    this.camera.lookAt(x, .2, z);
    this.camera.updateMatrixWorld();
  }

  reset() { this.demo.reset(); this.drawnAt = -1; }
  /** The next render redraws even though the lesson's clock has not moved. */
  invalidate() { this.drawnAt = this.cameraTime = -1; }

  projectPerson(index: number, target: { x: number; y: number }) {
    const actor = this.demo.actors[index];
    this.project(actor.x, 1.45, actor.z, target);
  }

  project(x: number, y: number, z: number, target: { x: number; y: number }) {
    this.frame();
    this.projected.set(x, y, z).project(this.camera);
    target.x = (this.projected.x + 1) * 150;
    target.y = (1 - this.projected.y) * 105;
  }

  private frame() {
    if (this.cameraTime === this.demo.time) return;
    this.cameraTime = this.demo.time;
    this.stage.frame(this.camera);
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }

  render(renderer: WebGPURenderer) {
    if (this.drawnAt >= 0 && this.demo.time - this.drawnAt < this.look.interval && !this.demo.complete) return;
    if (this.drawnAt === this.demo.time) return;
    this.frame();
    this.stage.pose(); this.crowd.pose(this.demo.actors);
    renderer.getViewport(this.viewport);
    const buffer = renderer.domElement, ratio = renderer.getPixelRatio();
    const fit = Math.min(1, buffer.width / this.canvas.width, buffer.height / this.canvas.height);
    const width = Math.floor(this.canvas.width * fit), height = Math.floor(this.canvas.height * fit);
    const x = Math.floor((buffer.width - width) / 2), y = Math.floor((buffer.height - height) / 2);
    const alpha = renderer.getClearAlpha();
    try {
      renderer.setViewport(x / ratio, y / ratio, width / ratio, height / ratio);
      renderer.setClearAlpha(0);
      renderer.render(this.scene, this.camera);
      this.context.drawImage(buffer, x, y, width, height, 0, 0, 600, 420);
      if (this.look.feather) this.softenEdges(this.look.feather);
      this.drawnAt = this.demo.time;
      this.onDraw?.();
    } finally {
      renderer.setClearAlpha(alpha);
      renderer.setViewport(this.viewport);
    }
  }

  private softenEdges(extent: number) {
    const { context } = this, { width, height } = this.canvas;
    context.globalCompositeOperation = 'destination-out';
    for (const [x0, y0, x1, y1] of [[0, 0, extent, 0], [width, 0, width - extent, 0], [0, 0, 0, extent], [0, height, 0, height - extent]]) {
      const fade = context.createLinearGradient(x0, y0, x1, y1);
      fade.addColorStop(0, '#000'); fade.addColorStop(1, '#0000');
      context.fillStyle = fade; context.fillRect(0, 0, width, height);
    }
    context.globalCompositeOperation = 'copy';
  }

  destroy() {
    this.crowd.destroy(); this.stage.destroy();
    for (const batch of this.batches) batch.dispose();
    this.scene.clear(); this.onDraw = undefined;
  }
}
