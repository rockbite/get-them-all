import { Container, Matrix, Sprite } from 'pixi.js';
import type { HudKit } from '../../HudKit';

/** Every painted object is an atlas sprite. This scene adds no vector or offscreen pass. */
export function storySprite(parent: Container, kit: HudKit, alias: string, width: number,
  x = 0, y = 0, anchorY = 1) {
  const sprite = new Sprite({ texture: kit.texture(alias), eventMode: 'none' });
  sprite.anchor.set(.5, anchorY);
  sprite.scale.set(width / sprite.texture.width);
  sprite.position.set(x, y);
  parent.addChild(sprite);
  return sprite;
}

const directionX = .765, directionY = -.644;

/** The illustrated railway moves beneath the persistent train during travel beats. */
export class TrainRailBed {
  readonly root = new Container({ label: 'Continuous railway', eventMode: 'none' });
  private readonly track: Sprite;
  private travel = 0;

  constructor(kit: HudKit) {
    this.track = storySprite(this.root, kit, 'train-track', 394, 194, 253, .5);
    this.update(0);
  }

  update(distance: number) {
    this.travel = distance;
    const phase = distance % 23;
    this.track.position.set(203 - directionX * phase, 247 - directionY * phase);
  }

  get distance() { return this.travel; }
}

export class TrainStoryScenery {
  readonly root = new Container({ label: 'Travel scenery', eventMode: 'none' });
  readonly bridge: Sprite;
  readonly span: Sprite;
  readonly tunnel: Sprite;
  readonly station: Sprite;
  private readonly switchBase = new Container({ label: 'Railway switch', eventMode: 'none' });
  private readonly switchArm = new Container({ eventMode: 'none' });

  constructor(kit: HudKit) {
    this.bridge = storySprite(this.root, kit, 'train-bridge', 380, 411, 242);
    this.span = storySprite(this.root, kit, 'train-bridge-span', 90, 433, 143, .5);
    // The span illustration is long and narrow. Widen across its rail axis while preserving
    // the gap length: R(-atan(.5)) * scale(1, 2.2) * R(atan(.5)).
    const spanScale = 90 / this.span.texture.width;
    this.span.setFromMatrix(new Matrix(1.24 * spanScale, .48 * spanScale,
      .48 * spanScale, 1.96 * spanScale, 433, 143));
    this.tunnel = storySprite(this.root, kit, 'train-tunnel', 175, 289, 174);
    this.station = storySprite(this.root, kit, 'train-station', 168, 287, 342);
    this.root.addChild(this.switchBase);
    const base = storySprite(this.switchBase, kit, 'city-map-stop', 28, 0, 0, .5);
    base.tint = 0xc2b3a2; base.scale.y *= .55;
    this.switchBase.addChild(this.switchArm);
    const arm = storySprite(this.switchArm, kit, 'line', 5, 0, 1);
    arm.height = 25; arm.tint = 0x62594f;
    const handle = storySprite(this.switchArm, kit, 'city-map-stop', 13, 0, -25, .5);
    handle.tint = 0xff8714;
  }

  place(route: number, bridgeFraction: number, stationPower: number, switchOpen: number, showSwitch = true) {
    this.placeStop(this.bridge, 1, route, 411, 242);
    this.placeStop(this.span, 1, route, 433, 143 - (1 - bridgeFraction) * 70);
    this.span.visible = bridgeFraction > 0 && this.span.alpha > 0;
    this.span.alpha *= Math.min(1, bridgeFraction * 3);
    this.placeStop(this.tunnel, 2, route, 289, 174);
    this.placeStop(this.station, 3, route, 287, 342);
    this.station.tint = stationPower > .45 ? 0xffffff : 0xb2a69b;
    this.switchBase.position.set(308 - route * 171, 228 + route * 108);
    this.switchBase.alpha = Math.max(0, 1 - route * 1.35);
    this.switchBase.visible = showSwitch && this.switchBase.alpha > 0;
    this.switchArm.rotation = -.6 + switchOpen * 1.2;
  }

  private placeStop(sprite: Sprite, stop: number, route: number, x: number, y: number) {
    const offset = stop - route;
    sprite.position.set(x + offset * 171, y - offset * 108);
    sprite.alpha = Math.max(0, 1 - Math.abs(offset) * 1.35);
    sprite.visible = sprite.alpha > 0;
  }
}

