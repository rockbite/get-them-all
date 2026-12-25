import { onLocaleChange, localeRevision } from '../../localization';
import { playResourceSound, type ResourceKind } from '../../audio/ResourceSound';
import { BoxOpeningAudio } from '../../audio/BoxOpeningAudio';
import {
  AmbientLight,
  AnimationMixer,
  CanvasTexture,
  Color,
  DirectionalLight,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import type { Group, Object3D } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { ManagerBox } from '../../game/managers/ManagerEconomy';
import { BoxBackdrop } from './BoxBackdrop';
import small from '../../../assets/runtime/boxes/small.glb?url';
import big from '../../../assets/runtime/boxes/big.glb?url';
import event from '../../../assets/runtime/boxes/event.glb?url';

const releaseAt = 0.6;
const riseSeconds = 0.49;
const urls = { small, big, event };
const sources = new Map<string, Promise<GLTF>>();

function loadCarton(url: string) {
  let source = sources.get(url);
  if (!source) {
    source = import('three/examples/jsm/loaders/GLTFLoader.js')
      .then(({ GLTFLoader }) => new GLTFLoader().loadAsync(url))
      .catch(error => {
        sources.delete(url);
        throw error;
      });
    sources.set(url, source);
  }
  return source;
}

export class BoxOpeningScene {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(-2, 2, 2, -2, 0.01, 50);
  private readonly surface = new SpriteMaterial({ transparent: true, depthWrite: false });
  private readonly card = new Sprite(this.surface);
  private readonly shadow;
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly audio = new BoxOpeningAudio(this.reduced);
  private cardResource: ResourceKind = 'managerCards';
  /** The card sprite's height in world units, and its width over height from the texture. */
  private cardHeight = 1.71;
  private cardAspect = 1.52 / 1.71;
  /** The highest the risen card's top may reach, in normalized device coordinates (1 is the top of the view). */
  private ceiling = 1;
  private readonly risen = new Vector3();
  private model?: Group;
  private body?: Object3D;
  private aspect = 0;
  private mixer?: AnimationMixer;
  private clipDuration = 0;
  private elapsed = 0;
  private release?: () => void;
  private ready?: () => void;
  private cardAge = 0;
  private openRequested = false;
  private landRequested = false;
  private generation = 0;
  private source?: () => Promise<CanvasTexture>;
  private readonly unsubscribe = onLocaleChange(() => {
    if (this.source && this.surface.map) {
      void this.replaceTexture(this.source).catch(error => console.warn('Could not refresh reward card', error));
    }
  });
  private disposed = false;

  /** With a `backdrop`, the carton sits on Figma's lavender-to-aqua light; without one, on the plain aqua. */
  constructor(private readonly tier: ManagerBox, private readonly backdrop?: BoxBackdrop) {
    this.card.visible = false;
    if (backdrop) this.scene.backgroundNode = backdrop.node;
    else this.scene.background = new Color(0x97eee0);
    const sun = new DirectionalLight(0xfffaec, 2.3);
    sun.position.set(-3, 7, 5);
    this.scene.add(this.card, new AmbientLight(0xfff9f0, 1.85), sun);
    this.camera.position.set(2.12, 4.14, 5.45);
    this.camera.lookAt(0, 2.09, 0);
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = 128;
    const brush = stamp.getContext('2d')!;
    brush.filter = 'blur(4px)';
    brush.fillStyle = '#348e83';
    brush.beginPath();
    brush.roundRect(13, 15, 102, 94, 11);
    brush.fill();
    const shade = new MeshBasicMaterial({
      map: new CanvasTexture(stamp),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.shadow = new Mesh(new PlaneGeometry(1, 1), shade);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.set(0.16, -0.085, 0.03);
    this.scene.add(this.shadow);
  }

  static async warmUp(renderer: WebGPURenderer, lifetime: AbortSignal) {
    // With the backdrop, so its pipeline does not compile during the first reveal. The plain aqua is a clear colour.
    const sample = new BoxOpeningScene('small', new BoxBackdrop());
    try {
      const cartons = await Promise.all(Object.values(urls).map(loadCarton));
      for (const file of cartons) sample.scene.add(file.scene.clone(true));
      const blank = new CanvasTexture(document.createElement('canvas'));
      blank.colorSpace = SRGBColorSpace;
      sample.surface.map = blank;
      sample.card.visible = true;
      sample.card.position.y = 3.64;
      sample.resize(renderer.domElement.width, renderer.domElement.height);

      const previous = renderer.outputColorSpace;
      try {
        renderer.outputColorSpace = SRGBColorSpace;
        await renderer.compileAsync(sample.scene, sample.camera);
        renderer.render(sample.scene, sample.camera);
      } finally {
        renderer.outputColorSpace = previous;
      }
      // Keep the shadow and card materials alive so Three retains their linked programs between boxes.
      lifetime.addEventListener('abort', () => sample.dispose(), { once: true });
    } catch (error) {
      sample.dispose();
      throw error;
    }
  }

  async load(onRelease: () => void) {
    const file = await loadCarton(urls[this.tier]);
    if (this.disposed) return;
    this.model = file.scene.clone(true);
    this.body = this.model.getObjectByName('Carton');
    this.scene.add(this.model);
    this.mixer = new AnimationMixer(this.model);
    const clip = file.animations[0];
    this.clipDuration = clip.duration;
    const action = this.mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    this.release = onRelease;
  }

  openNow() {
    if (this.openRequested) this.landRequested = true;
    this.openRequested = true;
    this.update(0);
  }

  landCard() {
    // Texture decoding can finish after the tap. Apply it to this draw when the art arrives.
    this.landRequested = true;
    this.update(0);
  }

  resize(width: number, height: number) {
    this.backdrop?.resize(width, height);
    if (width / height === this.aspect) return;
    this.aspect = width / height;
    const half = Math.max(this.tier === 'small' ? 2.04 : 2.29, (2.18 * width) / height);
    this.camera.left = -half;
    this.camera.right = half;
    this.camera.top = (half * height) / width;
    this.camera.bottom = -this.camera.top;
    this.camera.updateProjectionMatrix();
  }

  /** Keep the risen card's top below `ceiling` (1 at the top of the view, -1 at the bottom), shrinking it if needed. */
  limitCardTop(ceiling: number) {
    this.ceiling = ceiling;
  }

  /** Lift a card from the carton. `height` is the sprite's height in world units; its width follows the texture. */
  async showTexture(source: () => Promise<CanvasTexture>, ready: () => void, resource: ResourceKind = 'managerCards',
    height = 1.71) {
    this.source = undefined;
    if (!await this.replaceTexture(source)) return;
    this.cardHeight = height;
    this.source = source;
    this.cardAge = 0;
    this.cardResource = resource;
    this.ready = ready;
    this.card.visible = true;
    this.audio.lift();
    this.update(0);
  }

  private async replaceTexture(source: () => Promise<CanvasTexture>): Promise<boolean> {
    const request = ++this.generation;
    const language = localeRevision();
    const texture = await source();
    if (this.disposed || request !== this.generation) {
      texture.dispose();
      return false;
    }
    if (language !== localeRevision()) {
      texture.dispose();
      return this.replaceTexture(source);
    }
    this.surface.map?.dispose();
    this.surface.map = texture;
    const image = texture.image as { width: number; height: number };
    this.cardAspect = image.width / image.height;
    this.surface.needsUpdate = true;
    return true;
  }

  update(dt: number) {
    if (!this.model || this.disposed) return;
    const boxStep = this.release && (this.openRequested || this.reduced)
      ? Math.max(dt, (this.reduced ? this.clipDuration : releaseAt) - this.elapsed)
      : dt;
    this.elapsed += boxStep;
    this.audio.advance(this.elapsed);
    this.mixer?.update(boxStep);
    const idle = Math.max(0, this.elapsed - this.clipDuration);
    const bob = this.reduced ? 0 : Math.sin(idle * 2.45) * 0.042;
    this.model.position.y = bob;
    this.model.rotation.z = this.reduced ? 0 : Math.sin(idle * 1.65) * 0.012;
    const lift = (this.body?.position.y ?? 0.3) + bob;
    const spread = (this.tier === 'small' ? 2.05 : 2.3) + lift * 0.22;
    this.shadow.scale.set(spread, spread * 0.89, 1);
    this.shadow.material.opacity = 0.34 - lift * 0.17;
    if (this.release && (this.reduced || this.elapsed >= releaseAt)) {
      const release = this.release;
      this.release = undefined;
      playResourceSound('boxes', 'drop');
      release();
    }
    if (!this.card.visible || this.disposed) return;
    this.cardAge = this.landRequested && this.ready ? riseSeconds : this.cardAge + dt;
    const u = this.reduced ? 1 : Math.min(1, this.cardAge / riseSeconds);
    const ease = 1 - (1 - u) ** 3,
      arc = Math.sin(u * Math.PI);
    this.card.position.set(-0.06 * arc, 0.56 + 3.08 * ease + arc * 0.1 + bob * 0.38, 0.05 + 0.12 * ease);
    this.surface.rotation = -0.16 * (1 - ease) + 0.035 * Math.sin(u * Math.PI * 2) * (1 - u);
    const pop = Math.sin(Math.PI * Math.max(0, (u - 0.45) / 0.55)) ** 2;
    const scale = 0.44 + 0.56 * ease + 0.075 * pop;
    // The sprite faces the orthographic camera, so its height maps straight onto the view.
    const centre = this.risen.set(0, 0.56 + 3.08, 0.05 + 0.12).project(this.camera).y;
    const height = Math.min(this.cardHeight, Math.max(0.5, 2 * (this.ceiling - centre) * this.camera.top));
    this.card.scale.set(height * this.cardAspect * scale, height * scale, 1);
    if (u >= 1 && this.ready) {
      const ready = this.ready;
      this.ready = undefined;
      this.landRequested = false;
      playResourceSound(this.cardResource, 'drop');
      ready();
    }
  }

  dispose() {
    this.unsubscribe();
    this.disposed = true;
    this.generation++;
    this.mixer?.stopAllAction();
    this.shadow.material.map?.dispose();
    this.shadow.material.dispose();
    this.shadow.geometry.dispose();
    this.surface.map?.dispose();
    this.surface.dispose();
    this.scene.clear();
  }
}
