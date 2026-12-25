import { Container, NineSliceSprite, Sprite } from 'pixi.js';
import type { HudKit } from '../HudKit';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';

/**
 * Figma "HUD/Door dock" (13:112) and "HUD/Door slot" (13:113), in HUD units.
 * The dock is a 370 × 68 cream plate 20 above the bottom edge. Each slot is a 58 × 58 cream plate,
 * 75 apart from the first at 6 inside the dock, with its part icon, a ring price pill and an upgrade alert.
 */
export const doorDock = {
  left: 10,
  width: 370,
  height: 68,
  /** From the dock's bottom edge to the bottom of the view, safe area excluded. The HUD passes its 2-unit margin. */
  bottomGap: 18,
  slot: 58,
  pitch: 75,
  inset: 6,
} as const;

/** Centre of the dock slot at `index`, in HUD units. */
export const doorSlotX = (index: number) => doorDock.left + doorDock.inset + doorDock.slot / 2 + doorDock.pitch * index;
/** The dock's painted top edge, from the view height and the bottom inset the dock receives. */
export const doorDockTop = (height: number, bottomInset: number) => height - bottomInset - doorDock.bottomGap - doorDock.height;
/** The dock's centre line, where the dock roots sit. */
export const doorDockCenter = (height: number, bottomInset: number) => doorDockTop(height, bottomInset) + doorDock.height / 2;

// tile-plain is the baked 48 × 48 #fdf3e8 tile with a 12 corner and its soft shadow (tools/bake-hud-tiles.mjs).
// It is 62 × 63: the face starts at (7, 5) and the shadow takes 7 right and 10 below.
const plainPad = { left: 7, top: 5, right: 7, bottom: 10 };
const corner = 12;

/** A cream plate (Figma "Face", #fdf3e8, radius 12, soft drop shadow) whose face covers (x, y, width, height). */
export function creamPlate(kit: HudKit, parent: Container, x: number, y: number, width: number, height: number) {
  const plate = new NineSliceSprite({
    texture: kit.texture('tile-plain'),
    leftWidth: plainPad.left + corner, topHeight: plainPad.top + corner,
    rightWidth: plainPad.right + corner, bottomHeight: plainPad.bottom + corner,
    width: width + plainPad.left + plainPad.right, height: height + plainPad.top + plainPad.bottom,
  });
  plate.eventMode = 'none';
  plate.position.set(x - plainPad.left, y - plainPad.top);
  parent.addChild(plate);
  return plate;
}

// alert-upgrade is the baked 18 × 18 "HUD widget/Alert/Type=Upgrade" with 3 left and 2 above for its shadow.
const alertFace = 18, alertPad = { left: 3, top: 2 };

// Upgrade alerts over stations on the map bob gently; the HUD's alerts stay still.
const floatRise = 2.5, floatPeriod = 1.8;
// Node tests load this module without a window.
const reducedMotion = typeof window === 'undefined' ? undefined : window.matchMedia('(prefers-reduced-motion: reduce)');

/**
 * How far above its resting place a map station's upgrade alert sits `seconds` into its float: a cosine wave from
 * rest to `floatRise` units up and back, slowing into each end. `phase` (0..1) staggers neighbouring stations.
 * Zero for players who reduce motion.
 */
export function alertFloat(seconds: number, phase = 0) {
  if (reducedMotion?.matches) return 0;
  return floatRise / 2 * (1 - Math.cos(2 * Math.PI * (seconds / floatPeriod + phase)));
}

/** The red upgrade alert, the Action alert's plate with an arrow, centred on (x, y). `size` across; 18 matches the Action alert. */
export function upgradeAlert(kit: HudKit, parent: Container, x: number, y: number, size = alertFace): Container {
  const node = new Container();
  node.eventMode = 'none';
  const scale = size / alertFace;
  const plate = node.addChild(new Sprite(kit.texture('alert-upgrade')));
  plate.position.set(-alertPad.left - alertFace / 2, -alertPad.top - alertFace / 2);
  node.scale.set(scale);
  node.position.set(x, y);
  parent.addChild(node);
  return node;
}

/** Binds the upgrade alert to a marker provider for the lifetime of its target. */
export function registerUpgradeAlert(markers: GameMarkerManager, id: string, kit: HudKit, target: Container,
  x: number, y: number, size = alertFace) {
  const alert = upgradeAlert(kit, target, x, y, size);
  const unbind = markers.subscribe(id, count => { alert.visible = count > 0; });
  target.once('destroyed', unbind);
  alert.once('destroyed', () => {
    target.off('destroyed', unbind);
    unbind();
  });
  return alert;
}
