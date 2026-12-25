import { Particle, Rectangle, Texture, type IParticle } from 'pixi.js';
import type { PixiVfxEffectInstance } from 'nixie-fx/pixi';

/** Space the emission points across the button before Nixie simulates the burst. */
export function prepareUpgradeSpawn(instance: PixiVfxEffectInstance) {
  const enabled = instance.definition.emitters.filter(e => e.enabled);
  const emitters = enabled.map(({ spawn }) => ({
    spawn, scaleX: spawn.scale[0], offsetX: spawn.position[0],
  }));
  const bursts = enabled.flatMap(({ render, spawn }) => {
    const star = render.texture === 'star-rounded.png' || render.texture === 'star.png';
    if (!star && render.texture !== 'stroke.png') return [];
    return spawn.bursts.map(burst => ({ burst, count: burst.count, star }));
  });
  const buttonShapes = enabled.flatMap(e => {
    const texture = e.render.texture;
    if (texture !== 'collect-filled-soft.png' && !texture?.startsWith('collect-outline')) return [];
    const opacity = texture === 'collect-filled-soft.png' ? 0.25 : 0.6;
    const color = e.initializeParticle.color, alpha = color.alpha;
    const heldAlpha = { ...alpha, value: alpha.value * opacity, min: alpha.min * opacity, max: alpha.max * opacity,
      multiplier: (alpha.multiplier ?? 1) * opacity };
    return [{ color, alpha, heldAlpha }];
  });
  return (ratio: number, holdRepeat: number) => {
    for (const { spawn, scaleX, offsetX } of emitters) {
      spawn.position[0] = offsetX * ratio;
      // In world space, shape scale affects birth positions only. Local space also scales velocity.
      if (spawn.simulationSpace === 'world') spawn.scale[0] = scaleX * ratio;
    }
    for (const { burst, count, star } of bursts) {
      // Alternate the odd particle between rays and stars so paired repeats emit exactly half.
      const roundUp = star === (holdRepeat % 2 === 1);
      burst.count = holdRepeat ? Math.floor((count + Number(roundUp)) / 2) : count;
    }
    for (const { color, alpha, heldAlpha } of buttonShapes) color.alpha = holdRepeat ? heldAlpha : alpha;
  };
}

/** Widen the middle of the button artwork while keeping its rounded ends and loose particles proportional. */
export class WideUpgradeParticles {
  private readonly slices = new Map<Texture, Texture[]>();
  private readonly pieces: Particle[] = [];
  private used = 0;

  constructor(textures: ReadonlyMap<string, Texture>) {
    for (const [path, texture] of textures) {
      if (!/^collect-(outline|filled)/.test(path)) continue;
      const { x, y, width, height } = texture.frame;
      const cap = Math.floor(width / 4);
      const cuts = [0, cap, width - cap, width];
      this.slices.set(texture, cuts.slice(0, 3).map((left, i) => new Texture({
        source: texture.source, frame: new Rectangle(x + left, y, cuts[i + 1] - left, height),
      })));
    }
  }

  begin() { this.used = 0; }

  append(out: IParticle[], p: IParticle, sx: number, sy: number) {
    const slices = this.slices.get(p.texture);
    const x = p.x * sy, y = p.y * sy;
    if (!slices) {
      p.x = x; p.y = y;
      p.scaleX *= sy; p.scaleY *= sy;
      out.push(p);
      return;
    }
    const width = p.texture.width * p.scaleX * sx;
    const cap = slices[0].width * p.scaleX * sy;
    const cos = Math.cos(p.rotation), sin = Math.sin(p.rotation);
    let left = -p.anchorX * width;
    for (let i = 0; i < slices.length; i++) {
      const texture = slices[i], span = i === 1 ? width - 2 * cap : cap;
      const piece = this.pieces[this.used] ?? (this.pieces[this.used] = new Particle(texture));
      this.used++;
      piece.texture = texture;
      piece.anchorX = 0; piece.anchorY = p.anchorY;
      piece.x = x + left * cos; piece.y = y + left * sin;
      piece.scaleX = span / texture.width; piece.scaleY = p.scaleY * sy;
      piece.rotation = p.rotation;
      piece.color = p.color;
      out.push(piece);
      left += span;
    }
  }

  destroy() {
    for (const slices of this.slices.values()) for (const texture of slices) texture.destroy();
  }
}
