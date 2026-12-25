import { Light, OrthographicCamera, Scene, Vector3, Vector4, type WebGPURenderer } from 'three/webgpu';
import { artBatches, createSceneArt } from '../batch/SceneArt';
import type { SceneSettings } from '../settings';
import type { RescueContext } from './RescueContext';
import { RescueCrowd } from './RescueCrowd';
import { RescueDemo } from './RescueDemo';
import { RescueGateArt } from './RescueGateArt';

/** Like manager portraits, reuse the warmed renderer and copy a small frame into a Pixi texture.
 * One extra scene pass at 30 Hz only while the intro moves; no second GPU context or postprocess. */
export class RescueDemoScene {
  readonly demo = new RescueDemo();
  readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-5.7, 5.7, 3.99, -3.99, .1, 80);
  private readonly viewport = new Vector4();
  private readonly projected = new Vector3();
  private readonly batches;
  private readonly gate;
  private readonly crowd;
  private drawnAt = -1;
  private cameraTime = -1;
  onDraw?: () => void;

  constructor(world: RescueContext, settings: SceneSettings) {
    this.canvas.width = 600; this.canvas.height = 420;
    this.context.globalCompositeOperation = 'copy';
    const art = createSceneArt(world.art.output);
    this.batches = artBatches(art);
    for (const child of world.scene.children) if (child instanceof Light) this.scene.add(child.clone());
    this.gate = new RescueGateArt(art, settings, this.demo.gate);
    this.scene.add(this.gate.root);
    for (const batch of this.batches) { batch.build(); this.scene.add(batch.mesh); }
    this.crowd = new RescueCrowd(settings, world.art.output, this.demo.actors);
    this.scene.add(this.crowd.batch.root);
    // Match the campaign elevation while presenting the chase left-to-right.
    world.camera.updateMatrixWorld();
    const e = world.camera.matrixWorld.elements;
    this.camera.position.set(-.8, Math.abs(e[9]) * 20, Math.hypot(e[8], e[10]) * 20);
    this.camera.lookAt(-.8, .2, 0);
    this.camera.updateMatrixWorld();
  }

  reset() { this.demo.reset(); this.drawnAt = -1; }
  showProtection() { this.demo.showProtection(); this.drawnAt = -1; }

  projectPerson(index: number, target: { x: number; y: number }) {
    this.frame();
    const actor = this.demo.actors[index];
    this.projected.set(actor.x, 1.45, actor.z).project(this.camera);
    target.x = (this.projected.x + 1) * 150;
    target.y = (1 - this.projected.y) * 105;
  }

  private frame() {
    if (this.cameraTime === this.demo.time) return;
    this.cameraTime = this.demo.time;
    const focus = Math.abs(this.demo.angle) / (Math.PI / 2);
    this.camera.position.x = -.8 + 1.9 * focus;
    this.camera.zoom = 1 + .55 * focus;
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld();
  }

  render(renderer: WebGPURenderer) {
    if (this.drawnAt >= 0 && this.demo.time - this.drawnAt < 1 / 30 && !this.demo.complete) return;
    if (this.drawnAt === this.demo.time) return;
    this.frame();
    this.gate.pose(this.demo.angle); this.crowd.pose(this.demo.actors);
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
      this.drawnAt = this.demo.time;
      this.onDraw?.();
    } finally {
      renderer.setClearAlpha(alpha);
      renderer.setViewport(this.viewport);
    }
  }

  destroy() {
    this.crowd.destroy(); this.gate.destroy();
    for (const batch of this.batches) batch.dispose();
    this.scene.clear(); this.onDraw = undefined;
  }
}
