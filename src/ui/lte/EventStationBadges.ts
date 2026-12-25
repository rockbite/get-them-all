import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { Container } from 'pixi.js';
import type { World } from '../../game/World';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { HudKit } from '../HudKit';
import { TutorialFinger } from '../TutorialFinger';
import { alertFloat, upgradeAlert } from '../hud/doorDockArt';

export class EventStationBadges {
  readonly root = new Container({ eventMode: 'none' });
  private readonly badges;
  private readonly wakeFinger: TutorialFinger;
  private height = 0;
  private elapsed = 0;
  /** The upgrade alerts' float clock; it wraps on a whole number of floats so they never jump. */
  private floating = 0;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  markers?: GameMarkerManager;
  constructor(
    private readonly world: Pick<World, 'stationScreenBounds' | 'stationScreenPosition'>,
    private readonly economy: EventEconomy,
    kit: HudKit
  ) {
    this.badges = economy.model.stations.map(() => {
      const root = this.root.addChild(new Container());
      const sleep = root.addChild(new Container({ label: 'Send station' }));
      sleep.position.set(-4, -26);
      const letters = [10, 14, 18].map((size, i) => kit.label(sleep, 'Z', -13 + i * 8, 4 - i * 6, size, 0x423a48, true, .5));
      const arrow = upgradeAlert(kit, root, 22, -8);
      const openCard = kit.icon(root, 'arrow-up', arrow.x, arrow.y, 14, 0x756658);
      return { root, sleep, letters, arrow, openCard };
    });
    this.wakeFinger = this.root.addChild(new TutorialFinger(kit));
  }
  update(dt: number, height: number, guideWake: boolean, top: number, bottom: number, covered = false) {
    this.elapsed = (this.elapsed + dt) % 12;
    this.floating = (this.floating + dt) % 3600;
    this.height = height;
    let pointed = false;
    for (const station of this.economy.model.stations) {
      const { root, sleep, letters, arrow, openCard } = this.badges[station.slot];
      const bounds = this.world.stationScreenBounds(station.slot);
      root.visible =
        !!bounds && bounds.max.x >= -1 && bounds.min.x <= 1 && bounds.max.y >= -1 && bounds.min.y <= 1;
      if (!bounds || !root.visible) continue;
      root.position.set(Math.min(355, (bounds.max.x + 1) * 195 + 4), ((1 - bounds.max.y) * height) / 2 - 4);
      const resting = this.economy.readyToWake(station.slot);
      const upgrade = !!this.markers?.state('event:station:'+station.slot).count;
      // Keep the station card reachable even when tapping the station itself sends it away.
      arrow.visible = upgrade;
      // The orange alert floats over its station; the gray card arrow in its place stays still.
      arrow.y = -8 - (upgrade ? alertFloat(this.floating, station.slot * .17) : 0);
      openCard.visible = !upgrade && resting;
      sleep.visible = resting;
      if (guideWake && (!covered || this.wakeFinger.visible) && !pointed && sleep.visible) {
        const center = this.world.stationScreenPosition(station.slot, .15);
        if (!center) continue;
        const x = (center.x + 1) * 195, y = (1 - center.y) * height / 2;
        if (x >= 0 && x <= 390 && y >= top + 150 && y < height - bottom) {
          this.wakeFinger.scale.x = x < 50 ? 1 : -1;
          this.wakeFinger.pointAt(x, y, dt);
          pointed = true;
        }
      }
      if (sleep.visible && !this.reducedMotion.matches) {
        for (let i = 0; i < letters.length; i++) {
          const wave = Math.sin(this.elapsed * Math.PI + station.slot - i * .7);
          letters[i].y = 4 - i * 6 - 2.5 * wave;
          letters[i].alpha = .85 + .15 * wave;
        }
      }
    }
    this.wakeFinger.visible = pointed;
  }
  at(x: number, y: number) {
    const px = (x + 0.5) * 390,
      py = (y + 0.5) * this.height;
    for (let slot = this.badges.length - 1; slot >= 0; slot--) {
      const { root, sleep, arrow, openCard } = this.badges[slot];
      if (!root.visible) continue;
      const dx = px - root.x, dy = py - root.y;
      if ((arrow.visible || openCard.visible) && Math.abs(dx - arrow.x) <= 12 && Math.abs(dy - arrow.y) <= 12)
        return { slot, upgrade: true };
      if (sleep.visible && Math.abs(dx - sleep.x + 5) <= 17 && Math.abs(dy - sleep.y + 3) <= 19) return { slot, upgrade: false };
    }
  }
  origin(slot: number) {
    return this.badges[slot].root.position;
  }
}
