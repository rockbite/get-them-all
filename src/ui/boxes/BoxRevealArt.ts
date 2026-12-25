import { BlurFilter, Container } from 'pixi.js';
import type { HudKit } from '../HudKit';
import { sparkle } from './OfferDetail';

/*
 * Figma "Box reveal · Lavender to Aqua" (1054:104875): the Pixi layer over the carton and its backdrop. Positions are
 * in Figma's 390 × 844 frame.
 */

/** Sparkle centre x and y, size and opacity. */
type Twinkle = readonly [x: number, y: number, size: number, alpha: number];
// The backdrop's six twinkles, in every state.
const backdrop: readonly Twinkle[] = [[59, 110.5, 18, 1], [332, 158.5, 14, 1], [42.5, 496, 11, .95], [356.5, 549, 17, 1],
  [306, 191, 10, .95], [119, 248, 10, .9]];
// Around the card that rose from the carton, while it waits to be collected.
const rising: readonly Twinkle[] = [[103, 193, 14, .9], [285.5, 219.5, 11, .8], [297, 347, 14, .85], [93, 335, 10, .75]];
// Around the received cards, whose row spans y 330 to 486 in Figma.
const received: readonly Twinkle[] = [[37, 307, 14, .9], [351.5, 323.5, 11, .85], [189, 291, 10, .8], [359, 493, 14, .85],
  [27, 479, 10, .75]];
const rowTop = 330, rowBottom = 486;

// Shared by every title; made on first use, since a filter needs the browser.
let blur: BlurFilter | undefined;

/** A white Black title with Figma's soft #1F1A40 shadow at 35%, two units down, centred on (x, y). */
export function revealTitle(kit: HudKit, parent: Container, text: string, x: number, y: number, size = 30, maxWidth = 358) {
  const title = parent.addChild(new Container());
  title.position.set(x, y);
  const shadow = kit.label(title, text, 0, 2, size, 0x1f1a40, 'black', .5);
  shadow.alpha = .35;
  shadow.filters = [blur ??= new BlurFilter({ strength: 1.5, quality: 2 })];
  kit.label(title, text, 0, 0, size, 0xffffff, 'black', .5);
  title.scale.set(Math.min(1, maxWidth / Math.max(1, shadow.width)));
  return title;
}

function draw(kit: HudKit, parent: Container, twinkles: readonly Twinkle[], y: (figmaY: number) => number) {
  for (const [x, figmaY, size, alpha] of twinkles) {
    const before = parent.children.length;
    sparkle(kit, parent, x, y(figmaY), size);
    for (const star of parent.children.slice(before)) star.alpha = alpha;
  }
}

/** Figma's y, kept the same distance from the view's middle, where the carton and the light stay on every screen. */
const fromMiddle = (viewHeight: number) => (figmaY: number) => viewHeight / 2 + figmaY - 844 / 2;

/** The backdrop's twinkles. */
export function backdropTwinkles(kit: HudKit, parent: Container, viewHeight: number) {
  draw(kit, parent, backdrop, fromMiddle(viewHeight));
}

/**
 * The twinkles around the risen card, on a layer of their own that outlives the screen's redraws: they fade in once
 * the card has landed and fade out when it is collected, instead of appearing and vanishing with each tap.
 */
export class RisingTwinkles {
  readonly root = new Container({ eventMode: 'none', alpha: 0 });
  private height = 0;
  constructor(private readonly kit: HudKit) {}
  update(dt: number, viewHeight: number, shown: boolean, reduced: boolean) {
    if (viewHeight !== this.height) {
      this.height = viewHeight;
      for (const child of this.root.removeChildren()) child.destroy({ children: true });
      draw(this.kit, this.root, rising, fromMiddle(viewHeight));
    }
    const target = shown ? 1 : 0;
    // A quarter of a second to appear, an eighth to leave.
    this.root.alpha = reduced ? target : target > this.root.alpha
      ? Math.min(1, this.root.alpha + dt / .25) : Math.max(0, this.root.alpha - dt / .125);
    this.root.visible = this.root.alpha > 0;
  }
  hide() { this.root.alpha = 0; this.root.visible = false; }
}

/** The twinkles around the received cards: those above the row's middle follow its top, the rest its bottom. */
export function receivedTwinkles(kit: HudKit, parent: Container, top: number, bottom: number) {
  draw(kit, parent, received, y => y < (rowTop + rowBottom) / 2 ? top + y - rowTop : bottom + y - rowBottom);
}
