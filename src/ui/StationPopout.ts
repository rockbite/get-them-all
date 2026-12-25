import { t, localeRevision } from '../localization';
import { stationColor, stationName } from '../game/stations/StationLayout';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import type { GameSession } from '#rules/GameSession';
import type { HudEffects } from '../vfx/HudEffects';
import { DockPopout } from './DockPopout';
import type { HudKit } from './HudKit';
import { StationUpgradeCard } from './StationUpgradeCard';
import { UpgradeHold } from './UpgradeHold';

const stationTipGap = 12; // HUD units above the station anchor.
const burstInterval = 0.1; // Seconds between ordinary purchase bursts at one station.

/** The station card: opened by a tap on a station, and anchored to that station while the camera moves. */
export class StationPopout {
  private readonly popout: DockPopout;
  private readonly hold: UpgradeHold;
  private card?: StationUpgradeCard;
  private selected?: number;
  private boughtInVisit = false;
  private openedInVisit = false;
  private finishedVisit = false;
  private revision = -1;
  private languageRevision = -1;
  private upgradeRevision = -1;
  private ready = false;
  private burstCooldown = 0;
  private viewHeight = 0;
  private readonly tip = { x: 0, y: 0 };

  get panel() { return this.popout.panel; }
  get open() { return this.selected !== undefined; }
  get closing() { return this.popout.closing; }
  get visit() { return this.card; }

  constructor(private readonly game: GameSession, private readonly kit: HudKit,
    private readonly fx: HudEffects, private readonly markers: GameMarkerManager, private readonly earnRings: () => void, signal: AbortSignal,
    private readonly onStationOpenedVisitClosed?: (index: number) => void) {
    this.popout = new DockPopout(kit);
    this.hold = new UpgradeHold(signal);
  }

  show(index: number, questBottom: number, suggest: boolean) {
    const { game, popout } = this;
    if (!(index >= 0 && index < game.run.stationLevels.length)) throw new Error('This level has no station ' + index);
    this.reset();
    this.selected = index;
    this.drawCard(index);
    const anchor = this.tipPosition(index);
    game.world.focusStation(index, !!anchor && popout.fitsAtStation(anchor.x, anchor.y, questBottom));
    popout.open();
    game.tutorialPanelOpened?.('open_first_station_card', suggest ? 'guide' : 'tap', index);
    if (suggest) popout.suggestPurchase();
  }

  private drawCard(index: number) {
    const { game, popout } = this;
    this.languageRevision = localeRevision();
    this.card = new StationUpgradeCard(this.kit, popout, this.markers, game.run, index, stationColor(game.run.def, index), {
      hold: this.hold, earnRings: this.earnRings, purchase: (x, y) => this.buy(index, x, y),
    });
    popout.closeButton(t('Close {title}', { title: stationName(game.run.def, index) }), () => {
      if (!this.closing) this.finishedVisit = this.boughtInVisit;
      this.close();
    });
    this.refresh(index, this.card);
    popout.input.end();
  }

  /** Animates the card away and lets the camera go back to the door. */
  close() {
    if (!this.open || this.closing) return;
    if (this.game.data.earlyGameEnabled) this.finishedVisit = this.boughtInVisit;
    this.hold.cancel();
    this.game.world.focusStation();
    this.popout.close();
  }

  /** Makes way at once for another card: no animation and no end-of-visit callback. */
  giveWay() {
    if (this.open && !this.closing) this.game.world.focusStation();
    this.reset();
  }

  private reset() {
    this.hold.cancel();
    this.selected = this.card = undefined;
    this.burstCooldown = 0;
    this.boughtInVisit = this.finishedVisit = this.openedInVisit = false;
    this.popout.hide();
  }

  private buy(index: number, x: number, y: number) {
    const { game, popout } = this;
    if (this.selected !== index || this.closing || !game.buyStation(index)) return false;
    this.boughtInVisit = true;
    if (game.run.stationLevels[index] === 1) this.openedInVisit = true;
    const next = game.run.stationCost(index);
    if (!next || this.burstCooldown <= 0) {
      popout.playUpgrade(this.fx, x, y, !next);
      this.burstCooldown = burstInterval;
    }
    return game.wallet.canAfford(next);
  }

  private canAfford(index: number) {
    return this.game.wallet.canAfford(this.game.run.stationCost(index));
  }

  private refresh(index: number, card: StationUpgradeCard) {
    this.revision = this.game.revision;
    this.upgradeRevision = this.game.upgradeRevision;
    this.ready = this.canAfford(index);
    card.refresh(this.ready);
  }

  private tipPosition(index: number) {
    const point = this.game.world.stationScreenPosition(index);
    if (!point) return;
    this.tip.x = (point.x + 1) * 195;
    this.tip.y = (1 - point.y) * this.viewHeight / 2 - stationTipGap;
    return this.tip;
  }

  /** `height` is the view's height in HUD units. The card stays between `top` and `dockTop`. */
  update(dt: number, height: number, scale: number, top: number, dockTop: number) {
    const { game, popout } = this;
    this.viewHeight = height;
    popout.layout(scale, top, dockTop);
    if (popout.animate(dt)) {
      const finished = this.finishedVisit;
      const opened = this.openedInVisit ? this.selected : undefined;
      this.reset();
      if (finished) game.onInterstitialTrigger?.('stationUpgradeVisitFinished');
      if (opened !== undefined) this.onStationOpenedVisitClosed?.(opened);
    }
    this.burstCooldown = Math.max(0, this.burstCooldown - dt);
    this.hold.update(dt);
    const index = this.selected;
    if (index !== undefined && this.languageRevision !== localeRevision()) this.drawCard(index);
    const card = this.card;
    if (index === undefined || !card) return;
    if (this.revision !== game.revision) {
      this.revision = game.revision;
      // A purchase changes the figures. Rings arriving only matter once they change what the button offers.
      if (this.upgradeRevision !== game.upgradeRevision || this.canAfford(index) !== this.ready) this.refresh(index, card);
    }
    const anchor = this.tipPosition(index);
    if (anchor) popout.placeAtStation(anchor.x, anchor.y);
  }

  destroy() { this.popout.input.destroy(); }
}
