import { localeRevision, t } from '../localization';
import { Container } from 'pixi.js';
import { HudInput } from './HudInput';
import type { HudKit } from './HudKit';
import { HudTile, tileSize } from './hud/HudTile';

/**
 * HUD tile "No Ads": the Remove Ad Breaks offer in the left column's top band. An offer tile with the
 * no-ads art (Art/no-ads, 37 at (6, 3)) and its name in a pill under it.
 */
export class AdOfferHud {
  readonly root = new Container({label: 'Remove ad breaks'});
  private readonly tile: HudTile;
  private readonly passInput: HudInput;
  private language = -1;

  constructor(kit: HudKit, private readonly openPass: (source: Container) => void) {
    this.tile = new HudTile(kit, 'offer', { alias: 'no-ads', extent: 37, x: 24.5, y: 21.5 });
    this.root.addChild(this.tile.root);
    this.passInput = new HudInput(this.root);
    this.root.visible = false;
  }

  get height() { return this.tile.height; }

  update(enabled: boolean, pass: boolean) {
    this.root.interactiveChildren = enabled;
    if (this.language !== localeRevision() || pass !== this.root.visible) {
      this.language = localeRevision();
      this.root.visible = pass;
      this.tile.setName(t('No Ads'));
      this.passInput.begin();
      if (pass) this.passInput.set('hud-remove-ad-breaks', {x: 0, y: 0, width: tileSize, height: this.tile.height}, {
        label: t('Remove ad breaks'), press: down => { this.tile.root.y = down ? 2 : 0; }, activate: this.openPass,
      });
      this.passInput.end();
    }
  }

  destroy() { this.passInput.destroy(); }
}
