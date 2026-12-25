import { OrthographicCamera, Scene, SRGBColorSpace, TSL, Vector2, type Node, type WebGPURenderer } from 'three/webgpu';

/*
 * Figma "Box reveal · Lavender to Aqua" (1054:104875): aqua under a lavender wash, then a warm light pool, 18 soft rays
 * and a white glow on one centre, the group at 74%. It is drawn here, per pixel, in Figma's 390 × 844 design units:
 * no texture, so it stays sharp on every screen and costs one full-screen pass.
 */
const aqua = 0x8fece3, lavender = 0x9b7fcd, pool = 0xfff0c8;
const lightBelowMiddle = 434 - 844 / 2;
// Figma's sRGB values as they are: a three Color would convert them to linear light.
const rgb = (hex: number) => TSL.vec3((hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255);

/** Figma's linear stops between (offset, alpha) pairs, from t 0 at the centre to 1 at the edge. */
function stops(t: Node<'float'>, points: readonly (readonly [number, number])[]) {
  let alpha: Node<'float'> = TSL.float(points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const [from, a] = points[i - 1], [to, b] = points[i];
    alpha = t.greaterThan(from).select(TSL.mix(a, b, t.sub(from).div(to - from).clamp()), alpha);
  }
  return t.greaterThanEqual(1).select(TSL.float(0), alpha);
}

export class BoxBackdrop {
  /** The light's centre in device pixels from the top left, the pixels in one design unit and the screen height. */
  private readonly centre = TSL.uniform(new Vector2(195, 434));
  private readonly unit = TSL.uniform(1);
  private readonly height = TSL.uniform(844);
  readonly node: Node;
  private scene?: Scene;
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10);

  constructor() {
    const pixel = TSL.screenCoordinate.xy;
    // The wash: #9B7FCD at 93% fading to 22.9% of that by the bottom edge (Figma's 0.771 gradient span), over aqua.
    const wash = TSL.float(1).sub(pixel.y.div(this.height).mul(.771)).mul(.93).clamp();
    const base = TSL.mix(rgb(aqua), rgb(lavender), wash);

    const offset = pixel.sub(this.centre).div(this.unit), distance = offset.length();
    // Light pool: a 508-unit #FFF0C8 radial at 81%. Rays: 18 wedges of 9°, 20° apart from the right, under a 760-unit
    // white radial at 55%. Glow: a 300-unit white radial at 60%. Each is composited over the last, as in Figma's group.
    const poolAlpha = stops(distance.div(254), [[0, .9], [.5, .5], [1, 0]]).mul(.81);
    const turn = TSL.atan(offset.y, offset.x).div(Math.PI * 2 / 18).fract();
    const inside = TSL.min(turn, TSL.float(.45).sub(turn)).mul(Math.PI * 2 / 18).mul(distance).mul(this.unit);
    const rayAlpha = stops(distance.div(380), [[0, .49], [.45, .1], [1, 0]]).mul(.55).mul(inside.add(.5).clamp());
    const glowAlpha = TSL.float(1).sub(distance.div(150)).clamp().mul(.6);
    let colour: Node<'vec3'> = rgb(pool).mul(poolAlpha);
    let alpha: Node<'float'> = poolAlpha;
    for (const layer of [rayAlpha, glowAlpha]) {
      colour = TSL.vec3(1, 1, 1).mul(layer).add(colour.mul(TSL.float(1).sub(layer)));
      alpha = layer.add(alpha.mul(TSL.float(1).sub(layer)));
    }
    const group = .74;
    const srgb = base.mul(TSL.float(1).sub(alpha.mul(group))).add(colour.mul(group));
    // Figma blends in sRGB. The renderer works in linear light and writes sRGB.
    this.node = TSL.sRGBTransferEOTF(srgb);
  }

  /**
   * Fit a canvas of `width` × `height` device pixels. The HUD spans 390 units across, and the carton's camera keeps the
   * screen's centre on the same spot of the box, so Figma's light, 12 units below its frame's middle, follows it there.
   */
  resize(width: number, height: number) {
    const unit = width / 390;
    this.centre.value.set(width / 2, height / 2 + lightBelowMiddle * unit);
    this.unit.value = unit;
    this.height.value = height;
  }

  /** Draw the backdrop alone, for screens without the carton. */
  render(renderer: WebGPURenderer) {
    this.resize(renderer.domElement.width, renderer.domElement.height);
    const scene = this.scene ??= Object.assign(new Scene(), { backgroundNode: this.node });
    const colorSpace = renderer.outputColorSpace;
    try {
      renderer.outputColorSpace = SRGBColorSpace;
      renderer.render(scene, this.camera);
    } finally {
      renderer.outputColorSpace = colorSpace;
    }
  }

  dispose() {
    this.scene?.clear();
    this.scene = undefined;
  }
}
