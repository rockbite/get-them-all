import type { SwordTarget } from '../../lte/contract/swordHolder';
import { localeRevision } from '../../localization';
import { ShopScroll } from '../boxes/ShopScroll';
import { HudInput } from '../HudInput';
import type { HudKit } from '../HudKit';
import { eventStandingCard, standingHeight } from './eventStandingCard';

export class SwordTargetList {
  private rows: { slot: number; card: ReturnType<typeof eventStandingCard>; input: HudInput }[] = [];
  private key = '';
  private scale = 0;
  private readonly scroll = new ShopScroll(
    0,
    true,
    (offset, height) => {
      for (const { card } of this.rows)
        card.node.renderable = card.node.y + standingHeight > offset && card.node.y < offset + height;
    },
    316
  );
  readonly root = this.scroll.root;
  constructor(private kit: HudKit, private choose: (slot: number) => void) {
    this.root.x = 12;
    this.root.visible = false;
  }
  set(targets: SwordTarget[], selected: number | undefined) {
    const key = JSON.stringify([localeRevision(), targets]);
    if (key !== this.key) {
      this.key = key;
      this.clearRows();
      for (const who of targets) {
        const card = eventStandingCard(this.kit, who, 316, false);
        card.node.y = this.rows.length * standingHeight;
        this.scroll.content.addChild(card.node);
        const input = new HudInput(card.node);
        input.set(
          'target-' + who.slot,
          { x: 9, y: 1, width: 291, height: 48 },
          {
            label: '#' + who.place + ' ' + who.displayName,
            activate: () => this.choose(who.slot),
            focus: () => this.scroll.reveal(card.node.y, standingHeight),
          }
        );
        this.rows.push({ slot: who.slot, card, input });
      }
      this.scroll.extendContent(this.rows.length * standingHeight);
    }
    for (const row of this.rows) row.card.select(row.slot === selected);
  }
  reset() {
    this.scroll.scrollTo(0);
  }
  update(dt: number, scale: number) {
    if (this.scale !== scale) {
      this.scale = scale;
      this.scroll.layout(65, 262, scale, this.rows.length * standingHeight);
    }
    this.scroll.update(dt);
  }
  private clearRows() {
    for (const { card, input } of this.rows) {
      input.destroy();
      card.node.destroy({ children: true });
    }
    this.rows = [];
  }
  destroy() {
    this.clearRows();
    this.root.destroy({ children: true });
  }
}
