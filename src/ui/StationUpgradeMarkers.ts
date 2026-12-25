import { HudEntryTransition } from './HudEntryTransition';
import type { Container } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import { alertFloat, registerUpgradeAlert } from './hud/doorDockArt';
import { stationMarker } from '../game-markers/upgradeMarkers';
import { bus, stationType } from '../game/stations/StationLayout';
import type { HudKit } from './HudKit';

/** The badge follows its station as the player pans or zooms. The world handles taps and drags. */
export class StationUpgradeMarkers {
  readonly root = new HudEntryTransition();
  private readonly badges: Container[] = [];
  private height = 0;
  private busIndex = -1;
  private elapsed = 0;

  constructor(private readonly game: GameSession, private readonly kit: HudKit, private readonly markers: GameMarkerManager) {
    this.setLevel();
  }

  setLevel() {
    const { game, kit, markers, badges } = this;
    this.busIndex = game.level.stations.findIndex((_, index) => stationType(game.level, index) === bus);
    const count = game.level.stations.length;
    while (badges.length > count) badges.pop()!.destroy();
    while (badges.length < count) badges.push(registerUpgradeAlert(markers, stationMarker(badges.length), kit, this.root, 0, 0));
  }

  update(dt: number, height: number, enabled: boolean) {
    this.height = height;
    this.elapsed = (this.elapsed + dt) % 3600;
    this.root.updateForLevel(this.game, dt);
    this.root.interactiveChildren = enabled;
    if (!this.root.visible) return;
    for (let i = 0; i < this.badges.length; i++) {
      const badge = this.badges[i];
      if (!badge.visible) continue;
      const bounds = this.game.world.stationScreenBounds(i);
      badge.renderable = !!bounds && bounds.max.x >= -1 && bounds.min.x <= 1 && bounds.max.y >= -1 && bounds.min.y <= 1;
      if (!bounds || !badge.renderable) continue;
      // A narrow gutter keeps the badge just outside the silhouette at every zoom.
      const x = (bounds.max.x + 1) * 195 + badge.width / 2 + 2 + (i === this.busIndex ? 10 : 0);
      const rightLimit = 390 - badge.width / 2 - 2;
      const top = (1 - bounds.max.y) * height / 2 - 2 - (i === this.busIndex ? 8 : 0);
      // Along the right screen edge, keep the entire badge above the art.
      // It floats up and down over its station, and its tap area floats with it.
      badge.position.set(Math.min(x, rightLimit), (x > rightLimit ? top - badge.height / 2 : top) - alertFloat(this.elapsed, i * .17));
    }
  }

  /** The same centred, width/height-normalized pointer coordinates used by world station picking. */
  stationAt(x: number, y: number) {
    if (!this.root.interactiveChildren) return;
    const px = (x + .5) * 390, py = (y + .5) * this.height + this.root.pivot.y;
    for (let i = this.badges.length - 1; i >= 0; i--) {
      const badge = this.badges[i];
      if (badge.visible && badge.renderable && Math.abs(px - badge.x) <= badge.width / 2 && Math.abs(py - badge.y) <= badge.height / 2) return i;
    }
  }
}
