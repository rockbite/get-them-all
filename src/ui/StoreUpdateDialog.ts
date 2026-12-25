import { Container, Graphics, Rectangle } from 'pixi.js';
import { currentLocale, t } from '../localization';
import { storeUrl, type StorePlatform } from '../platform/client-status/storeUpdate';
import { type HudKit, ink } from './HudKit';
import { twoLines } from './twoLines';

/** The splash owns the only canvas. There is no game scene, dismiss action or running sound mixer yet. */
export class StoreUpdateDialog {
  readonly root = new Container();
  readonly title = t('Update required');
  readonly action = t('Update now');

  constructor(kit: HudKit, platform: StorePlatform, render: () => void) {
    const face = this.root;
    face.pivot.set(166, 146);
    kit.panel(face, 'panel', 0, 0, 332, 292);
    const title = kit.label(face, this.title, 166, 36, 25, ink, 'black', .5);
    title.scale.set(Math.min(1, 284 / title.width));
    face.addChild(updateIcon()).position.set(166, 107);
    const store = platform === 'android' ? 'Google Play' : 'App Store';
    const name = platform === 'ios' && currentLocale() === 'en' ? 'the App Store' : store;
    const message = t('Get the latest version from {store} to keep playing.', { store: name.replaceAll(' ', '\u00a0') });
    const lines = twoLines(message).split('\n');
    const labels = lines.map((line, index) =>
      kit.label(face, line, 166, 184 + (index - (lines.length - 1) / 2) * 21, 17, ink, false, .5));
    const scale = Math.min(1, 282 / Math.max(...labels.map(label => label.width)));
    for (const label of labels) label.scale.set(scale);
    const button = kit.finishButton(face, this.action, 22, 219, 288, 49, 20);
    const hit = face.addChild(new Container({ eventMode: 'static', cursor: 'pointer',
      hitArea: new Rectangle(22, 219, 288, 49) }));
    const press = (down: boolean) => { button.press(down); render(); };
    const release = () => press(false);
    hit.on('pointerdown', () => press(true)).on('pointerup', release)
      .on('pointerupoutside', release).on('pointercancel', release)
      .on('pointertap', () => window.location.assign(storeUrl[platform]));
  }

  layout(width: number, height: number) {
    this.root.scale.set(Math.min(width / 390, height / 320, 1.4));
    this.root.position.set(width / 2, height / 2);
  }
}

// Draw at the splash canvas resolution, including the arrow and tray. Small HUD glyphs blur at this scale.
function updateIcon() {
  const art = new Graphics();
  art.ellipse(0, 42, 34, 4).fill({ color: 0x935426, alpha: .14 });
  art.roundRect(-39, -36, 78, 78, 23).fill(0xcd5912);
  art.roundRect(-39, -40, 78, 78, 23).fill(0xff8420);
  art.roundRect(-37, -38, 74, 73, 21).stroke({ width: 2, color: 0xffab54 });
  art.moveTo(-31, -21).quadraticCurveTo(-28, -32, -16, -32)
    .stroke({ width: 3, color: 0xffc980, cap: 'round' });
  for (const offset of [2, 0]) {
    const color = offset ? 0xd95e0b : 0xfffbee;
    art.moveTo(0, -21 + offset).lineTo(0, 6 + offset)
      .moveTo(-13, -5 + offset).lineTo(0, 8 + offset).lineTo(13, -5 + offset)
      .stroke({ width: 9, color, cap: 'round', join: 'round' });
    art.moveTo(-21, 11 + offset).lineTo(-21, 15 + offset).quadraticCurveTo(-21, 21 + offset, -15, 21 + offset)
      .lineTo(15, 21 + offset).quadraticCurveTo(21, 21 + offset, 21, 15 + offset).lineTo(21, 11 + offset)
      .stroke({ width: 6, color, cap: 'round' });
  }
  for (const [x, y, r] of [[-55, 10, 8], [54, -19, 10], [62, 0, 4]]) {
    art.moveTo(x, y - r).quadraticCurveTo(x + 1, y - 1, x + r, y)
      .quadraticCurveTo(x + 1, y + 1, x, y + r).quadraticCurveTo(x - 1, y + 1, x - r, y)
      .quadraticCurveTo(x - 1, y - 1, x, y - r).fill(0xffae36);
  }
  return art;
}
