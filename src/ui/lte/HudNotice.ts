import { Container } from 'pixi.js';
import { localeRevision, t } from '../../localization';
import type { Award } from '../../lte/contract/awards';
import { HudKit, ink } from '../HudKit';
import { rewardItemView } from './rewardItemView';

export class HudNotice {
  readonly root = new Container();
  private readonly text;
  private readonly awards: Award[] = [];
  private active?: Award;
  private locale = -1;
  private remaining = 0;

  constructor(kit: HudKit) {
    kit.panel(this.root, 'panel', 45, 0, 300, 32);
    this.text = kit.label(this.root, '', 195, 15, 13, ink, true, 0.5);
    this.root.visible = false;
    this.root.eventMode = 'none';
  }

  enqueue(awards: readonly Award[]) {
    this.awards.push(...awards);
  }

  update(dt: number, y: number) {
    this.root.y = y;
    this.remaining -= dt;
    if (this.remaining > 0 && this.locale === localeRevision()) return;
    if (this.remaining <= 0) {
      this.active = this.awards.shift();
      this.root.visible = !!this.active;
      if (this.active) this.remaining = 3;
    }
    if (!this.active) return;
    this.locale = localeRevision();
    this.text.text = t('Prize delivered: {items}', {
      items: this.active.items.map(item => rewardItemView(item).label).join(', '),
    });
    this.text.scale.set(Math.min(1, 282 / Math.max(1, this.text.getLocalBounds().width)));
  }
}
