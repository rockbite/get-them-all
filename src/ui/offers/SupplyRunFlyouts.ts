import { Container, Point } from 'pixi.js';
import { playResourceSound } from '../../audio/ResourceSound';
import type { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { HudKit, ink } from '../HudKit';
import { RewardFlight } from '../rewards/RewardFlight';
import { ringIcons } from '../RingFlyout';

const icons = { gems: 'gem', cash: 'cash' } as const;
type Kind = keyof typeof icons;
export type SupplyRunTargets = Record<Kind, Container>;
type Payout = { target: Container; flights: RewardFlight[]; tag: Container; hold: number };

export class SupplyRunFlyouts {
  readonly root = new Container({ label: 'Supply Run flyouts', eventMode: 'none' });
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly payouts: Payout[] = [];
  private readonly point = new Point();
  private readonly zero = new Point();

  constructor(private readonly kit: HudKit, private readonly targets: SupplyRunTargets) {}

  play(kind: Kind, amount: BigNumber, source?: Container) {
    const count = ringIcons(amount);
    if (!count) return;
    const target = this.targets[kind];
    this.root.toLocal(this.zero, source ?? target, this.point);
    const flights: RewardFlight[] = [];
    if (this.reduced.matches) playResourceSound(kind, 'collect');
    else for (let i = 0; i < count; i++) {
      const sprite = this.kit.icon(this.root, icons[kind], 0, 0, 21, 0xffffff);
      const flight = new RewardFlight(sprite);
      flight.start(this.point.x, this.point.y, i, count, sprite.scale.x, false, 0, kind);
      flights.push(flight);
    }

    // An arrival label keeps the quantity readable even when the offer covers the destination.
    const tag = this.root.addChild(new Container({ label: 'supply-arrival-' + kind }));
    const text = this.kit.label(tag, '+' + formatRings(amount), 8, 0, 14, ink, true, .5);
    const w = Math.min(116, text.width + 36);
    text.scale.set(Math.min(1, (w - 30) / Math.max(1, text.width)));
    const plate = this.kit.panel(tag, 'panel', -w / 2, -16, w, 32);
    tag.setChildIndex(plate, 0);
    this.kit.icon(tag, icons[kind], -w / 2 + 14, 0, 18, 0xffffff);
    tag.visible = !flights.length;
    this.payouts.push({ target, flights, tag, hold: .8 });
  }

  update(dt: number) {
    for (let i = this.payouts.length - 1; i >= 0; i--) {
      const payout = this.payouts[i];
      this.root.toLocal(this.zero, payout.target, this.point);
      for (let j = payout.flights.length - 1; j >= 0; j--) {
        const flight = payout.flights[j];
        if (flight.update(dt, this.point.x, this.point.y)) {
          flight.sprite.destroy();
          payout.flights.splice(j, 1);
          payout.tag.visible = true;
        }
      }
      if (!payout.tag.visible) continue;
      const half = payout.tag.width / 2;
      payout.tag.position.set(Math.max(half, Math.min(390 - half, this.point.x)), this.point.y + 23);
      if (payout.flights.length) continue;
      payout.hold -= dt;
      payout.tag.alpha = Math.min(1, Math.max(0, payout.hold / .18));
      if (payout.hold <= 0) {
        payout.tag.destroy({ children: true });
        this.payouts.splice(i, 1);
      }
    }
  }
}
