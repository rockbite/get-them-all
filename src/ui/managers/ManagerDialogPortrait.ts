import type { Sprite } from 'pixi.js';
import { rightToLeft } from '../../localization/direction';

export function fitDialogPortrait(portrait: Sprite, live: boolean) {
  portrait.width = 68;
  portrait.height = live ? 90 : 68;
  // At 1×, the live Conductor silhouette sat 8 px below the authored portrait.
  // Offset the live capture, leaving the baked art at its authored origin.
  portrait.y = live ? 99 : 107;
}

export function placeDialogPortrait(portrait: Sprite, center: number, live = false) {
  portrait.anchor.set(.5);
  portrait.position.set(center + (rightToLeft() ? -1 : 1), 107);
  fitDialogPortrait(portrait, live);
}
