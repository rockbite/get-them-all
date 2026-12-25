import { inlineX } from '../../localization/direction';
import { castName } from '../../lte/content/skinText';
import { t, localeRevision } from '../../localization';
import { playSound } from '../../audio/GameSound';
import type { EventDockLayout } from './eventDockLayout';
import type { GameMarkerManager } from '../../game-markers/GameMarkerManager';
import { Vector3, type WebGPURenderer } from 'three/webgpu';
import { EventBoxReveal, type EventRewardCard } from './EventBoxReveal';
import { eventManagerScopeIcon } from './eventManagerBadge';
import { Container, type Renderer } from 'pixi.js';
import { rewardTile, type RewardTileArt } from '../rewards/RewardWidget';
import { BigNumber } from '../../game-data/BigNumber';
import { formatRings } from '../../game-data/formatAmount';
import { TradeCart } from '../../game/stations/TradeCart';
import { eventFieldManagers, eventManagerDialog } from './eventFieldManagers';
import type { HudEffects } from '../../vfx/HudEffects';
import type { World } from '../../game/World';
import { stationColor, stationName, stationQuestIcon } from '../../game/stations/StationLayout';
import { stationIcon } from '../StationUpgradeCard';
import { eventVenueLevel } from '../../lte/content/eventVenue';
import type { EventContent } from '../../lte/content/types';
import { crateArt } from '../../lte/crateArt';
import type { EventEconomy } from '../../lte/economy/EventEconomy';
import type { TutorialManager } from '../../tutorial/TutorialManager';
import type { BoxOpening, EventReward, EventQuestView, QuestLane } from '../../lte/economy/EventReadModel';
import { questCopy } from '../../lte/questCopy';
import { mergeStarRewards } from '../../lte/starRewards';
import { HudDialog } from '../HudDialog';
import { HudInput } from '../HudInput';
import { HudKit, ink, itemTintOnPanel } from '../HudKit';
import { HudTile, tileSize } from '../hud/HudTile';
import { QuestCollectCard } from '../QuestCollectCard';
import { questProgressCard } from '../QuestProgressCard';
import { UpgradeHold } from '../UpgradeHold';
import { PlayArt } from './EventPlayArt';
import { EventInventoryPage } from './EventInventoryPage';
import { EventCardUpgradeReveal } from './EventCardUpgradeReveal';
import { EventRoster } from './EventRoster';
import { managerDialogWidth, managerPanel } from '../managers/ManagerDialogArt';
import { drawManagerCollection, eventManagerDetailHeight } from './EventManagerDetail';
import { collectorDetailHeight, collectorDetailWidth, CollectorPopout, drawCollectorDetail } from './CollectorManager';
import { eventStationDetailHeight } from './EventStationDetail';
import type { CurrencyCollectorState } from '../../../vendor/lte-runner/src/runtime/CurrencyCollectorRuntime';
import { offerWidth } from '../managers/ManagerOfferFace';
import { EventManagerSlots } from './EventManagerSlots';
import { EventStationBadges } from './EventStationBadges';
import { automationDialogHeight, drawAutomation } from './EventAutomation';
import { EventStationCard } from './EventStationCard';
import { EventStarFlights, rewardIcon } from './EventStarFlights';

const questWidth = 116;
import type { EventGoto } from './EventUiTypes';

export interface EventPlayHudOptions {
  tutorial: Pick<TutorialManager, 'needsEventStationWakeHint' | 'recordEventStationWake'>;
  kit: HudKit;
  uiRenderer: Renderer;
  economy: EventEconomy;
  content: EventContent;
  world: World;
  fx?: HudEffects;
  walletIcon(icon: 'ring' | 'cash-blue' | 'gem'): Container;
  fly(reward: EventReward, origin: Container): void;
  attachToPage?(page: Container): () => void;
  navigate(id: EventGoto): void;
  openBoost(): void;
}
const lanes: QuestLane[] = ['easy', 'medium', 'hard'];

export class EventPlayHud {
  readonly entries = new Container({ label: 'Event gameplay HUD' });
  readonly root = new Container({ label: 'Event play panels' });
  private readonly dock = new Container();
  private readonly dockArt;
  private readonly quests;
  private readonly dialog;
  private readonly art;
  private readonly badges;
  private readonly flights;
  private readonly reveal;
  private readonly events = new AbortController();
  private readonly hold = new UpgradeHold(this.events.signal);
  private readonly inventory;
  private readonly offer;
  private readonly offerArt;
  private offerKey = '';
  private readonly roster;
  private readonly cardUpgrade;
  private readonly field;
  private readonly managerSlots;
  private readonly trader;
  /** On-field payout callouts, one per collector manager of the event. */
  private readonly collectorPopouts = new Map<string, CollectorPopout>();
  private readonly gateCenter = new Vector3();
  private readonly tradeBubble = new Container({ label: 'Trade available', eventMode: 'none' });
  private readonly tradeMark;
  private hasTrader = false;
  private fieldRevision = -1;
  private markers?: GameMarkerManager;
  private readonly station;
  private readonly venue;
  private mode = '';
  private id = '';
  private revision = -1;
  private epoch = 0;
  private locale = -1;
  private dockKey = '';
  private sheetKey = '';
  private sheetGrowth = 0;
  private collectorHeight = 0;
  private updateCollectorTimer?: (seconds: number) => void;
  private updateCollectorDetail?: (state: CurrencyCollectorState) => void;
  private height = 690;
  private top = 0;
  private bottom = 0;
  private blocked = false;
  private receivedItem?: EventReward;
  private readonly questKeys = ['', '', ''];

  constructor(private readonly options: EventPlayHudOptions) {
    const { kit, economy, content, world } = options;
    this.venue = eventVenueLevel(content);
    this.field = eventFieldManagers(world, economy);
    this.managerSlots = new EventManagerSlots(world, economy, kit);
    this.trader = new TradeCart(world);
    for (const { id, role } of economy.model.managers) {
      if (role === 'collector' && content.managers.has(id))
        this.collectorPopouts.set(id, new CollectorPopout(kit, () => this.claimManagerCash(id)));
    }
    kit.panel(this.tradeBubble, 'panel', -14, -14, 28, 28);
    kit.icon(this.tradeBubble, 'event-trade', 0, -1, 15);
    this.tradeMark = kit.icon(this.tradeBubble, 'upgrade-marker', 11, -9, 11, 0xffffff);
    this.tradeBubble.visible = false;
    this.badges = new EventStationBadges(world, economy, kit);
    this.entries.addChild(this.managerSlots.root, this.badges.root, this.tradeBubble, this.dock);
    for (const popout of this.collectorPopouts.values()) this.entries.addChildAt(popout.root, this.entries.getChildIndex(this.dock));
    this.quests = lanes.map(() => {
      const root = this.entries.addChild(new Container());
      const face = root.addChild(new Container());
      return { root, art: new PlayArt(kit, face, new HudInput(root)) };
    });
    this.dockArt = new PlayArt(kit, this.dock.addChild(new Container()), new HudInput(this.dock));
    this.dialog = new HudDialog(kit, 'Event controls', 0.52, () => this.dialog.close(), () => this.roster.clearPortrait());
    this.offer = new HudDialog(kit, t('Confirm manager upgrade'), 0.52, () => this.offer.close());
    this.offerArt = new PlayArt(kit, this.offer.face, this.offer.input);
    this.root.addChild(this.dialog.root);
    this.art = new PlayArt(kit, this.dialog.face, this.dialog.input);
    this.flights = new EventStarFlights(kit, options.walletIcon);
    this.root.addChild(this.flights.root);
    this.reveal = new EventBoxReveal(
      kit,
      options.uiRenderer,
      r => this.rewardCard(r),
      (reward, source) => {
        this.receivedItem = reward;
        this.show('received-item', '', source);
      }, options.fly
    );
    this.root.addChildAt(this.reveal.root, this.root.getChildIndex(this.dialog.root));
    this.inventory = new EventInventoryPage(kit, economy, content, slot => this.stationName(slot),
      page => options.attachToPage?.(page) ?? (() => {}),
      (kind,id,source) => this.show(kind === 'managers' ? 'manager' : 'station-card',id,source));
    this.root.addChildAt(this.inventory.root, this.root.getChildIndex(this.dialog.root));
    this.root.addChild(this.offer.root);
    this.cardUpgrade = new EventCardUpgradeReveal(kit, world, options.fx);
    this.root.addChild(this.cardUpgrade.root);
    this.roster = new EventRoster(
      world, economy,
      content,
      (page, id) => this.show(page, id),
      (id) => this.options.navigate(id),
      shots => this.cardUpgrade.play(shots)
    );
    this.station = new EventStationCard(
      kit,
      economy,
      this.hold,
      (id) => this.route(id),
      (receipt, x, y) => {
        const slot = economy.model.stations.findIndex((s) => s.id === receipt.stationId);
        if (slot < 0) return;
        const origin = this.badges.origin(slot);
        if (options.fx) this.station.popout.playUpgrade(options.fx, x, y, false, this.hold.repeatIndex);
        if (!receipt.stars.length) return;
        this.flights.play(
          mergeStarRewards(receipt.stars),
          Math.min(350, Math.max(40, origin.x)),
          Math.min(this.height - 55, Math.max(this.top + 165, origin.y)),
          (r) => this.rewardName(r)
        );
      },
      () => {
        this.epoch++;
      }
    );
  }

  setMarkers(markers: GameMarkerManager) {
    this.markers = markers;
    this.badges.markers = markers;
    this.station.markers = markers;
  }
  get inventoryOpen() { return !!this.inventory.kind; }
  get stationPanel() { return this.station.popout.panel; }
  dismissStation() {
    if (this.mode !== 'station') return;
    this.hold.cancel();
    this.station.popout.hide();
    this.mode = '';
    this.id = '';
    this.options.world.focusStation();
  }
  get busy() {
    return !!this.inventory.kind || this.dialog.modal.open || this.reveal.active || this.cardUpgrade.active;
  }
  get revealing() {
    return this.reveal.active;
  }
  private stationName(slot: number) {
    return stationName(this.venue, slot);
  }
  private managerName(id: string) {
    const {content} = this.options;
    const member = content.managers.get(id);
    return member ? castName(content.skin, member) : t('Manager');
  }
  private rewardName(r: EventReward) {
    if (r.kind === 'manager' || r.kind === 'manager-card') return this.managerName(r.id!);
    if (r.kind === 'station-card') {
      const s = this.options.economy.model.stations.find((st) => st.id === r.id);
      return t('{name} card', { name: s ? this.stationName(s.slot) : t('Station') });
    }
    return r.kind === 'blue-cash' ? t('Blue cash') : r.kind === 'event-rings' ? t('Rings') : t('Gems');
  }
  private show(mode: string, id = '', source?: Container) {
    if (mode === 'offer') {
      this.offerKey = '';
      if (!this.offer.modal.open) this.offer.open(this.dialog.input.get('upgrade'));
      return;
    }
    this.offer.closeImmediately();
    this.hold.cancel();
    this.mode = mode;
    this.id = id;
    this.epoch++;
    if (mode === 'station') {
      this.dialog.closeImmediately();
      this.station.popout.open();
    } else {
      this.station.popout.hide();
      this.dialog.open(source);
    }
  }
  private route(id: EventGoto) {
    this.dismiss();
    this.options.navigate(id);
  }
  goto(id: EventGoto) {
    const { model } = this.options.economy;
    if (id === 'quests') return this.dismiss();
    if (id === 'earn-rings') {
      this.dismiss();
      const station =
        model.stations.find((s) => s.state === 'ready') ?? model.stations.find((s) => s.state === 'running');
      this.options.world.focusStation(station?.slot);
      return;
    }
    if (id.startsWith('station:')) {
      const station = model.stations.find((s) => s.id === id.slice(8));
      if (!station) return;
      this.options.world.focusStation(station.slot);
      this.show('station', station.id);
      return;
    }
    if (id.startsWith('manager:')) {
      this.inventory.open('managers');
      this.show('manager', id.slice(8));
      return;
    }
    if (id === 'managers' || id === 'station-cards') {
      this.inventory.open(id);
    }
  }
  private upgradeBadge?: number;
  readonly taps = {
    markerAt: (x: number, y: number) => {
      const hit = !this.blocked && !this.busy ? this.badges.at(x, y) : undefined;
      this.upgradeBadge = hit?.upgrade ? hit.slot : undefined;
      if (hit || this.blocked || this.busy) return hit?.slot;
      const {world} = this.options;
      return world.plaza?.dense?.sleepers?.hit(x, y, this.height, world.camera, world.gate.offsetX, world.gate.offsetZ);
    },
    open: (slot: number) => {
      if (this.blocked || this.busy) return;
      const s = this.options.economy.model.stations[slot];
      if (!s) return;
      if (this.upgradeBadge !== slot && this.options.economy.restingLoads[slot] > 0) {
        if (this.options.economy.sendManualTrip(slot)) this.options.tutorial.recordEventStationWake();
      } else this.goto(`station:${s.id}`);
      this.upgradeBadge = undefined;
    },
    dismiss: () => { if (!this.cardUpgrade.active) this.dismiss(); },
    fieldActionAt: (x: number, y: number) => {
      if (this.busy || this.blocked) return;
      const offerId = this.options.economy.model.trade.offer?.id;
      if (offerId && this.trader.hit(x, y, this.height)) return () => {
        if (this.busy || this.blocked || this.options.economy.model.trade.offer?.id !== offerId) return;
        this.route('trade');
      };
      const slot = this.managerSlots.at(x, y, this.height);
      const hit = slot ? { location: 'station' as const, id: slot } : this.field.at(x, y, this.height);
      if (hit) return () => {
        if (this.busy || this.blocked) return;
        const dialog = eventManagerDialog(hit, this.options.economy.model.stations);
        if (dialog) this.show(dialog.page, dialog.id);
      };
    },
  };
  dismiss() {
    this.cardUpgrade.close();
    this.dismissPanels();
  }
  private dismissPanels() {
    this.hold.cancel();
    this.station.popout.hide();
    this.reveal.close();
    this.offer.closeImmediately();
    this.dialog.closeImmediately();
    this.inventory.close();
    this.mode = '';
    this.id = '';
    this.receivedItem = undefined;
    this.options.world.focusStation();
  }

  revealBox(box: BoxOpening) {
    this.dismiss();
    this.reveal.open(box);
  }
  private claim(q: EventQuestView) {
    if (!q.claimable) {
      const { economy, content } = this.options;
      this.route(questCopy(q, content, economy.model.stations).guide as EventGoto);
      return;
    }
    const claim = this.options.economy.claimQuest(q.lane);
    if (!claim) return;
    playSound('questClaim');
    const rewards = [...(claim.box?.rewards ?? [])];
    if (claim.managerUnlocked)
      rewards.push({ kind: 'manager', id: claim.managerUnlocked, amount: new BigNumber('1') });
    if (rewards.length)
      this.revealBox({ boxId: claim.box?.boxId ?? '', boxKind: claim.box?.boxKind ?? 'GoalBronze', rewards });
  }
  private drawQuests() {
    const { content, economy } = this.options;
    lanes.forEach((lane, i) => {
      const q = economy.model.quests[lane],
        { root, art } = this.quests[i];
      root.visible = !!q;
      if (!q) return;
      // Figma "HUD/Event quest": three 116 × 54 cards 6 apart from x 15, 89 under the safe top.
      root.position.set(inlineX(390, 15 + 122 * i, questWidth), this.top + 89);
      const key = [q.id, q.claimable, q.progress.toSaveString(), q.target.toSaveString()].join('/');
      if (key === this.questKeys[i]) return;
      this.questKeys[i] = key;
      art.clear();
      const view = questCopy(q, content, economy.model.stations);
      const reward = q.reward.boxKind ? crateArt(q.reward.boxKind).icon : 'manager-cards';
      const { kit, face } = art;
      let collect: QuestCollectCard | undefined;
      if (q.claimable) {
        collect = new QuestCollectCard(face, kit, questWidth, 54, false, '1', 0.6, true, reward);
      } else {
        const tint = itemTintOnPanel(view.icon);
        const { setCount, setFill } = questProgressCard(face, kit, questWidth, 54, false, view.title,
          { icon: view.icon, tint }, reward);
        setCount(formatRings(q.progress) + ' / ' + formatRings(q.target));
        setFill(q.fraction);
      }
      art.input.set(
        lane,
        { x: 0, y: 0, width: questWidth, height: 54 },
        {
          label: q.claimable ? t('Collect {name}', { name: view.title }) : view.title,
          activate: () => {
            const current = economy.model.quests[lane];
            if (current?.id === q.id) this.claim(current);
          },
          press: (down) => {
            if (collect) collect.press(down);
            else face.y = down ? 2 : 0;
          },
        }
      );
      art.input.end();
    });
  }
  private drawDock(dock: EventDockLayout) {
    const art = this.dockArt;
    const marks = ['event:shop', 'event:managers', 'event:station-cards'].map(id => !!this.markers?.state(id).count);
    const key = [dock.shopX, dock.shopY, dock.managerX, dock.managerY, dock.stationX, dock.stationY, ...marks].join('/');
    if (key === this.dockKey) return;
    this.dockKey = key;
    art.clear();
    const half = tileSize / 2;
    const buttons = [
      { id: 'shop', name: t('Shop'), x: dock.shopX, y: dock.shopY, open: () => this.route('shop:boxes') },
      { id: 'managers', name: t('Managers'), x: dock.managerX - half, y: dock.managerY - half, open: () => this.goto('managers') },
      { id: 'station-cards', name: t('Stations'), x: dock.stationX - half, y: dock.stationY - half, open: () => this.goto('station-cards') },
    ];
    buttons.forEach((button, index) => {
      // HUD tiles "Shop", "Managers" and "Stations", as in the campaign columns, with the "!" alert when marked.
      const shop = button.id === 'shop';
      const tile = shop ? new HudTile(art.kit, 'shop', { alias: 'shop', extent: 46, tint: ink })
        : new HudTile(art.kit, 'plain', { alias: button.id === 'managers' ? 'people' : 'station-renovations', extent: 32, tint: ink });
      art.face.addChild(tile.root).position.set(button.x, button.y);
      tile.setCorner(marks[index] && 'action');
      art.input.set(button.id, { x: button.x, y: button.y, width: tileSize, height: tileSize }, {
        label: button.name, activate: button.open, press: down => { tile.root.y = button.y + (down ? 2 : 0); },
      });
    });
    art.input.end();
  }
  private describeReward(r: EventReward): RewardTileArt {
    const { economy } = this.options;
    const station = r.kind === 'station-card' ? economy.model.stations.find(s => s.id === r.id) : undefined;
    const art = station && stationQuestIcon(this.venue, station.slot);
    return {
      name: this.rewardName(r), icon: art?.icon ?? rewardIcon(r.kind), tint: art?.tint,
      badge: r.kind === 'manager' ? t('New') : '×' + formatRings(r.amount),
    };
  }
  /** A box reward on the reveal's cards: a manager at its own balance rarity, anything else on its reward tile. */
  private rewardCard(r: EventReward): EventRewardCard {
    const { economy, content } = this.options;
    const binding = r.kind === 'manager' || r.kind === 'manager-card' ? content.managers.get(r.id!) : undefined;
    const reward = r.kind === 'manager' ? t('New') : '\u00d7' + formatRings(r.amount);
    if (binding) {
      const manager = economy.model.managers.find(m => m.id === binding.characterId)!;
      return { manager: {
        name: this.rewardName(r), art: binding.art, reward,
        rarity: manager.rarity, level: manager.level,
        stationIcon: eventManagerScopeIcon(this.venue, binding),
      } };
    }
    return { tile: this.describeReward(r) };
  }
  private drawReceivedItem(reward: EventReward) {
    const { face, kit } = this.art;
    if ((reward.kind === 'manager' || reward.kind === 'manager-card' || reward.kind === 'station-card') && reward.id) {
      this.roster.drawDetail(this.art, reward.kind === 'station-card' ? 'station-card' : 'manager', reward.id, true);
    } else {
      const item = this.describeReward(reward);
      rewardTile(kit, face, item, 84).position.set(128, 78);
      const info = reward.kind === 'blue-cash' ? t('Level up event managers and station cards.')
        : reward.kind === 'event-rings' ? t('Spend rings to upgrade stations in this event.')
        : t('Spend gems in the campaign and event shops.');
      this.art.text(info, 170, 212, 15, 292);
    }
  }
  private claimManagerCash(id: string) {
    if (this.options.economy.claimManagerCash(id)) playSound('blueCashCollect');
  }

  private drawCollectorSheet(payout: CurrencyCollectorState) {
    const { economy, content } = this.options;
    const manager = economy.model.managers.find(item => item.id === payout.characterId);
    const binding = content.managers.get(payout.characterId);
    const levels = economy.runtime.characterById.get(payout.characterId)?.currencyCollector?.levels;
    const maximum = levels?.at(-1);
    if (!manager?.owned || !binding || !maximum) return false;
    const next = levels?.[payout.level];
    const width = collectorDetailWidth;
    const key = 'collector/' + this.epoch + '/' + economy.model.revision + '/' + payout.claimable;
    if (this.sheetKey !== key) {
      this.sheetKey = key;
      this.art.clear();
      const title = this.managerName(payout.characterId);
      ({ update: this.updateCollectorDetail, height: this.collectorHeight } = drawCollectorDetail(this.art, {
        title, artId: binding.art, manager, payout, next, maximum, cash: economy.model.wallets.blueCash,
        claim: () => this.claimManagerCash(payout.characterId), upgrade: () => this.roster.upgradeManager(manager),
      }));
      this.dialog.closeButton(inlineX(width, 301), 27, t('Close {name}', { name: title }), () => this.dialog.close());
      this.art.input.end();
    } else this.updateCollectorDetail?.(payout);
    // The drawn sheet knows its height once wrapped stat copy has been measured.
    this.dialog.layout(width, this.collectorHeight || collectorDetailHeight(manager, next, payout.claimable), this.height, this.top, this.bottom);
    return true;
  }

  private updateCollectorPopouts(height: number) {
    if (!this.collectorPopouts.size) return;
    const { gate, camera } = this.options.world;
    const gateX = (1 + this.gateCenter.set(gate.offsetX, gate.height / 2, gate.offsetZ).project(camera).x) * 195;
    for (const [id, popout] of this.collectorPopouts) {
      const point = !this.blocked && !this.busy ? this.field.wallManagerHead(id) : undefined;
      const payout = point && this.options.economy.runtime.collectors.getState(id);
      if (point && payout) {
        const x = (1 + point.x) * 195, y = (1 - point.y) * height / 2;
        if (x >= 0 && x <= 390 && y >= this.top + 57 && y <= height - this.bottom) {
          popout.update(payout, x, y, this.locale, gateX);
          continue;
        }
      }
      popout.root.visible = false;
    }
  }

  private drawSheet() {
    // Keep the purchased comparison on screen during the cheer, before the station reveal.
    if (this.cardUpgrade.waitingForStation) return;
    const { model } = this.options.economy,
      station = model.stations.find((s) => s.id === this.id);
    const received = this.mode === 'received-item' ? this.receivedItem : undefined;
    // Station card dialogs share the event Manager dialog's frame.
    const managerFrame = this.mode === 'manager' || (this.mode === 'station-card' && !!station?.card);
    const width = managerFrame ? managerDialogWidth : 340;
    const data = this.mode === 'station-card' ? station?.card : model.managers.find(m => m.id === this.id);
    let height = 390;
    if (received) height = received.id ? 324 : 255;
    else if (this.mode === 'automation' && station) height = automationDialogHeight(station);
    else if ((data?.blockedBy === 'locked' && this.mode !== 'manager') || data?.blockedBy === 'max-level') height = 324;
    const collector = this.mode === 'manager' && data?.blockedBy !== 'locked'
      ? this.options.economy.runtime.collectors.getState(this.id) : null;
    if (collector && this.drawCollectorSheet(collector)) return;
    if (this.mode === 'manager') {
      const character = this.options.economy.runtime.characterById.get(this.id);
      const manager = model.managers.find(item => item.id === this.id);
      if (character && manager) height = eventManagerDetailHeight(character, manager);
    }
    if (this.mode === 'station-card' && station?.card) height = eventStationDetailHeight(this.options.economy, station, station.card);
    if (collector) height += 52;
    // A Manager or station card sheet grows by however much its wrapped stat copy needed when it was last drawn.
    if (managerFrame) height += this.sheetGrowth;
    this.dialog.layout(width, height, this.height, this.top, this.bottom);
    const key = this.epoch + '/' + model.revision + '/' + !!collector?.claimable;
    if (key === this.sheetKey) {
      if (collector) this.updateCollectorTimer?.(collector.remainingSeconds);
      return;
    }
    this.sheetKey = key;
    this.updateCollectorTimer = undefined;
    this.art.clear();
    const title = received ? this.rewardName(received)
      : station ? (this.mode === 'automation' ? t('Automate') : this.stationName(station.slot)) : this.managerName(this.id);
    const panel = managerFrame ? managerPanel(this.art.kit, this.art.face, height, title) : undefined;
    if (!panel) this.art.kit.dialogPanel(this.art.face, 0, width, height, title);
    this.dialog.closeButton(inlineX(width, width - (managerFrame ? 29 : 34)), managerFrame ? 25 : 32, t('Close {name}', { name: title }), () => this.dialog.close());
    if (received) this.drawReceivedItem(received);
    else if (this.mode === 'automation' && station) {
      drawAutomation(this.art, this.options.economy, station, id => this.route(id),
        () => {
          this.goto(`station:${station.id}`);
          if (station.automation.state === 'needs-station-level') this.station.popout.suggestPurchase();
        }, () => this.dismiss());
    } else {
      const grown = this.roster.drawDetail(this.art, this.mode, this.id) ?? 0;
      if (panel && grown !== this.sheetGrowth) {
        height += grown - this.sheetGrowth;
        this.sheetGrowth = grown;
        panel.resize(height);
        this.dialog.layout(width, height, this.height, this.top, this.bottom);
      }
      if (collector) {
        this.updateCollectorTimer = drawManagerCollection(this.art, collector, height - 62, () => this.claimManagerCash(collector.characterId));
        this.updateCollectorTimer?.(collector.remainingSeconds);
      }
    }
    this.art.input.end();
  }
  update(dt: number, height: number, scale: number, top: number, bottom: number, dock: EventDockLayout, blocked: boolean) {
    const languageChanged = this.locale !== localeRevision();
    this.locale = localeRevision();
    if (languageChanged) {
      this.questKeys.fill('');
      this.dockKey = this.sheetKey = this.offerKey = '';
      this.revision = -1;
    }
    const layout = languageChanged || height !== this.height || top !== this.top || bottom !== this.bottom;
    this.height = height;
    this.top = top;
    this.bottom = bottom;
    this.blocked = blocked;
    this.updateCollectorPopouts(height);
    if (blocked || this.busy) this.dismissStation();
    this.tradeBubble.visible = this.hasTrader;
    if (this.tradeBubble.visible) {
      this.tradeMark.visible = !!this.markers?.state('event:trade').count;
      const point = this.trader.project(height, 1.85);
      this.tradeBubble.position.set(point.x, point.y);
    }
    this.flights.root.visible = !this.reveal.active;
    if (this.reveal.active) {
      this.reveal.update(dt, height, top, bottom);
      if (this.dialog.modal.open) {
        this.drawSheet();
        this.dialog.update(dt);
      }
      return;
    }
    this.managerSlots.update(height);
    this.badges.update(dt, height, this.options.tutorial.needsEventStationWakeHint, top, bottom, blocked || this.busy);
    this.drawDock(dock);
    const revision = this.options.economy.model.revision;
    if (revision !== this.revision || layout) {
      this.drawQuests();
      this.revision = revision;
    }
    if (blocked) {
      this.hold.cancel();
      return;
    }
    if (this.cardUpgrade.waitingForStation && !this.roster.portrait.jumping) {
      this.dismissPanels();
      this.cardUpgrade.showStation();
    }
    this.cardUpgrade.update(dt, height, top, bottom);
    this.inventory.update(dt, height, scale, top, bottom);
    this.hold.update(dt);
    if (this.mode === 'station') {
      const s = this.options.economy.model.stations.find((item) => item.id === this.id);
      if (s) {
        const popout = this.station.popout;
        const key = 'station/' + this.epoch + '/' + revision;
        if (this.sheetKey !== key) {
          this.sheetKey = key;
          this.station.draw(
            s,
            this.stationName(s.slot),
            stationColor(this.venue, s.slot),
            stationIcon(this.venue, s.slot),
            () => this.dismiss()
          );
        }
        popout.layout(scale, this.top + 150, this.height - this.bottom - 92);
        popout.animate(dt);
        const p = this.options.world.stationScreenPosition(s.slot);
        if (p) {
          const y = ((1 - p.y) * height) / 2 - 12,
            x = (p.x + 1) * 195;
          popout.placeAtStation(x, y);
        }
      }
    } else if (this.dialog.modal.open) {
      this.drawSheet();
      this.dialog.update(dt);
    }
    if (this.offer.modal.open) {
      const key = this.id + '/' + revision;
      if (key !== this.offerKey) {
        this.offerKey = key;
        this.offerArt.clear();
        this.roster.drawDetail(this.offerArt, 'offer', this.id);
        this.offer.closeButton(inlineX(offerWidth, 301), 25, t('Cancel upgrade'), () => this.offer.close());
        this.offer.input.end();
      }
      this.offer.layout(offerWidth, this.roster.offerFaceHeight, height, top, bottom);
      this.offer.update(dt);
    }
    this.flights.update(dt, dock);
  }
  beforeWorldRender(renderer: WebGPURenderer, dt: number) {
    this.roster.portrait.render(renderer, dt);
    const {trade, revision} = this.options.economy.model;
    const available = !!trade.offer;
    this.trader.place(available);
    const visitor = available ? this.trader.porter : undefined;
    if (available !== this.hasTrader || this.fieldRevision !== revision) {
      this.field.refresh(visitor);
      this.hasTrader = available;
      this.fieldRevision = revision;
    }
    this.field.place(visitor);
  }
  renderOverlayScene(renderer: WebGPURenderer, dt: number) {
    return this.reveal.render(renderer, dt);
  }
  destroy() {
    this.station.popout.input.destroy();
    this.field.destroy();
    for (const popout of this.collectorPopouts.values()) popout.destroy();
    this.trader.destroy();
    this.reveal.destroy();
    this.events.abort();
    this.offer.destroy();
    this.dialog.destroy();
    this.inventory.destroy();
    this.cardUpgrade.destroy();
    this.roster.destroy();
    this.dockArt.input.destroy();
    this.quests.forEach((q) => q.art.input.destroy());
    this.entries.destroy({ children: true });
    this.root.destroy({ children: true });
  }
}
