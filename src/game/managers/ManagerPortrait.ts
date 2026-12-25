import { AdditiveAnimationBlendMode, AnimationClip, AnimationMixer, LoopOnce, QuaternionKeyframeTrack, VectorKeyframeTrack,
  Vector4, type Group, type SkinnedMesh, type WebGPURenderer } from 'three/webgpu';
import cheer from '../../../assets/runtime/managers/celebration.json';
import type { ManagerModels } from './ManagerModels';
import { playManagerCheer } from '../../audio/GameSound';

const urls = import.meta.glob<string>('/assets/runtime/managers/*-ui.glb', { query: '?url', import: 'default' });

const managerJumpSpeed = 1;

const celebration = new AnimationClip('Jump for joy', -1, [
  ...Object.entries(cheer.positions).map(([bone, values]) => new VectorKeyframeTrack(bone + '.position', cheer.times, values)),
  ...Object.entries(cheer.rotations).map(([bone, values]) => new QuaternionKeyframeTrack(bone + '.quaternion', cheer.times, values)),
], AdditiveAnimationBlendMode);

/** Draw the detail portrait on the world's warmed GPU before the venue replaces the framebuffer. */
export class ManagerPortrait {
  readonly canvas = document.createElement('canvas');
  private readonly context = this.canvas.getContext('2d')!;
  private readonly viewport = new Vector4();
  private generation = 0;
  private model?: Group;
  private mixer?: AnimationMixer;
  private elapsed = 0;
  private drawn = false;
  private character = '';
  private voiceLifetime?: AbortController;
  private pendingCelebration = false;
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)');
  onDraw?: () => void;
  /** The landing compression peaks at 0.67s in Jump for joy. */
  get jumping() {
    if (this.still.matches) return false;
    if (this.pendingCelebration) return true;
    const action = this.mixer?.existingAction(celebration);
    return !!action?.isRunning() && action.time < .67;
  }

  private transparent = false;

  constructor(private readonly models: ManagerModels) {
    this.canvas.width = 276;
    this.canvas.height = 328;
    this.context.globalCompositeOperation = 'copy';
  }

  async show(id: string, transparent = false) {
    this.clear();
    this.transparent = transparent;
    this.voiceLifetime = new AbortController();
    const generation = this.generation;
    const { scene, animations } = await urls['/assets/runtime/managers/' + id + '-ui.glb']()
      .then(url => this.models.load(url))
      .catch(error => {
        if (this.generation === generation) this.clear();
        throw error;
      });
    if (this.generation !== generation) { this.release(scene); return; }
    this.model = scene;
    this.character = id;
    this.models.studio.add(scene);
    this.mixer = new AnimationMixer(scene);
    this.mixer.clipAction(animations[0]).play();
    this.elapsed = 1 / 24;
    this.drawn = false;
    if (this.pendingCelebration) { this.pendingCelebration = false; this.celebrate(); }
  }

  celebrate() {
    if (!this.mixer) { this.pendingCelebration = !!this.voiceLifetime; return false; }
    playManagerCheer(this.character, this.voiceLifetime?.signal);
    if (this.still.matches) return false;
    // The idle may have accumulated time since its last draw. Start the jump at zero.
    this.mixer.update(this.elapsed);
    this.elapsed = 0;
    this.mixer.clipAction(celebration).reset().setEffectiveTimeScale(managerJumpSpeed).setLoop(LoopOnce, 1).play();
    return true;
  }

  render(renderer: WebGPURenderer, dt: number) {
    if (!this.model || (this.still.matches && this.drawn)) return;
    this.elapsed += dt;
    // Keep the idle inexpensive. Present the fast celebration on each game frame.
    if (this.elapsed < 1 / 24 && !this.mixer?.existingAction(celebration)?.isRunning()) return;
    this.mixer?.update(this.elapsed);
    this.elapsed = 0;
    renderer.getViewport(this.viewport);
    const buffer = renderer.domElement, ratio = renderer.getPixelRatio();
    const fit = Math.min(1, buffer.width / this.canvas.width, buffer.height / this.canvas.height);
    const width = Math.floor(this.canvas.width * fit), height = Math.floor(this.canvas.height * fit);
    const x = Math.floor((buffer.width - width) / 2), y = Math.floor((buffer.height - height) / 2);
    renderer.setViewport(x / ratio, y / ratio, width / ratio, height / ratio);
    const background = this.models.studio.background;
    const clearAlpha = renderer.getClearAlpha();
    try {
      if (this.transparent) {
        this.models.studio.background = null;
        renderer.setClearAlpha(0);
      }
      renderer.render(this.models.studio, this.models.camera);
      this.context.drawImage(buffer, x, y, width, height, 0, 0, this.canvas.width, this.canvas.height);
      this.drawn = true;
      this.onDraw?.();
    } finally {
      if (this.transparent) {
        this.models.studio.background = background;
        renderer.setClearAlpha(clearAlpha);
      }
      renderer.setViewport(this.viewport);
    }
  }

  private release(model: Group) {
    model.removeFromParent();
    const mesh = model.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
    mesh.geometry.dispose();
    mesh.skeleton.dispose();
  }

  clear() {
    this.pendingCelebration = false;
    this.voiceLifetime?.abort(); this.voiceLifetime = undefined; this.character = '';
    this.generation++;
    this.mixer?.stopAllAction();
    if (this.model) this.release(this.model);
    this.model = this.mixer = undefined;
    this.drawn = false;
  }
}
