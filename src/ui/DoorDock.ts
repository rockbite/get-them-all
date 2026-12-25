import { t, localeRevision } from '../localization';
import { DoorSlot as Slot, doorAlert } from './DoorSlot';
import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import { doorMarker, generalMarker } from '../game-markers/upgradeMarkers';
import { HudTile, tileSize } from './hud/HudTile';
import { hudColumns } from './hud/hudColumns';
import { creamPlate, doorDock, doorDockCenter, doorSlotX, registerUpgradeAlert } from './hud/doorDockArt';
import { Container } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';
import { doorDescription, doorTitle, preview } from '#rules/UpgradeCatalog';
import { formatPrice } from '../game-data/formatAmount';
import type { HudEffects } from '../vfx/HudEffects';
import { DockPopout } from './DockPopout';
import { HudInput } from './HudInput';
import { HudKit, ink } from './HudKit';
import { TutorialFinger } from './TutorialFinger';
import type { IncomeBoostButton } from './IncomeBoostButton';
import { doorUpgrades, type DoorUpgrade } from './UpgradeDock';
import { UpgradeHold } from './UpgradeHold';
import { doorCardFace } from './DoorCardFace';
import { upgradeRowButtonSize } from './UpgradeRow';

const generalButtonSize = tileSize;
const halfDock = doorDock.height / 2;
const revealDelay = (index: number) => .12 + .06 * index;

/**
 * The bottom panel: one slot for each door upgrade the level offers, the
 * buttons that ride on its plate, and the detail card a slot opens.
 */
export class DoorDock {
  readonly root = new Container();
  private readonly popout: DockPopout;
  private readonly input: HudInput;
  private readonly hold: UpgradeHold;
  private readonly slots: Slot[];
  private readonly gearFinger: TutorialFinger;
  private readonly plate;
  private readonly generalButton = new Container();
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private selected?: Slot;
  private boughtInVisit = false;
  private finishedVisit = false;
  private slotRevealPlayed = false;
  private restoreFocus = false;
  private dirty = true;
  private entrance: number;
  private showGeneral = false;
  private showBoost = false;
  private revision = -1;
  private languageRevision = -1;
  private upgradeRevision = -1;
  private affordable = 0;
  private detail?: ReturnType<DoorDock['createDetail']>;
  private height = 0;
  private scale = 1;
  private topInset = 0;
  private bottomInset = 0;
  private deny = 1;

  get panel() { return this.popout.panel; }
  get guidingGear() { return this.gearFinger.visible; }
  get open() { return this.selected !== undefined; }
  get closing() { return this.popout.closing; }
  /** Where the plate's top edge rests, in HUD units, with 5 above it for its shadow. Cards stay above it. */
  get top() { return doorDockCenter(this.height, this.bottomInset) - halfDock - 5; }

  /** `takeOver` runs when a slot is about to open its card, so that any other card can step aside. */
  constructor(private readonly game: GameSession, private readonly kit: HudKit, private readonly fx: HudEffects,
    private readonly markers: GameMarkerManager, private readonly boost: Pick<IncomeBoostButton, 'layout'>, private readonly earnRings: () => void, private readonly openGeneral: (source: Container) => void,
    signal: AbortSignal, private readonly takeOver: () => void) {
    this.root.visible = game.tutorial.isShowing('upgrade-dock');
    this.entrance = this.root.visible ? 1 : 0;
    this.popout = new DockPopout(kit);
    this.hold = new UpgradeHold(signal);
    // Figma "HUD/Door dock": the root sits on the dock's centre line.
    this.plate = creamPlate(kit, this.root, doorDock.left, -halfDock, doorDock.width, doorDock.height);
    this.plate.visible = this.root.visible;
    // HUD tile "General upgrades": the right column's lowest tile, a plain tile with the arrow and the orange
    // upgrade alert. It stays in the dock for its input and tutorial access; `placeGeneral` puts it in the column.
    this.root.addChild(this.generalButton);
    const general = new HudTile(kit, 'plain', { alias: 'arrow-up', extent: 32, tint: ink });
    general.root.position.set(-tileSize / 2, -tileSize / 2);
    this.generalButton.addChild(general.root);
    const unbindGeneral = markers.subscribe(generalMarker, count => general.setCorner(count > 0 && 'upgrade'));
    this.generalButton.once('destroyed', unbindGeneral);
    this.slots = doorUpgrades.map((id, index) => {
      const slot = new Slot(kit, id, doorSlotX(index));
      registerUpgradeAlert(markers, doorMarker(id), kit, slot.root, doorAlert.x, doorAlert.y, doorAlert.size);
      this.root.addChild(slot.root);
      return slot;
    });
    const gear = this.slots.find(slot => slot.id === 'gear')!;
    this.gearFinger = gear.root.addChild(new TutorialFinger(kit));
    this.input = new HudInput(this.root);
  }

  /** Whether the General upgrades tile takes the right column's lowest slot. */
  get generalShown() { return this.showGeneral; }
  private generalTop?: number;
  /** Places the General upgrades tile's top, in HUD units, in the right column. */
  placeGeneral(top: number) {
    if (top === this.generalTop) return;
    this.generalTop = top;
    this.dirty = true;
  }

  setTutorialAccess(dock: boolean, general: boolean, boost: boolean) {
    if (dock === this.plate.visible && general === this.showGeneral && boost === this.showBoost) return;
    this.plate.visible = dock;
    this.root.visible = dock || general;
    if (!this.root.visible) this.entrance = 0;
    this.showGeneral = general;
    this.showBoost = boost;
    this.dirty = true;
  }

  /** Keyboard shortcut: buys the upgrade in the slot at `index`, when the panel is in and offers it. */
  buySlot(index: number) {
    const slot = this.slots[index];
    if (!this.plate.visible || !slot || this.entrance !== 1 || !this.game.run.doorOffered(slot.id)) return;
    const price = this.game.run.doorPrice(slot.id);
    if (price && !this.game.wallet.canAfford(price)) this.earnRings();
    else this.buy(slot);
  }

  close(restoreFocus = true) {
    if (!this.open || this.closing) return;
    if (this.game.data.earlyGameEnabled) this.finishedVisit = this.boughtInVisit;
    this.hold.cancel();
    this.restoreFocus = restoreFocus;
    this.popout.close();
  }

  /** Takes the card away at once, with no animation and no end-of-visit callback. */
  reset() {
    this.hold.cancel();
    this.selected = undefined;
    this.detail = undefined;
    this.boughtInVisit = this.finishedVisit = false;
    this.popout.hide();
    this.dirty = true;
  }

  guide(id: DoorUpgrade) {
    const slot = this.slots.find(candidate => candidate.id === id);
    if (!slot || !this.game.run.doorOffered(id)) return;
    if (this.selected !== slot || this.closing) this.openSlot(slot, 'guide');
    this.layout();
    this.popout.suggestPurchase();
  }

  private select(slot: Slot) {
    if (this.selected === slot && !this.closing) { this.close(); return; }
    this.openSlot(slot, 'tap');
  }

  private openSlot(slot: Slot, source: 'tap' | 'guide') {
    this.takeOver();
    this.reset();
    this.selected = slot;
    this.popout.open();
    this.game.tutorialPanelOpened?.('open_upgrade_dock', source, slot.id);
  }

  private buy(slot: Slot, button?: { x: number; y: number }) {
    const { game, popout } = this, { id } = slot;
    const bought = game.buyDoor(id);
    const next = game.run.doorPrice(id);
    if (bought) {
      if (this.open) this.boughtInVisit = true;
      slot.pulse = 0;
      if (button) popout.playUpgrade(this.fx, button.x, button.y, !next);
      else {
        const scale = doorDock.slot / upgradeRowButtonSize.width;
        this.fx.play(next ? 'upgrade-general' : 'max-upgrade', slot.x, this.root.y - 7, scale, scale);
      }
    } else { slot.shake = 0; this.deny = 0; }
    this.dirty = true;
    return bought && game.wallet.canAfford(next);
  }

  update(dt: number, height: number, scale: number, top: number, bottom: number, otherHint: boolean, covered: boolean, venueVisible: boolean) {
    const { game, popout } = this;
    if (this.height !== height || this.scale !== scale || top !== this.topInset || bottom !== this.bottomInset) {
      this.height = height; this.scale = scale; this.topInset = top; this.bottomInset = bottom;
      this.dirty = true;
    }
    if (this.languageRevision !== localeRevision()) {
      this.languageRevision = localeRevision();
      this.detail = undefined;
      this.dirty = true;
    }
    if (this.root.visible && this.entrance < 1) {
      this.entrance = this.reducedMotion.matches ? 1 : Math.min(1, this.entrance + dt / .42);
      if (this.entrance === 1) this.dirty = true;
    }
    const remaining = 1 - this.entrance;
    this.root.y = doorDockCenter(height, bottom) + (100 + bottom) * remaining ** 3;
    this.root.alpha = 1 - remaining ** 2;
    if (popout.animate(dt)) {
      if (this.restoreFocus && this.selected) this.input.focus('slot-' + this.selected.id);
      const finished = this.finishedVisit;
      this.reset();
      if (finished) game.onInterstitialTrigger?.('doorUpgradeVisitFinished');
    }
    if (this.revision !== game.revision) {
      this.revision = game.revision;
      let mask = 0;
      for (let i = 0; i < doorUpgrades.length; i++) {
        if (game.wallet.canAfford(game.run.doorPrice(doorUpgrades[i]))) mask |= 1 << i;
      }
      this.dirty ||= mask !== this.affordable || this.upgradeRevision !== game.upgradeRevision;
      this.affordable = mask;
      this.upgradeRevision = game.upgradeRevision;
    }
    if (this.dirty) this.layout();
    this.hold.update(dt);
    if (!venueVisible && this.slotRevealPlayed) {
      this.fx.stop('slot-reveal');
      this.slotRevealPlayed = false;
    }
    const seen = game.data.revealedDoorSlots, previousCount = seen.length;
    for (const slot of this.slots) {
      if (!slot.root.visible) continue;
      const firstReveal = !seen.includes(slot.id);
      if (firstReveal && !venueVisible) continue;
      const revealing = slot.enter < 0;
      slot.animate(dt);
      if (venueVisible && firstReveal && slot.enter >= 0) seen.push(slot.id);
      if (venueVisible && revealing && slot.enter >= 0) {
        this.fx.play(firstReveal ? 'slot-unlock' : 'slot-reveal', slot.x, this.root.y - 7);
        this.slotRevealPlayed = true;
      }
    }
    if (seen.length !== previousCount) {
      try { game.flush(); }
      catch (error) { seen.length = previousCount; throw error; }
    }
    if (this.plate.visible && this.entrance === 1 && !otherHint && !covered) game.tutorialHintShown?.('open_upgrade_dock');
    if (this.plate.visible && this.entrance === 1 && !otherHint && (!covered || this.gearFinger.visible)
      && game.levelIndex === 0 && game.data.location === 0 && game.run.door.gear === 0
      && game.quests.active()[0]?.id === 'first-gear') this.gearFinger.pointAt(7, -8, dt);
    else this.gearFinger.visible = false;
    this.deny = Math.min(1, this.deny + dt / .30);
    if (this.selected) popout.place(this.selected.root.x, Math.sin(this.deny * Math.PI * 6) * (1 - this.deny) * 3);
  }

  private layout() {
    this.dirty = false;
    const { game, input, popout } = this, { run } = game;
    const dockY = doorDockCenter(this.height, this.bottomInset);
    input.root.visible = this.entrance === 1;
    // Boost layouts take the dock's top with the 5 units of shadow room the old plate carried.
    this.boost.layout(doorDock.left + 5, dockY - halfDock - 5, this.showBoost);
    input.begin();
    for (const [index, slot] of this.slots.entries()) {
      const { id, x } = slot;
      if (!this.plate.visible || !run.doorOffered(id)) {
        slot.root.visible = false;
        continue;
      }
      const wasReady = slot.ready, wasVisible = slot.root.visible;
      slot.bind(run.doorPrice(id), game.wallet.canAfford(run.doorPrice(id)), this.selected === slot, this.reducedMotion.matches ? -.42 : revealDelay(index));
      if (wasVisible && !wasReady && slot.ready) this.fx.play('slot-ready', x, dockY - 7);
      const price = run.doorPrice(id);
      input.set('slot-' + id, { x: x - doorDock.pitch / 2, y: -halfDock, width: doorDock.pitch, height: doorDock.height }, {
        label: price ? t('{title}, {price} rings', { title: doorTitle(id), price: formatPrice(price) }) : t('{title} at maximum level', { title: doorTitle(id) }),
        activate: () => this.select(slot),
      });
    }
    const button = this.generalButton;
    button.visible = this.showGeneral;
    // The dock slides in from below. The tile rides along and then rests in its column slot.
    button.position.set(hudColumns.right + tileSize / 2,
      (this.generalTop ?? dockY - halfDock - 75) + tileSize / 2 - dockY);
    if (button.visible && !this.open) {
      const half = generalButtonSize / 2;
      input.set('general-upgrades', {
        x: button.x - half, y: button.y - half, width: generalButtonSize, height: generalButtonSize,
      }, {
        label: t('General upgrades'),
        press: down => { button.scale.set(down ? .92 : 1); },
        activate: source => this.openGeneral(source),
      });
    }
    input.end();
    if (!this.selected) { popout.hide(); return; }
    popout.layout(this.scale, this.topInset, this.top);
    const slot = this.selected, price = run.doorPrice(slot.id);
    const rows = preview(slot.id, run.door, run.doorCap(slot.id), game.world.baseRadius,
      run.motorMultiplier, run.motorMultiplierAt(run.door.motor + 1), run.wheelParts);
    this.detail ??= this.createDetail(slot, rows);
    this.detail.refresh(rows, price, slot.ready);
    popout.input.end();
  }

  private createDetail(slot: Slot, rows: ReturnType<typeof preview>) {
    const { kit, game, popout } = this, { id } = slot;
    const title = doorTitle(id), cap = game.run.doorCap(id);
    const face = doorCardFace(kit, popout, {
      title, part: id, cap, rows: rows.length, markers: this.markers, marker: doorMarker(id), key: 'buy',
      buy: { hold: this.hold, earnRings: this.earnRings, purchase: (x, y) => this.buy(slot, { x, y }) },
    });
    popout.closeButton(t('Close {title}', { title }), () => {
      if (!this.closing) this.finishedVisit = this.boughtInVisit;
      this.close();
    });
    const refresh = (values: typeof rows, price: ReturnType<typeof game.run.doorPrice>, ready: boolean) => {
      const level = game.run.door[id];
      const summary = face.refresh(level, values, price, ready);
      popout.panel.accessibleHint = t('Level {level} of {cap}. {description}. {summary}.', {
        level, cap, description: doorDescription(id), summary,
      });
    };
    return { refresh };
  }

  destroy() {
    this.input.destroy();
    this.popout.input.destroy();
  }
}
