import { portrait } from '../ui/managers/ManagerArt';
import type { LteOfferAnalytics } from '../analytics/LteAnalytics';
import { MiniOfferHud } from '../ui/MiniOfferHud';
import { hudColumns } from '../ui/hud/hudColumns';
import type { SuperDoorQuote } from '../game/offers/MiniOfferPolicy';
import { HudModal } from '../ui/HudModal';
import { BalloonOfferButton } from '../ui/BalloonOfferButton';
import { deliverEventAd, eventRvOffer } from '../app/RewardedAds';
import { uniqueId } from '../platform/UniqueId';
import { eventBalloonRules } from './economy/EventBalloon';
import { PackageActionHud } from '../ui/lte/PackageActionHud';
import { Vector3, type WebGPURenderer } from 'three/webgpu';
import { Container, type Texture } from 'pixi.js';
import type { GameCommerce } from '../platform/GamePlatform';
import { stationName } from '../game/stations/StationLayout';
import type { HudKit } from '../ui/HudKit';
import { GatePayouts } from '../ui/GatePayouts';
import type { HudEffects } from '../vfx/HudEffects';
import { EventWheelDock } from '../ui/lte/EventWheelDock';
import { EventPlayHud } from '../ui/lte/EventPlayHud';
import type { EventHud } from '../ui/lte/EventHud';
import type { EventGoto, EventPlayControls } from '../ui/lte/EventUiTypes';
import { FloodSignals } from '../ui/lte/FloodSignals';
import { castName, packageText } from './content/skinText';
import { eventVenueLevel } from './content/eventVenue';
import type { EventHudVisit } from './LtePresentation';
import { EventDockLayout } from '../ui/lte/eventDockLayout';
import { EventOfferHud } from '../ui/lte/EventOfferHud';
import { EventOfferPage } from '../ui/lte/EventOfferPage';
import { EventCommerceHud } from './ui/EventCommerceHud';

export class EventPlayPresentation implements EventPlayControls {
  readonly entries = new Container({label:'Event HUD entries'});
  readonly root = new Container({label:'Event play and commerce panels'});
  private readonly miniOffer: MiniOfferHud<SuperDoorQuote>;
  private readonly balloon: BalloonOfferButton;
  private readonly wheel: EventWheelDock;
  private readonly play: EventPlayHud;
  private readonly commerce: EventCommerceHud;
  private readonly floodSignals?: FloodSignals;
  private readonly payouts: GatePayouts;
  private readonly action: PackageActionHud;
  private readonly sales: EventOfferHud;
  private readonly salePage: EventOfferPage;
  readonly taps;
  readonly dock = new EventDockLayout();

  constructor(private readonly visit: EventHudVisit, options: {kit: HudKit; fx: HudEffects; commerce?: GameCommerce; preview?: string; analytics?: LteOfferAnalytics},
    getHud: () => EventHud, now: () => number, header: () => Texture | undefined) {
    const {kit, fx, commerce} = options;
    const {economy,content,world,occurrence,session} = visit;
    this.payouts = new GatePayouts(world.camera, kit);
    if (content.skin.eventClass === 'the-great-flood') {
      const signals = this.floodSignals = new FloodSignals(kit,world.camera);
      this.entries.addChild(signals.root);
      economy.onDrowning = (x,z) => signals.show(x,z,packageText(content.skin,'SOS!'));
    }
    if (session) session.onReward = this.payouts.reward;
    this.play = new EventPlayHud({kit,uiRenderer:visit.uiRenderer,fx,economy,content,world,tutorial:visit.tutorial,
      walletIcon: icon => getHud().walletIcon(icon), fly: (reward, origin) => getHud().fly(reward, origin),
      attachToPage:page=>getHud().attachToPage(page),navigate:(id:EventGoto)=>getHud().goto(id),openBoost:()=>this.commerce.openBoost()});
    this.wheel = new EventWheelDock(kit, economy, fx, world.baseRadius,
      () => getHud().goto('earn-rings'), () => this.play.dismissStation());
    this.balloon = new BalloonOfferButton({
      world,
      get balloonOfferAmount() { return economy.balloon.rings; },
      get balloonOfferUntil() { return economy.balloon.until; },
      openBalloonOffer: until => economy.balloon.open(until),
      balloonOfferSeconds: eventBalloonRules.visitSeconds,
    }, kit, () => commerce?.rewarded, (offer, origin) => this.commerce.openVideo(offer, origin),
    'event-balloon', async (ads, rings, until) => {
      if (!economy.reserveBalloon(until, rings)) return 'unavailable';
      const result = await ads.show('event-balloon', occurrence.id, until);
      if (result !== 'rewarded') return result;
      return await deliverEventAd(occurrence.id, 'event-balloon', uniqueId(), until) ? 'granted' : 'failed';
    }, false, economy.balloon.finalizeOnDisplay, until => eventRvOffer(['event-balloon', occurrence.id, until]));
    this.taps = {
      ...this.play.taps,
      fieldActionAt: (x: number, y: number) => {
        const { width, height } = visit.uiRenderer.screen;
        return this.action.fieldActionAt(x, y, world.camera, 390 * height / width) ?? this.play.taps.fieldActionAt(x, y);
      },
      open: (slot: number) => { this.wheel.dismiss(); this.play.taps.open(slot); },
      balloon: (until: number) => this.balloon.openOffer(until),
      dismiss: () => { this.wheel.dismiss(); this.play.taps.dismiss(); },
    };
    const venue = eventVenueLevel(content);
    this.commerce = new EventCommerceHud(kit,fx,{
      economy, content, instanceId:occurrence.id, store:commerce?.gemStore, ticketStore:commerce?.ticketStore,
      ads: () => commerce?.rewarded,
      attachToPage: page => getHud().attachToPage(page),
      fly: (reward, origin) => getHud().fly(reward, origin),
      reveal: box => { this.commerce.dismiss(); this.play.revealBox(box); },
      name: id => {
        const manager = content.managers.get(id);
        if (manager) return castName(content.skin, manager);
        const station = content.venue.stations.find(s => s.businessId === id);
        return station ? stationName(venue, station.slot) : id;
      },
    });
    this.miniOffer = new MiniOfferHud(economy.miniOffers, kit, () => commerce?.rewarded,
      (offer, origin) => this.commerce.openVideo(offer, origin), 'event-mini-offer', async (ads, quote) => {
        const result = await ads.show('event-mini-offer', occurrence.id, quote);
        if (result !== 'rewarded') return result;
        return await deliverEventAd(occurrence.id, 'event-mini-offer', uniqueId(), quote) ? 'granted' : 'failed';
      }, quote => eventRvOffer(['event-mini-offer', occurrence.id, quote]));
    this.action = new PackageActionHud(kit,economy,occurrence.id,
      () => commerce?.rewarded,
      () => this.goto('shop:gems'), header, commerce?.ticketStore,
      visit.playableSkinHash, portrait);
    economy.onPackageIncome = (x, z, rings) => {
      const p = new Vector3(x, 1.5, z).project(world.camera);
      getHud().packagePayout.show(rings, (p.x + 1) / 2, (1 - p.y) / 2);
    };
    this.salePage = new EventOfferPage(kit, economy, now,
      () => this.goto('shop:gems'), receipt => this.play.revealBox(receipt), commerce?.eventOfferStore, options.analytics);
    this.sales = new EventOfferHud(kit, economy, this.salePage, now, import.meta.env.DEV, commerce?.eventOfferStore, options.analytics);
    this.entries.addChild(this.payouts.root, this.play.entries, this.commerce.boost.root, this.wheel.root, this.balloon.root, this.miniOffer.root, this.sales.root, this.action.tile);
    this.root.addChild(this.play.root, this.commerce.root, this.salePage.root, this.action.root,
      this.play.stationPanel,this.wheel.panel);
  }

  setMarkers(markers: EventHud['markers']) { this.play.setMarkers(markers); }
  get busy() { return this.action.open || this.salePage.open || this.commerce.busy || this.play.busy; }
  get showingBox() { return this.play.revealing; }
  get revealing() { return this.salePage.open || this.play.revealing; }
  goto(id: EventGoto) {
    if (!(id.startsWith('shop:') && this.play.inventoryOpen)) this.dismiss();
    switch (id) {
      case 'shop:boxes': return this.commerce.openShop('boxes');
      case 'shop:cards': return this.commerce.openShop('cards');
      case 'shop:blue-cash': return this.commerce.openShop('blue-cash');
      case 'shop:time': return this.commerce.openShop('time');
      case 'shop:gems': return this.commerce.openShop('gems');
      case 'trade': return this.commerce.openTrade();
      default: this.play.goto(id);
    }
  }
  dismiss() { this.action.close(); this.salePage.close(); this.commerce.dismiss(); this.wheel.dismiss(); this.play.dismiss(); }

  preview(screen: string) {
    const {economy} = this.visit;
    if (import.meta.env.DEV && screen === 'strike') {
      this.action.previewNextOffer = true;
      return true;
    }
    if (import.meta.env.DEV && (screen === 'offer' || screen === 'offer-hud')) {
      // Exercise real build triggers in the isolated web preview.
      const requested = Number(new URLSearchParams(location.search).get('offers'));
      const count = screen === 'offer-hud' && Number.isInteger(requested) ? Math.max(1, requested) : 1;
      for (const promo of economy.content.balance.monetization.promos) {
        if (economy.contextualOffers().length >= count) break;
        const id = promo.businessTriggerId;
        if (!id || !promo.crateId || !economy.runtime.businessById.has(id)) continue;
        const levels = (promo.businessTriggerLevel ?? 0) + 1 - economy.runtime.getBusinessProgress(id).level;
        if (levels <= 0) continue;
        const price = economy.runtime.purchaseCost(id, levels);
        if (economy.runtime.cash.lt(price)) economy.runtime.cash = price;
        economy.buyStation(id, levels);
      }
      const offer = economy.contextualOffers()[0];
      if (offer && screen === 'offer') this.salePage.show(offer.id);
    } else if (screen === 'trader' || screen === 'trader-short') {
      // Seed the isolated preview with one eligible card owner, then let the runner choose its offer.
      const {balance} = economy.content;
      const sample = balance.trades.find(t => balance.season.tradePool.includes(t.id) &&
        t.takes.assetId && economy.runtime.characterById.has(t.takes.assetId));
      if (sample?.takes.assetId) {
        economy.runtime.setCharacter(sample.takes.assetId, true, 1);
      }
      economy.runtime.trades.tick(economy.model.trade.secondsToNext + 1);
      const payment = economy.runtime.getCurrentTrade()?.takes;
      if (screen === 'trader' && payment?.assetId) {
        economy.runtime.grantCards(payment.assetId, payment.quantity.toFixed());
      }
    } else if (screen === 'box' || screen === 'reveal') {
      const box = economy.model.timedBox;
      if (box && !box.ready) economy.advanceLive(box.secondsLeft + 1);
      const receipt = economy.claimTimedBox();
      if (receipt) this.play.revealBox(receipt);
    } else if (screen === 'station') {
      const first = economy.model.stations[0];
      if (first) this.goto(`station:${first.id}`);
    } else if (screen === 'managers' || screen === 'station-cards') {
      this.goto(screen);
    } else if (screen === 'manager') {
      const manager = economy.model.managers.find(m => m.owned) ?? economy.model.managers[0];
      if (manager) this.goto(`manager:${manager.id}`);
    } else if (screen === 'boost') this.commerce.openBoost();
    else if (screen === 'shop') this.commerce.openShop('boxes');
    else return false;
    return true;
  }

  update(dt: number,height: number,scale: number,top: number,bottom: number,blocked: boolean) {
    // The balloon takes the left fixed slot, 60 under the top band, as in the campaign.
    this.balloon.layout(top + 10, this.dock.band ? this.dock.band + 60 : 0);
    this.payouts.update(dt,height);
    this.floodSignals?.update(dt,height);
    this.salePage.update(height,top,bottom);
    const canAutoOpen = !blocked && !this.busy && !HudModal.active && !this.wheel.open;
    const guidingWake = this.visit.tutorial.needsEventStationWakeHint && this.visit.economy.restingLoads.some(count => count > 0);
    // The dock goes first: it tells the offers how many slots are free under the balloon.
    const dockedBoost = this.commerce.boost.resolveDocked(true);
    this.dock.place(height, top, bottom, this.sales.slotCount, this.visit.economy.wheelUpgradesUnlocked, this.visit.economy.boostLeft > 0, dockedBoost);
    this.sales.refresh(canAutoOpen && !guidingWake, this.dock.offerRoom);
    const canSeeOffer = canAutoOpen && !this.salePage.open && !guidingWake && !this.visit.session?.simulationPaused && !document.hidden;
    this.balloon.update(dt, canSeeOffer);
    this.sales.update(this.dock.offerTop);
    // The event action offer sits on the event offers, and the Super Door mini offer tops the left stack
    // (docs/hud-widget-rules.md).
    this.dock.placeAction(this.sales.slotCount, !!this.visit.economy.packageAction && !this.visit.economy.packageProgress.granted);
    this.action.update(dt,height,top,bottom,this.dock,blocked || this.play.busy || this.commerce.busy || this.salePage.open);
    blocked ||= this.action.open;
    this.miniOffer.place(hudColumns.left, this.dock.leftTop);
    this.miniOffer.update(dt, canSeeOffer, this.dock.miniFits);
    blocked ||= this.salePage.open;
    this.wheel.update(dt,height,scale,top,bottom,blocked || this.commerce.busy || this.play.busy);
    this.play.update(dt,height,scale,top,bottom,this.dock,blocked || this.commerce.busy);
    this.commerce.update(dt,height,scale,top,bottom,this.dock,blocked || this.play.busy);
  }

  beforeWorldRender(renderer: WebGPURenderer, dt: number) { this.play.beforeWorldRender(renderer, dt); }

  renderOverlayScene(renderer: WebGPURenderer, dt: number) { return this.play.renderOverlayScene(renderer, dt); }

  destroy() {
    if (this.visit.session) this.visit.session.onReward = undefined;
    this.visit.economy.onPackageIncome = undefined;
    this.visit.economy.onDrowning = undefined;
    this.miniOffer.destroy();
    this.balloon.destroy();
    this.action.destroy();
    this.sales.destroy();
    this.salePage.destroy();
    this.commerce.destroy();
    this.wheel.destroy();
    this.play.destroy();
    this.entries.destroy({children:true});
    this.root.destroy({children:true});
  }
}
