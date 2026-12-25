import type { GameSession } from '#rules/GameSession';
import type { LevelRun } from '#rules/economy/LevelRun';
import type { Wallet } from '#rules/economy/Wallet';
import type { BigNumber } from '../game-data/BigNumber';
import type { HudKit } from './HudKit';
import { TutorialFinger } from './TutorialFinger';

/** The station with the cheapest next step the wallet can pay for, or -1 when it can pay for none. */
export function cheapestAffordableStation(run: LevelRun, wallet: Wallet) {
  let best = -1, least: BigNumber | undefined;
  for (let i = 0; i < run.stationLevels.length; i++) {
    const cost = run.stationCost(i);
    if (!cost || !wallet.canAfford(cost) || (least && !cost.lessThen(least))) continue;
    best = i;
    least = cost;
  }
  return best;
}

/** A bobbing pointer over the station to buy next, for a player who has not bought a station step yet. */
export class StationHint {
  readonly root: TutorialFinger;
  private tutorialRevision = -1;
  private showing = false;
  private revision = -1;
  private station = -1;

  constructor(private readonly game: GameSession, kit: HudKit) {
    this.root = new TutorialFinger(kit);
  }

  /** `height` is the view's height in HUD units. */
  update(dt: number, height: number, otherHint: boolean, covered = false) {
    const { game, root } = this, { tutorial } = game;
    if (this.tutorialRevision !== tutorial.revision) {
      this.tutorialRevision = tutorial.revision;
      this.showing = tutorial.isShowing('station-hint');
    }
    if (!this.showing || otherHint || (covered && !root.visible)) { root.visible = false; return; }
    if (this.revision !== game.revision) {
      this.revision = game.revision;
      this.station = cheapestAffordableStation(game.run, game.wallet);
    }
    const point = this.station < 0 ? undefined : game.world.stationScreenPosition(this.station);
    if (!point || Math.abs(point.x) > 1 || Math.abs(point.y) > 1) { root.visible = false; return; }
    if (!covered) game.tutorialHintShown?.('open_first_station_card');
    root.pointAt((point.x + 1) * 195, (1 - point.y) * height / 2, dt);
  }
}
