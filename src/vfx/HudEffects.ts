import { playSound } from '../audio/GameSound';
import { playHudEffectAccent } from '../audio/HudEffectAudio';
import cueFiles from './hudCueFiles.json';
import { prepareUpgradeSpawn, WideUpgradeParticles } from './WideUpgradeParticles';
import { Container, Particle, ParticleContainer, Rectangle, Texture, type Renderer } from 'pixi.js';
import { loadVfxExportBundle } from 'nixie-fx/export';
import { createPixiVfx2dProjection, PixiVfxEffectInstance } from 'nixie-fx/pixi';
import bundleUrl from '../../nixiefx/game/hud.json?url&no-inline';
import atlasUrl from '../../nixiefx/game/hud.png?url&no-inline';

const capacities = {
  'button-tap': 3, 'slot-ready': 4, 'slot-reveal': 5, 'slot-unlock': 5, 'max-upgrade': 2,
  combo: 2, 'hundred-combo': 1, 'quest-collect': 3, 'upgrade-general': 20,
} as const;
type PooledCue = keyof typeof capacities;
export type HudCue = keyof typeof cueFiles;
const pixelsPerUnit = 48;

function particleLayer(atlas: Texture) {
  const root = new ParticleContainer({ texture: atlas, autoGarbageCollect: false,
    dynamicProperties: { vertex: true, position: true, rotation: true, uvs: true, color: true } });
  root.eventMode = 'none';
  return root;
}

/** Merge consecutive emitter layers with the same blend mode, retaining their painter order. */
class CueBatch extends Container<ParticleContainer> {
  private used = 0;

  constructor(private readonly atlas: Texture) {
    super({ eventMode: 'none' });
    this.addChild(particleLayer(atlas));
  }

  warmGpu(renderer: Renderer, layers: number, capacity: number) {
    // Pixi allocates buffers per container on its first nonempty draw.
    const transparent = new Particle({ texture: this.atlas, alpha: 0 });
    this.visible = true;
    for (let i = 0; i < layers; i++) {
      const layer = this.children[i] ?? this.addChild(particleLayer(this.atlas));
      layer.visible = true;
      layer.particleChildren.length = capacity;
      layer.particleChildren.fill(transparent);
      layer.update();
    }
    renderer.render(this);
    for (const layer of this.children) {
      layer.particleChildren.length = 0;
      layer.update();
    }
    this.begin();
    this.finish();
  }

  begin() { this.used = 0; }

  append(instance: PixiVfxEffectInstance, wide?: WideUpgradeParticles) {
    const { x: sx, y: sy } = instance.root.scale;
    for (const layer of instance.root.children) {
      if (!(layer instanceof ParticleContainer) || !layer.visible || !layer.particleChildren.length) continue;
      let batch = this.children[this.used - 1];
      if (!batch || batch.blendMode !== layer.blendMode) {
        batch = this.children[this.used++] ?? this.addChild(particleLayer(this.atlas));
        batch.blendMode = layer.blendMode;
        batch.particleChildren.length = 0;
      }
      for (const p of layer.particleChildren) {
        if (wide) {
          wide.append(batch.particleChildren, p, sx, sy);
          continue;
        }
        // Flatten the instance transform into its freshly projected particles.
        if (sx !== 1 || sy !== 1) {
          p.x *= sx; p.y *= sy;
          p.scaleX *= sx; p.scaleY *= sy;
        }
        batch.particleChildren.push(p);
      }
    }
  }

  finish() {
    this.visible = this.used > 0;
    for (let i = 0; i < this.children.length; i++) {
      const layer = this.children[i];
      layer.visible = i < this.used;
      if (layer.visible) layer.update();
    }
  }
}

export class HudEffects {
  static async load() {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = atlasUrl;
    const [data] = await Promise.all([fetch(bundleUrl).then(response => {
      if (!response.ok) throw Error('Could not load the HUD particle bundle');
      return response.json();
    }), image.decode()]);
    const frames: Record<string, [number, number, number, number]> = data.frames;
    const bundle = loadVfxExportBundle({ ...data, assetPaths: Object.keys(frames) }, {
      requiredBackend: 'pixi2d',
      requireEveryAsset: true,
    });
    const atlas = Texture.from(image, true);
    atlas.source.autoGarbageCollect = false;
    const textures = new Map(Object.entries(frames).map(([path, rect]) =>
      [path, new Texture({ source: atlas.source, frame: new Rectangle(...rect) })]));
    return new HudEffects(bundle, atlas, textures);
  }

  readonly root: CueBatch;
  readonly tapLayer: CueBatch;
  private readonly pools = new Map<PooledCue, PixiVfxEffectInstance[]>();
  private readonly active = new Map<PixiVfxEffectInstance, CueBatch>();
  private readonly generalUpgrades = new WeakMap<PixiVfxEffectInstance, ReturnType<typeof prepareUpgradeSpawn>>();
  private readonly wideUpgrade: WideUpgradeParticles;
  private readonly createInstance: (id: HudCue, includeEmitter?: (name: string) => boolean) => PixiVfxEffectInstance;
  private capacity = 0;
  private seed = 0;

  private constructor(bundle: ReturnType<typeof loadVfxExportBundle>, private readonly atlas: Texture,
    private readonly textures: Map<string, Texture>) {
    this.root = new CueBatch(atlas);
    this.tapLayer = new CueBatch(atlas);
    this.tapLayer.visible = false;
    this.wideUpgrade = new WideUpgradeParticles(textures);
    const projection = createPixiVfx2dProjection({ pixelsPerUnit });
    const textureProvider = { staticAssets: true, getTexture: (ref: { path: string }) => textures.get(ref.path) };
    const fallbackTextures = { circle: Texture.WHITE, square: Texture.WHITE, grassShard: Texture.WHITE,
      quadShard: Texture.WHITE, triangleShard: Texture.WHITE };
    this.createInstance = (id, includeEmitter) => {
      // The editor can assign a UUID as the internal id. The filename identifies the HUD cue.
      const effect = bundle.effectsByPath.get(`effects/${cueFiles[id]}`);
      if (!effect) throw new Error(`Missing HUD effect: ${id}`);
      // Nixie prepares every supplied emitter's curves on each spawn, including disabled ones.
      let emitters = effect.emitters;
      if (id === 'slot-unlock') {
        emitters = emitters.map(e => e.name === 'circle' || e.name === 'circle_glow' ? { ...e, enabled: true } : e);
      }
      if (includeEmitter) emitters = emitters.filter(e => includeEmitter(e.name));
      else if (['upgrade-general', 'confetti', 'slot-reveal', 'slot-unlock', 'activation-2x', 'idle-2x'].includes(id)) {
        const enabled = emitters.filter(e => e.enabled);
        if (enabled.length) emitters = enabled;
      }
      const playbackEffect = { ...effect, emitters };
      return new PixiVfxEffectInstance({ effect: playbackEffect, autoStart: false, projection, textureProvider, fallbackTextures });
    };
    for (const id of Object.keys(capacities) as PooledCue[]) {
      const pool = Array.from({ length: capacities[id] }, () => {
        const instance = this.createInstance(id);
        if (id === 'upgrade-general' || id === 'max-upgrade') this.generalUpgrades.set(instance, prepareUpgradeSpawn(instance));
        // Exercise the delayed second ring and every emitter before input is attached.
        instance.spawn();
        instance.update(.05);
        instance.update(.05);
        if (id !== 'button-tap') this.capacity += instance.stats.capacity;
        instance.stop();
        return instance;
      });
      this.pools.set(id, pool);
    }
  }

  private localLayer(instance: PixiVfxEffectInstance, wide?: WideUpgradeParticles) {
    const root = new CueBatch(this.atlas);
    root.visible = false;
    return {
      root,
      play(seed: number) {
        instance.spawn({ seed, timeSeconds: 0 }); root.visible = true;
      },
      update(dt: number) {
        if (!root.visible) return;
        root.begin();
        const active = instance.update(dt);
        if (active) {
          wide?.begin();
          root.append(instance, wide);
        }
        root.finish();
        root.visible = active;
      },
      stop() { instance.stop(); root.visible = false; },
      destroy() { root.destroy({ children: true }); instance.destroy(); wide?.destroy(); },
    };
  }

  /** A card can put its upgrade outline behind the copy. Keep its sliced particles
   * separate from the global HUD batch, which updates in the same frame. */
  createLocalUpgrade(id: 'upgrade-general' | 'max-upgrade') {
    const instance = this.createInstance(id);
    const fit = prepareUpgradeSpawn(instance);
    const layer = this.localLayer(instance, new WideUpgradeParticles(this.textures));
    return {
      ...layer,
      play: (scaleX: number, scaleY: number) => {
        instance.root.scale.set(scaleX, scaleY);
        fit(scaleX / scaleY, 0);
        layer.play(++this.seed);
        playHudEffectAccent(id);
      },
    };
  }

  createLocalCue(id: HudCue, behindEmitter?: string) {
    const front = this.localLayer(this.createInstance(id, behindEmitter ? name => name !== behindEmitter : undefined));
    const back = behindEmitter ? this.localLayer(this.createInstance(id, name => name === behindEmitter)) : undefined;
    return {
      root: front.root, back: back?.root,
      play: () => {
        const seed = ++this.seed;
        back?.play(seed); front.play(seed);
        playHudEffectAccent(id);
      },
      update(dt: number) { back?.update(dt); front.update(dt); },
      stop() { back?.stop(); front.stop(); },
      destroy() { back?.destroy(); front.destroy(); },
    };
  }

  warmGpu(renderer: Renderer) {
    this.root.warmGpu(renderer, 1, this.capacity);
    // Three overlapping taps can interleave alpha and additive emitters in different orders.
    // Reserve room even when all live particles land in the same batch.
    const taps = this.pools.get('button-tap')!;
    const emitters = taps[0].definition.emitters;
    const capacity = taps.length * taps[0].stats.capacity;
    this.tapLayer.warmGpu(renderer, taps.length * emitters.length, capacity);
  }

  play(id: PooledCue, x: number, y: number, scaleX = 1, scaleY = 1, holdRepeat = 0) {
    const pool = this.pools.get(id)!;
    if (id === 'upgrade-general') playSound('upgrade');
    else if (id === 'max-upgrade') playSound('maxUpgrade');
    const instance = pool.find(candidate => !this.active.has(candidate)) ?? pool[0];
    pool.splice(pool.indexOf(instance), 1);
    pool.push(instance);
    this.active.delete(instance); // A recycled instance returns to the top of the painter's order.
    instance.root.scale.set(scaleX, scaleY);
    const fitSpawn = this.generalUpgrades.get(instance);
    const wide = scaleX > scaleY && !!fitSpawn;
    fitSpawn?.(wide ? scaleX / scaleY : 1, holdRepeat);
    const motionScaleX = wide ? scaleY : scaleX;
    instance.spawn({ seed: ++this.seed, timeSeconds: 0, position: [x / (pixelsPerUnit * motionScaleX), -y / (pixelsPerUnit * scaleY), 0] });
    this.active.set(instance, id === 'button-tap' ? this.tapLayer : this.root);
    playHudEffectAccent(id);
  }

  stop(id: PooledCue) {
    if (id === 'slot-reveal') this.stop('slot-unlock');
    for (const instance of this.pools.get(id)!) {
      if (this.active.has(instance)) instance.stop();
    }
  }

  update(dt: number) {
    if (!this.active.size) return;
    this.wideUpgrade.begin();
    this.root.begin();
    this.tapLayer.begin();
    for (const [instance, layer] of this.active) {
      if (!instance.update(dt)) { this.active.delete(instance); continue; }
      const scale = instance.root.scale;
      layer.append(instance, scale.x > scale.y && this.generalUpgrades.has(instance) ? this.wideUpgrade : undefined);
    }
    this.root.finish();
    this.tapLayer.finish();
  }

  destroy() {
    for (const pool of this.pools.values()) for (const instance of pool) instance.destroy();
    this.active.clear();
    this.pools.clear();
    this.root.destroy({ children: true });
    this.tapLayer.destroy({ children: true });
    this.wideUpgrade.destroy();
    for (const texture of this.textures.values()) texture.destroy();
    this.atlas.destroy(true);
  }
}
