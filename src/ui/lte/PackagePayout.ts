import { Container, type Sprite } from 'pixi.js';
import type { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { HudKit, placeInline } from '../HudKit';
import { RingFlyout } from '../RingFlyout';

/** The amount stays readable at the retreat point while the circles fly to the wallet. */
export class PackagePayout {
  readonly root = new Container({ label: 'Strike payout', eventMode: 'none' });
  private readonly tag = this.root.addChild(new Container({ visible: false }));
  private readonly plate;
  private readonly icon;
  private readonly amount;
  private readonly flight;
  private age = 0;
  private originY = 0;
  private height = 0;
  private top = 0;
  private bottom = 0;

  constructor(kit: HudKit, target: Sprite) {
    this.plate = kit.panel(this.tag, 'panel', -60, -25, 120, 50);
    this.icon = kit.icon(this.tag, 'ring', 0, 0, 27);
    this.amount = kit.label(this.tag, '', 0, 0, 22, undefined, true);
    this.flight = new RingFlyout(kit, target);
    this.root.addChild(this.flight.root);
  }
  show(rings: BigNumber, screenX: number, screenY: number) {
    this.age = 0;
    this.amount.text = '+' + formatRings(rings);
    const w = placeInline([this.icon, this.amount], 0, -1, 6, .5) + 30;
    this.plate.width = w;
    this.plate.x = -w / 2;
    this.originY = Math.max(this.top + 145, Math.min(this.height - this.bottom - 188, screenY * this.height));
    this.tag.position.set(Math.max(w / 2 + 8, Math.min(382 - w / 2, screenX * 390)), this.originY);
    this.tag.visible = true;
    this.tag.alpha = 1;
    this.flight.play(this.icon, rings);
  }
  update(dt: number, h: number, top: number, bottom: number) {
    this.height = h; this.top = top; this.bottom = bottom;
    this.flight.update(dt);
    if (!this.tag.visible) return;
    this.age += dt;
    this.tag.y = this.originY - 12 * Math.min(1, this.age);
    this.tag.alpha = Math.max(0, Math.min(1, (1.85 - this.age) / .28));
    this.tag.visible = this.age < 1.85;
  }
}
