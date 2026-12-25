import type { GameMarkerManager } from '../game-markers/GameMarkerManager';
import type { DoorUpgrade } from '#rules/economy/types';
import { Container, type FederatedPointerEvent } from 'pixi.js';
import type { GameSession } from '#rules/GameSession';
import type { HudEffects } from '../vfx/HudEffects';
import { DoorDock } from './DoorDock';
import type { HudKit } from './HudKit';
import { HudModal } from './HudModal';
import type { UiViewport } from './UiViewport';
import type { IncomeBoostButton } from './IncomeBoostButton';
import { StationHint } from './StationHint';
import { StationPopout } from './StationPopout';

/**
 * What GameHud talks to for the door panel, the station card and the station
 * hint. It owns what they share: one card at a time, and what closes a card.
 */
export class UpgradeShop {
  readonly root = new Container();
  private readonly door: DoorDock;
  private readonly station: StationPopout;
  private readonly hint: StationHint;
  private readonly events = new AbortController();

  get open() { return this.door.open || this.station.open; }
  get doorOpen() { return this.door.open; }
  /** The General upgrades tile of the HUD's right column. */
  get generalShown() { return this.door.generalShown; }
  placeGeneral(top: number) { this.door.placeGeneral(top); }

  constructor(viewport: Pick<UiViewport, 'renderer' | 'worldInput'>, game: GameSession, kit: HudKit, fx: HudEffects, markers: GameMarkerManager, boost: Pick<IncomeBoostButton, 'layout'>,
    earnRings: () => void, openGeneral: (source: Container) => void, isMenuInteraction?: (target: Container) => boolean,
    onStationOpenedVisitClosed?: (index: number) => void) {
    const { signal } = this.events;
    this.door = new DoorDock(game, kit, fx, markers, boost, earnRings, openGeneral, signal, () => this.station.giveWay());
    this.station = new StationPopout(game, kit, fx, markers, earnRings, signal, onStationOpenedVisitClosed);
    this.hint = new StationHint(game, kit);
    this.root.addChild(this.hint.root, this.door.root, this.door.panel, this.station.panel);
    const events = viewport.renderer.events.rootBoundary.dispatch;
    let outsidePress: { pointerId: number; target: Container; visit: StationPopout['visit'] } | undefined;
    const pointerDown = (event: FederatedPointerEvent) => {
      outsidePress = undefined;
      if (!this.open || HudModal.active || event.composedPath().includes(this.root) || isMenuInteraction?.(event.target)) return;
      if (this.door.open) this.door.close(false);
      // CameraGestures distinguishes a station tap from a camera drag on the world.
      else if (event.target !== viewport.worldInput) outsidePress = { pointerId: event.pointerId, target: event.target, visit: this.station.visit };
    };
    const pointerUp = (event: FederatedPointerEvent) => {
      if (outsidePress?.pointerId !== event.pointerId) return;
      if (!HudModal.active && event.target === outsidePress.target && this.station.visit === outsidePress.visit) this.station.close();
      outsidePress = undefined;
    };
    events.on('pointerdown', pointerDown);
    events.on('pointerup', pointerUp);
    signal.addEventListener('abort', () => {
      events.off('pointerdown', pointerDown);
      events.off('pointerup', pointerUp);
    }, { once: true });
    window.addEventListener('keydown', e => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (this.door.closing || this.station.closing || game.away.report || HudModal.active) return;
      if (e.key === 'Escape' && this.open) {
        e.preventDefault(); this.door.close(); this.station.close(); return;
      }
      if (!this.open && /^[1-5]$/.test(e.key)) this.door.buySlot(Number(e.key) - 1);
    }, { signal });
  }

  openStation(index: number, questBottom: number, suggest = false) {
    this.door.reset();
    this.station.show(index, questBottom, suggest);
  }

  guideDoor(id: DoorUpgrade) { this.door.guide(id); }

  clearCards() {
    this.door.reset();
    this.station.giveWay();
  }

  dismissStation() { this.station.close(); }

  update(dt: number, height: number, scale: number, top: number, bottom: number, otherHint: boolean, covered = false, venueVisible = true) {
    if (this.station.open && HudModal.active) this.station.giveWay();
    this.door.update(dt, height, scale, top, bottom, otherHint, covered, venueVisible);
    this.station.update(dt, height, scale, top, this.door.top);
    this.hint.update(dt, height, otherHint || this.door.guidingGear, covered);
  }

  setTutorialAccess(dock: boolean, general: boolean, boost: boolean) {
    this.door.setTutorialAccess(dock, general, boost);
  }

  destroy() {
    this.events.abort();
    this.door.destroy();
    this.station.destroy();
    this.root.destroy({ children: true });
  }
}
