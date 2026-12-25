import { eventResource, playResourceSound } from '../../audio/ResourceSound';
import { t } from '../../localization';
import type { EventDockLayout } from './eventDockLayout';
import { Container, Point } from 'pixi.js';
import { formatRings } from '../../game-data/formatAmount';
import type { EventReward } from '../../lte/economy/EventReadModel';
import { HudKit } from '../HudKit';
import { RewardFlight } from '../rewards/RewardFlight';
import { ringIcons } from '../RingFlyout';
import { rewardPresented } from '../rewards/rewardPresented';

export function rewardIcon(kind: EventReward['kind']) {
  if (kind === 'event-rings') return 'ring';
  if (kind === 'blue-cash') return 'cash-blue';
  if (kind === 'gems') return 'gem';
  return 'manager-cards';
}

export class EventStarFlights {
  readonly root = new Container({ eventMode: 'none' });
  private readonly icons: { flight: RewardFlight; target: ReturnType<typeof rewardIcon> | 'station-card' }[];
  private readonly destination = new Point();
  private readonly zero = new Point();
  private readonly labels;
  constructor(private readonly kit: HudKit, private readonly walletIcon: (icon: 'ring' | 'cash-blue' | 'gem') => Container) {
    this.icons = Array.from({ length: 64 }, () => {
      const sprite = kit.icon(this.root, 'ring', 0, 0, 18);
      return { flight: new RewardFlight(sprite), target: 'ring' };
    });
    this.labels = Array.from({ length: 5 }, () => {
      const label = kit.label(this.root, '', 0, 0, 14, 0x413023, true, 0.5);
      label.visible = false;
      return { label, age: 2, x: 0, y: 0 };
    });
  }
  play(rewards: EventReward[], x: number, y: number, name: (r: EventReward) => string) {
    rewards.forEach((r, index) => {
      const icon = rewardIcon(r.kind);
      if (index < 5) {
        const tag = this.labels[index];
        tag.label.text =
          index === 4 ? t('+{count} more', { count: rewards.length - 4 }) : '+' + formatRings(r.amount) + ' ' + name(r);
        tag.x = x;
        tag.y = y - 17 * index;
        tag.age = -0.12 * index;
      }
      const count = ringIcons(r.amount);
      if (!count) return;
      const resource = eventResource(r.kind);
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
        if (rewardPresented(this.root)) playResourceSound(resource, 'collect');
        return;
      }
      for (let i = 0; i < count; i++) {
        const slot = this.icons.find(item => !item.flight.active);
        if (!slot) break;
        const sprite = slot.flight.sprite;
        this.kit.setIcon(sprite, icon, 18);
        sprite.tint = 0xffffff;
        slot.target = r.kind === 'station-card' ? 'station-card' : icon;
        slot.flight.start(x, y, i, count, sprite.scale.x, icon === 'ring', index * .11, resource);
      }
    });
  }
  update(dt: number, dock: EventDockLayout) {
    for (const { flight, target } of this.icons) {
      if (!flight.active) continue;
      if (target === 'station-card') flight.update(dt, dock.stationX, dock.stationY);
      else if (target === 'manager-cards') flight.update(dt, dock.managerX, dock.managerY);
      else {
        this.root.toLocal(this.zero, this.walletIcon(target), this.destination);
        flight.update(dt, this.destination.x, this.destination.y);
      }
    }
    for (const t of this.labels) {
      if (t.age >= 1.3) continue;
      t.age += dt;
      t.label.visible = t.age >= 0 && t.age < 1.3;
      t.label.position.set(t.x, t.y - (26 * t.age) / 1.3);
      t.label.alpha = Math.min(1, (1.3 - t.age) * 3);
    }
  }
}
