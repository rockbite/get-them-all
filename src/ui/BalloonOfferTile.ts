import { Container, Graphics, type Sprite } from 'pixi.js';
import { localeRevision, t } from '../localization';
import { HudKit, placeInline } from './HudKit';
import { tileSize } from './hud/HudTile';

// Figma "T:balloon" in "Campaign HUD · Reference layout" (1108:10079): a 114 × 62 violet-to-pink capsule with a warm
// inner highlight and a soft shadow, no rim. The balloon overhangs its left end, the reward method sits in a cream
// circle over its top-right corner and the timer is the tiles' 48 × 14 status pill under the balloon.
// Units are HUD units around the capsule's centre.
const capsule = { width: 114, height: 62 };
const left = -capsule.width / 2, top = -capsule.height / 2;
/** The art's extent around the capsule's centre, including the balloon, the reward bubble and the timer pill. */
export const balloonTileBounds = { left: -59, top: -35, right: 61, bottom: 38 };
/** Where the capsule's left edge sits from the tile's centre. */
export const balloonTileCapsuleLeft = left;
/** From the top of the art down to the capsule's centre. */
export const balloonTileDrop = -balloonTileBounds.top;
/**
 * The reward: Figma's 22-unit ring at (39, 31) of the art and the amount in white Asap Black 20 beside it.
 * The ring is drawn 15% smaller with its right edge kept, so it clears the balloon and the amount stays put.
 */
const figmaRing = 22, ringSize = figmaRing * .85;
const valueY = 7, ringLeft = -20 + figmaRing - ringSize, valueRoom = 52;

/**
 * The capsule plate: Figma's capsule (1179:99455) baked by tools/bake-hud-tiles.mjs as a nine-patch, its shadows in
 * this much room around the body.
 */
const platePad = { left: 8, top: 6, right: 9, bottom: 11 };

/** Figma's "FX/Sparkle": the HUD's white sparkle with its orange glow, centred on (x, y), `size` across. */
function sparkle(kit: HudKit, parent: Container, x: number, y: number, size: number) {
  return kit.icon(parent, 'offer-sparkle', x, y, size, 0xffffff);
}

// Read lazily: tests load this module without a browser window.
let reducedMotion: MediaQueryList | undefined;
const motionReduced = () => (reducedMotion ??= globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'))?.matches ?? false;
// Each sparkle breathes on its own beat; every few seconds the large one turns and flashes to catch the eye.
const twinklePeriod = 1.9, glintEvery = 3.6, glintLength = .5;

/** Capsule, live reward, reward method and timer together, so a press scales them as one. */
export function balloonOfferTile(kit: HudKit, face: Container) {
  // The violet-to-pink capsule with its warm inner highlight and both drop shadows, as Figma draws it.
  kit.panel(face, 'balloon-plate', left - platePad.left, top - platePad.top,
    capsule.width + platePad.left + platePad.right, capsule.height + platePad.top + platePad.bottom);
  // 20% under Figma's 56 units, centred on the capsule's height at its left end.
  const icon = kit.icon(face, 'balloon-capsule', -32, 0, 56 * .8, 0xffffff);
  const sparkles = [sparkle(kit, face, -47, -20, 18), sparkle(kit, face, -52.5, -6.5, 5.1), sparkle(kit, face, -6.5, -9.5, 7),
    sparkle(kit, face, 26.5, -23.5, 5)];
  // "HUD widget/Ad · Video": a 29-unit #faefe3 circle centred at (105.5, 14.5) of the art, with its soft 25% drop
  // shadow and white inner highlight.
  const badgePlate = face.addChild(new Graphics())
    .circle(46.5, -19, 15).fill({ color: 0x362e29, alpha: .12 })
    .circle(46.5, -19.8, 14.5).fill({ color: 0x362e29, alpha: .13 })
    .circle(46.5, -20.5, 14.5).fill(0xffffff)
    .circle(46.5, -20, 13.6).fill(0xfaefe3);
  const badge = kit.icon(face, 'boost-video', 46.5, -20.5, 20.9, 0xffffff);
  const ring = kit.icon(face, 'ring', 0, valueY, ringSize);
  // Figma's soft black drop shadow, 1 below the white value.
  const valueShadow = kit.label(face, '', 0, valueY, 20, 0x000000, 'black');
  valueShadow.alpha = .3;
  const value = kit.label(face, '', 0, valueY, 20, 0xffffff, 'black');
  // "HUD tile/Status pill · Timer": 48 × 14 under the balloon, its left edge on the capsule's.
  const status = face.addChild(new Container());
  status.position.set(left, top + 55);
  status.addChild(new Graphics()).roundRect(0, 0, tileSize, 14, 7).fill({ color: 0x352f2a, alpha: .78 });
  kit.icon(status, 'clock', 8, 7, 10, 0xffffff);
  const timer = kit.label(status, '', 29.5, 7, 10.4, 0xffffff, true, .5);
  let lastSeconds = -1, language = -1;
  const setCountdown = (remaining: number) => {
    const seconds = Math.max(0, Math.ceil(remaining));
    if (seconds === lastSeconds && language === localeRevision()) return;
    lastSeconds = seconds;
    language = localeRevision();
    timer.text = seconds < 60 ? t('{seconds}s', { seconds }) :
      t('{minutes}m {seconds}s', { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
    timer.scale.set(1);
    timer.scale.set(Math.min(1, 31 / Math.max(1, timer.width)));
  };
  const sparkleScale = sparkles.map(mark => mark.scale.x);
  let badgeAlias = 'boost-video', valueAlias = 'ring', clockTime = 0;
  return {
    icon: icon as Sprite,
    setValue(text: string, alias = 'ring') {
      if (alias !== valueAlias) {
        valueAlias = alias;
        kit.setIcon(ring, alias, ringSize);
      }
      value.text = valueShadow.text = text;
      // Room from the ring to the capsule's rounded right end.
      value.scale.set(1);
      const fit = Math.min(1, valueRoom / Math.max(1, value.width));
      value.scale.set(fit);
      valueShadow.scale.set(fit);
      // The ring's left edge stays put; the amount grows to the right.
      placeInline([ring, value], ringLeft, valueY, 0, 0);
      valueShadow.position.set(value.x, value.y + 1);
    },
    setRewardBadge(alias: string, tint: number, visible = true) {
      badge.visible = badgePlate.visible = visible;
      if (alias === badgeAlias) return;
      badgeAlias = alias;
      kit.setIcon(badge, alias, 20.9);
      badge.tint = tint;
    },
    setCountdown,
    /** Twinkle the sparkles. Cheap: transforms only, nothing is redrawn. */
    animate(dt: number) {
      if (motionReduced()) {
        if (clockTime) sparkles.forEach((mark, index) => { mark.scale.set(sparkleScale[index]); mark.rotation = 0; mark.alpha = 1; });
        clockTime = 0;
        return;
      }
      clockTime += dt;
      sparkles.forEach((mark, index) => {
        const wave = Math.sin((clockTime / twinklePeriod + index * .27) * Math.PI * 2);
        mark.scale.set(sparkleScale[index] * (.82 + .18 * wave));
        mark.alpha = .78 + .22 * wave;
        mark.rotation = 0;
      });
      // The large sparkle's glint: a quarter turn with a brief swell, then rest.
      const glint = clockTime % glintEvery;
      if (glint < glintLength) {
        const p = glint / glintLength, swell = Math.sin(p * Math.PI);
        const big = sparkles[0];
        big.rotation = p * Math.PI / 2;
        big.scale.set(sparkleScale[0] * (1 + .35 * swell));
        big.alpha = 1;
      }
    },
  };
}
