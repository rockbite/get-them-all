import type { CampaignMiniOffers } from '../game/offers/CampaignMiniOffers';
import { MiniOfferHud } from './MiniOfferHud';
import { StoredBoostHud } from './StoredBoostHud';
import { hudBottomInset } from './hudBottomInset';
import { DailyQuestsHud } from './daily-quests/DailyQuestsHud';
import { dailyQuestMarkers } from '../game-markers/dailyQuestMarkers';
import type { SupplyRunHud } from './offers/SupplyRunHud';
import type { CampaignRanks } from '../accounts/CampaignRanks';
import { campaignRankUnlockLevel, globalRankUnlockCity } from '../shared/campaignLeaderboard';
import { CampaignLeaderboard } from './campaign/CampaignLeaderboard';
import { CampaignProgressBar } from './campaign/CampaignProgressBar';
import { LeaderboardButton } from './campaign/LeaderboardButton';
import { localeRevision } from '../localization';
import type { OfflineEventEntry } from '../debug/OfflineEventEntry';
import type { CampaignEventEntry } from './lte/CampaignEventEntry';
import type { UiViewport } from './UiViewport';
import { GameMarkerManager, type GameMarkerProvider } from '../game-markers/GameMarkerManager';
import { upgradeMarkerProviders } from '../game-markers/upgradeMarkers';
import { StationUpgradeMarkers } from './StationUpgradeMarkers';
import type { HudPlatform } from './HudPlatform';
import { VenueArrival } from './VenueArrival';
import { HudEntryTransition } from './HudEntryTransition';
import { AdOfferHud } from './AdOfferHud';
import { BalloonOfferButton } from './BalloonOfferButton';
import type { PlayerMenu } from './player/PlayerMenu';
import type { HudEffects } from '../vfx/HudEffects';
import { Container } from 'pixi.js';
import { CityMapDialog, type CampaignStop } from './CityMapDialog';
import type { VaultHud } from './vault/VaultHud';
import { CityMapEntry } from './CityMapEntry';
import type { GameSession } from '#rules/GameSession';
import type { Quest, QuestDestination } from '#rules/economy/Quests';
import type { BigNumber } from '../game-data/BigNumber';
import { formatRings } from '../game-data/formatAmount';
import { AdBreakDialog, type AdBreakOffer, type AdBreakPage, type RewardOffer } from './AdBreakDialog';
import { RateUsDialog, rateUsDestination } from './RateUsDialog';
import type { StoreReviewService } from '../platform/store-review/StoreReviewService';
import { HudModal } from './HudModal';
import type { LegacyCatchUpDialog } from './LegacyCatchUpDialog';
import { campaignAwayCardSource } from './campaign/campaignAwayCardSource';
import { AwayCard } from './AwayCard';
import { GateFeedback, type CrankHint } from './GateFeedback';
import { IncomeBoostHud } from './IncomeBoostHud';
import type { HudKit } from './HudKit';
import { tileSize } from './hud/HudTile';
import { hudColumns, lowestSlotTop, stackColumn, type StackedTile } from './hud/hudColumns';
import { doorDockTop } from './hud/doorDockArt';
import { LevelCompleteDialog, type VenueReward } from './LevelCompleteDialog';
import { RingFlyout } from './RingFlyout';
import { RescueRewardReturn } from './minigame/RescueRewardReturn';
import { QuestClaimMotion } from './QuestClaimMotion';
import { QuestTrack } from './QuestTrack';
import { TopBar } from './TopBar';
import { GeneralUpgradesDialog } from './GeneralUpgradesDialog';
import { UpgradeShop } from './UpgradeShop';

/**
 * Lays the HUD's parts out and passes them the frame. Each part draws itself
 * from the session. The tutorial says which parts the player has reached.
 */
export class GameHud {
  readonly root = new Container();
  private readonly layers = this.root.addChild(new Container());
  private readonly arrival: VenueArrival;
  private readonly venueEntries = new HudEntryTransition();
  private catchUp?: LegacyCatchUpDialog;
  private rateUs?: RateUsDialog;
  private checkRateUs?: (stationIndex: number) => void;
  private eventEntry?: CampaignEventEntry;
  private offlineEventEntry?: OfflineEventEntry;
  readonly topBar: TopBar;
  private boxShop?: {
    root: Container; entries: Container; premiumPresentation: Container; readonly holdingGoldenDoorReveal: boolean; readonly showingGoldenDoor: boolean; readonly open: boolean; readonly reveal: { readonly active: boolean };
    openBoxes(): void;
    openGemShop(): void;
    openCashOffers(): void;
    openRingOffers(): void;
    close(): void;
    readonly column: { readonly shop: StackedTile; readonly gift: StackedTile; readonly starter: StackedTile };
    update(dt: number, height: number, scale: number, top: number, bottom: number, blocked: boolean): void;
    venueReward(): VenueReward;
    readonly markerProviders: readonly GameMarkerProvider[];
    bindMarkers(markers: GameMarkerManager): void;
    destroy(): void;
  };
  managers?: {
    root: Container; entries: Container; readonly open: boolean; readonly pageOpen: boolean;
    readonly entryShown: boolean; readonly place: { x: number; y: number };
    inspect: import('./rewards/RewardDetails').InspectManager;
    openRoster(): void;
    returnToVenue(): void;
    update(dt: number, height: number, scale: number, top: number, bottom: number, blocked: boolean): void;
    destroy(): void;
  };
  private stop: CampaignStop;
  private readonly cityMap: CityMapDialog;
  private readonly leaderboard?: CampaignLeaderboard;
  private readonly rankButton?: LeaderboardButton;
  private readonly mapEntry: CityMapEntry;
  private readonly dailyQuests: DailyQuestsHud;
  private supplyRun?: SupplyRunHud;
  private vault?: VaultHud;
  private readonly progressBar: CampaignProgressBar;
  private readonly questTrack: QuestTrack;
  private readonly flyout: RingFlyout;
  private readonly gemFlyout: RingFlyout;
  private readonly puzzleReward: RescueRewardReturn;
  private readonly away: AwayCard;
  private readonly adOffers?: AdOfferHud;
  private adDialog?: AdBreakDialog;
  adOfferPreview?: AdBreakOffer;
  private readonly feedback: GateFeedback;
  private readonly boost: IncomeBoostHud;
  private readonly miniOffer?: MiniOfferHud;
  private readonly storedBoosts: StoredBoostHud;
  private readonly balloonOffer: BalloonOfferButton;
  readonly markers: GameMarkerManager;
  readonly stationMarkers: StationUpgradeMarkers;
  private readonly shop: UpgradeShop;
  private readonly general: GeneralUpgradesDialog;
  private readonly levelComplete: LevelCompleteDialog;
  /** The Finish claim can offer a bonus before the next venue arrives. */
  beforeNextVenue?: (completedLevel: number, continueToVenue: () => void) => boolean;
  /** The session revision the currency counters were last written for. */
  private revision = -1;
  private progressRevision = -1;
  private finishFocused = false;
  private readonly invalidateInsets = () => { this.width = 0; };
  private readonly detachScreenTap: () => void;
  private tutorialRevision = -1;
  private languageRevision = -1;
  private width = 0;
  private height = 0;
  private top = 0;
  private bottom = 0;

  constructor(private readonly host: HTMLElement, viewport: UiViewport, private readonly game: GameSession, private readonly kit: HudKit, private readonly fx: HudEffects, private readonly platform?: HudPlatform, crankHint?: CrankHint, readonly playerMenu?: PlayerMenu, private readonly ranks?: CampaignRanks, miniOffers?: CampaignMiniOffers) {
    this.root.visible = false;
    // A tap can open or close a full-screen page before the next particle frame.
    viewport.stage.addChild(fx.tapLayer);
    fx.tapLayer.zIndex = 1;
    this.detachScreenTap = viewport.onScreenTap((x, y) => fx.play('button-tap', x, y, 0.8, 0.8));
    host.addEventListener('hud-insets', this.invalidateInsets);
    this.stop = game.cityPosition();
    this.cityMap = new CityMapDialog(kit, this.stop, location => game.cityPosition(location, 0), () => game.data.doorPassages);
    this.mapEntry = new CityMapEntry(kit, this.stop, source => {
      this.shop.clearCards();
      this.cityMap.open(source);
    });
    this.venueEntries.addChild(this.mapEntry.root);
    if (ranks) {
      const board = this.leaderboard = new CampaignLeaderboard(kit, ranks);
      const openBoard = () => {
        this.root.addChild(board.root);
        board.open(this.stop.displayedCity >= globalRankUnlockCity);
      };
      this.rankButton = new LeaderboardButton(kit, false, () => {
        this.shop.clearCards();
        const prompted = playerMenu?.showStandingsProfile(true, undefined, confirmed => { if (confirmed) openBoard(); });
        if (!prompted) openBoard();
      });
      this.venueEntries.addChild(this.rankButton.root);
      this.root.addChild(board.root);
    }
    this.topBar = new TopBar(kit, () => {
        if (!this.boxShop || !game.shopUnlocked) return this.earnRings();
        this.shop.clearCards();
        this.managers?.returnToVenue();
        this.boxShop.openRingOffers();
      }, () => {
        this.shop.clearCards();
        this.managers?.returnToVenue();
        if (this.boxShop && game.shopUnlocked) this.boxShop.openCashOffers();
        else {
          game.world.focusWheel();
          this.questTrack.focusQuest(game.quests.active().find(quest => game.questReward(quest).currency === 'cash'));
        }
      }, () => {
        this.shop.clearCards();
        if (this.boxShop && game.shopUnlocked) this.boxShop.openGemShop();
        else this.earnGems(game.run.stationLevels.findIndex((_, i) => !!game.run.nextStar(i)));
      }, playerMenu ? () => {
        if (game.levelFinished || game.away.report) return;
        playerMenu.toggle();
      } : undefined);
    const claimMotion = new QuestClaimMotion(this.topBar.gem, balance => {
      this.topBar.setGems(this.questTrack.motion.active ? balance : formatRings(game.data.gems));
      this.topBar.popGem();
    });
    this.progressBar = new CampaignProgressBar(kit);
    this.questTrack = new QuestTrack(game, kit, fx, claimMotion, this.finishLevel, this.guideQuest, () => this.boxShop?.venueReward());
    this.flyout = new RingFlyout(kit, this.topBar.ring);
    this.gemFlyout = new RingFlyout(kit, this.topBar.gem, 'gems');
    this.puzzleReward = new RescueRewardReturn(this.gemFlyout);
    this.layers.addChild(this.puzzleReward.root);
    // The door's feedback takes `game.onReward`: it shows what each walker paid.
    this.feedback = new GateFeedback(game, kit, crankHint);
    const rewarded = () => platform?.rewarded ?? window.getThemOutRewardedAds;
    const openVideoOffer = (offer: RewardOffer, source?: Container) => this.showAdBreak(offer, {}, source);
    this.boost = new IncomeBoostHud(game, kit, fx, rewarded, openVideoOffer);
    this.balloonOffer = BalloonOfferButton.campaign(game, kit, rewarded, openVideoOffer);
    this.markers = new GameMarkerManager(this.markerProviders());
    window.addEventListener('pageshow', this.markers.requestRefresh);
    this.stationMarkers = new StationUpgradeMarkers(game, kit, this.markers);
    this.general = new GeneralUpgradesDialog(game, kit, fx, this.markers,
      rewarded, openVideoOffer, price => {
        miniOffers?.noteGemShortage(price);
        this.boxShop?.openGemShop();
      });
    this.shop = new UpgradeShop(viewport, game, kit, fx, this.markers, this.boost, this.earnRings,
      source => this.general.open(source), target => !!playerMenu?.open || target === this.topBar.menuButton,
      index => this.checkRateUs?.(index));
    this.dailyQuests = new DailyQuestsHud(game, kit, viewport.renderer, this.topBar, this.markers,
      () => this.shop.clearCards(), family => {
        if (family === 'manager' || (family === 'boxes' && game.inventory.availableGifts.length)) this.managers?.openRoster();
        else if (family === 'boxes') this.boxShop?.openBoxes();
        else if (family === 'venue') this.general.open();
      });
    this.venueEntries.addChild(this.dailyQuests.entry);
    this.arrival = new VenueArrival(kit, game, this.layers);
    this.root.addChild(this.arrival.root);
    this.root.addChild(this.dailyQuests.revealRoot);
    this.levelComplete = new LevelCompleteDialog(kit, () => this.arrival.open());
    this.away = new AwayCard(kit, campaignAwayCardSource(game, rewarded, platform?.ticketStore), this.flyRings);
    this.layers.addChild(this.stationMarkers.root, this.feedback.root, this.topBar.root, this.progressBar.root, this.questTrack.root, this.boost.root, this.balloonOffer.root, this.venueEntries, this.shop.root, this.general.root, this.cityMap.root, this.levelComplete.root, fx.root, this.away.root, this.flyout.root, this.gemFlyout.root, this.dailyQuests.root);
    if (platform?.ticketStore || platform?.noAdsOffer) {
      this.adOffers = new AdOfferHud(kit, source => {
        const offer = this.adOfferPreview ?? platform.noAdsOffer;
        if (offer) this.showAdBreak('offer', offer, source);
      });
      this.venueEntries.addChild(this.adOffers.root);
    }
    this.storedBoosts = new StoredBoostHud(game, kit);
    if (miniOffers) {
      this.miniOffer = MiniOfferHud.campaign(miniOffers, kit, rewarded, openVideoOffer);
      this.venueEntries.addChild(this.miniOffer.root);
    }
    this.venueEntries.addChild(this.storedBoosts.entry);
    this.layers.addChild(this.storedBoosts.dialog.root);
    game.onLevelStarted = () => this.setLevel();
    game.onQuestCollected = this.questTrack.celebrate.bind(this.questTrack);
  }

  renderEventReveal(renderer: import('three/webgpu').WebGPURenderer, dt: number) {
    return this.dailyQuests.render(renderer, dt) || (this.eventEntry?.renderOverlayScene(renderer, dt) ?? false);
  }

  get leaderboardCoversVenue() {
    return this.root.visible && this.root.renderable && !!this.leaderboard?.isOpen;
  }

  private markerProviders() {
    return [...upgradeMarkerProviders(this.game), ...dailyQuestMarkers(this.game), ...this.boxShop?.markerProviders ?? [], { id: 'event:entry',
      evaluate: () => ({ count: this.eventEntry?.markerCount() ?? 0 }) }];
  }

  attachRateUs(prompts: StoreReviewService, platformBlocked: () => boolean) {
    const dialog = this.rateUs = new RateUsDialog(this.kit, confirmed => prompts.finish(confirmed), rateUsDestination(this.platform?.support));
    this.root.addChild(dialog.root);
    this.checkRateUs = index => {
      const { game } = this;
      if (this.adBreakBlocked || HudModal.active || platformBlocked() || game.suspended || game.simulationPaused ||
          !this.root.renderable || !this.layers.visible || this.eventEntry?.busy || !game.data.crankHintDone ||
          game.tutorial.isShowing('station-hint') || this.boost.guidingTutorial || this.questTrack.guidingCollect) return;
      if (prompts.take(game.data.location + 1, game.levelIndex + 1, index)) dialog.show();
    };
  }

  attachCatchUp(dialog: LegacyCatchUpDialog) {
    this.catchUp = dialog;
    this.layers.addChild(dialog.root);
  }

  attachOfflineEventEntry(entry: OfflineEventEntry) {
    this.offlineEventEntry = entry;
    this.venueEntries.addChild(entry.root);
  }

  attachEventEntry(entry: CampaignEventEntry) {
    this.eventEntry = entry;
    this.markers.requestRefresh();
    this.venueEntries.addChild(entry.entries);
    this.layers.addChild(entry.root);
    this.root.addChild(entry.rewardReveal.root);
  }

  lendEffects(root: Container) {
    const index = this.layers.getChildIndex(this.fx.root);
    root.addChild(this.fx.root);
    return () => this.layers.addChildAt(this.fx.root, Math.min(index, this.layers.children.length));
  }

  attachManagers(managers: NonNullable<GameHud['managers']>) {
    this.managers = managers;
    this.venueEntries.addChild(managers.entries);
    this.layers.addChildAt(managers.root, this.layers.getChildIndex(this.general.root));
  }

  attachBoxShop(shop: NonNullable<GameHud['boxShop']>) {
    this.boxShop = shop;
    this.markers.setProviders(this.markerProviders());
    shop.bindMarkers(this.markers);
    this.venueEntries.addChild(shop.entries);
    this.layers.addChild(shop.root);
    this.root.addChild(shop.premiumPresentation);
  }

  attachSupplyRun(offer: SupplyRunHud) {
    this.supplyRun = offer;
    this.venueEntries.addChild(offer.entry);
    this.layers.addChild(offer.root);
  }

  attachVault(vault: VaultHud) {
    this.vault = vault;
    this.venueEntries.addChild(vault.entry);
    this.layers.addChild(vault.root);
  }

  openVaultGemShop() {
    this.vault?.closeImmediately();
    this.boxShop?.openGemShop();
  }

  private setLevel() {
    this.dailyQuests.closeImmediately();
    this.storedBoosts.dialog.closeImmediately();
    this.vault?.closeImmediately();
    this.stop = this.game.cityPosition();
    this.cityMap.setCurrent(this.stop);
    this.mapEntry.setCurrent(this.stop);
    this.shop.clearCards();
    this.markers.setProviders(this.markerProviders());
    this.stationMarkers.setLevel();
    this.questTrack.motion.clear();
    this.flyout.clear();
    this.gemFlyout.clear();
    this.feedback.clearPayouts();
    this.finishFocused = false;
    this.width = 0;
  }

  /** The wallet already holds the rings. The icons only show where they went. */
  private readonly flyRings = (source: Container, amount: BigNumber) => this.flyout.play(source, amount);

  queuePuzzleGems(amount: BigNumber) { this.puzzleReward.queue(amount); }

  private readonly finishLevel = () => {
    const reward = this.boxShop?.venueReward();
    if (!this.game.finishLevel()) return;
    this.shop.clearCards();
    if (!this.beforeNextVenue?.(this.stop.absoluteLevel, () => this.arrival.open()))
      this.levelComplete.open(this.stop, reward);
  };

  get canPreviewCompletion() {
    return !this.game.suspended && !this.game.levelFinished && !this.levelComplete.root.visible && !this.boxShop?.reveal.active;
  }

  previewCompletion() {
    if (!this.canPreviewCompletion) return;
    this.layers.setChildIndex(this.levelComplete.root, this.layers.children.length - 1);
    this.levelComplete.open(this.stop, this.game.venueReward, true);
  }

  private updateFinishFocus() {
    const game = this.game;
    if (game.levelFinished) return;
    if (!game.drainingLevel || this.dailyQuests.open || this.supplyRun?.open || this.vault?.isOpen || this.playerMenu?.open || this.boxShop?.open || this.managers?.open || this.cityMap.root.visible || this.general.root.visible || this.adDialog?.root.visible || game.away.report) {
      this.finishFocused = false;
      return;
    }
    if (!this.finishFocused) {
      this.finishFocused = true;
      this.shop.clearCards();
      game.world.focusWheel();
    }
  }

  get holdingGoldenDoorReveal() { return !!this.boxShop?.holdingGoldenDoorReveal; }

  get adBreakBlocked() {
    return this.dailyQuests.open || this.storedBoosts.dialog.modal.open || this.shop.open || this.general.root.visible || !!this.rateUs?.open || !!this.supplyRun?.open
      || !!this.vault?.isOpen || !!this.leaderboard?.isOpen || this.arrival.active || !!this.catchUp?.root.visible
      || !!this.playerMenu?.open || !!this.boxShop?.open || !!this.managers?.open || this.game.drainingLevel
      || this.cityMap.root.visible || this.levelComplete.root.visible || this.away.root.visible || !!this.adDialog?.root.visible;
  }

  /** Opens the Rate Us dialog. Nothing schedules it yet; the developer console's rateus previews it. */

  private readonly earnRings = () => {
    this.boxShop?.close();
    this.managers?.returnToVenue();
    this.shop.clearCards();
    this.game.world.focusWheel();
    this.feedback.suggestWheel('rings');
  };

  earnGems(station?: number, quest?: Quest) {
    this.managers?.returnToVenue();
    if (station !== undefined && station >= 0) this.shop.openStation(station, this.questTrack.bottom, true);
    else {
      this.shop.clearCards();
      this.game.world.focusWheel();
      this.questTrack.focusQuest(quest);
    }
  }

  private readonly guideQuest = (target: QuestDestination) => {
    if (this.game.levelFinished || this.storedBoosts.dialog.modal.open || this.vault?.isOpen || this.cityMap.root.visible || this.general.root.visible || this.adDialog?.root.visible || this.game.away.report) return;
    if (target.type === 'station') {
      this.shop.openStation(target.index, this.questTrack.bottom, true);
    } else if (target.type === 'door' && this.game.tutorial.isShowing('upgrade-dock')) {
      this.shop.guideDoor(target.upgrade);
    } else {
      this.shop.clearCards();
      this.game.world.focusWheel();
      this.feedback.suggestWheel(target.type === 'wheel' ? target.purpose : 'admit');
    }
  };

  openStation(index: number) {
    if (!this.dailyQuests.open && !this.storedBoosts.dialog.modal.open && !this.supplyRun?.open && !this.vault?.isOpen && !this.playerMenu?.open && !this.cityMap.root.visible && !this.general.root.visible && !this.levelComplete.root.visible && !this.adDialog?.root.visible && !this.game.away.report) {
      this.shop.openStation(index, this.questTrack.bottom);
    }
  }

  dismissStation() { this.shop.dismissStation(); }

  openBalloonOffer(offerUntil: number) {
    if (!this.adBreakBlocked && !this.game.away.report) this.balloonOffer.openOffer(offerUntil);
  }

  showAdBreak(page: AdBreakPage, offer: AdBreakOffer, source?: Container) {
    if (!this.adDialog) {
      this.adDialog = new AdBreakDialog(this.kit,
        (source, amount, currency) => (currency === 'gems' ? this.gemFlyout : this.flyout).play(source, amount),
        () => this.platform?.rewarded ?? window.getThemOutRewardedAds, this.platform?.ticketStore);
      this.layers.addChild(this.adDialog.root);
    }
    this.adDialog.open(page, offer, source);
  }

  update(dt: number, restrictionOpen = false) {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.root.visible = true;
    const { game } = this, { tutorial } = game;
    const scale = width / 390, viewHeight = height / scale;
    if (width !== this.width || height !== this.height || this.tutorialRevision !== tutorial.revision || this.languageRevision !== localeRevision()) {
      this.languageRevision = localeRevision();
      this.revision = -1;
      this.tutorialRevision = tutorial.revision;
      this.width = width; this.height = height;
      const style = getComputedStyle(this.host);
      this.top = parseFloat(style.getPropertyValue('--hud-top')) / scale || 0;
      this.bottom = hudBottomInset(style, scale);
      // The station hint reads `station-hint` itself, and the session holds the balloon back until `balloon-offer`.
      const topBarY = this.top + 4;
      this.topBar.layout(scale, topBarY);
      this.progressBar.root.y = this.top + 62;
      this.questTrack.layout(this.top + 89, tutorial.isShowing('quests'));
      this.markers.setFlag('upgrade-dock', tutorial.isShowing('upgrade-dock'));
      this.markers.setFlag('general-upgrades', tutorial.isShowing('general-upgrades'));
      this.shop.setTutorialAccess(tutorial.isShowing('upgrade-dock'), tutorial.isShowing('general-upgrades'),
        tutorial.isShowing('income-boost'));
    }
    if (restrictionOpen) {
      // Keep commerce responsive without opening campaign dialogs above the restriction.
      this.boxShop?.update(dt, viewHeight, scale, this.top, this.bottom, true);
      this.adDialog?.update(dt, viewHeight, this.top, this.bottom);
      if (this.revision !== game.revision) {
        this.topBar.setGems(formatRings(game.data.gems));
        this.topBar.setCash(formatRings(game.data.cash));
        this.topBar.setRings(formatRings(game.wallet.rings));
        this.revision = game.revision;
      }
      this.topBar.update(dt);
      return;
    }
    this.playerMenu?.update(dt,viewHeight,this.top+4,this.bottom);
    this.leaderboard?.update(dt, viewHeight, scale, this.top, this.bottom);
    this.vault?.update(dt, viewHeight, scale, this.top, this.bottom);
    this.storedBoosts.update(dt, viewHeight, this.top, this.bottom);
    const blocked = this.dailyQuests.open || this.storedBoosts.dialog.modal.open || !!this.rateUs?.open || !!this.supplyRun?.open || !!this.vault?.isOpen || !!this.leaderboard?.isOpen || !!this.catchUp?.root.visible || !!this.playerMenu?.open || this.shop.doorOpen || this.cityMap.root.visible || this.general.root.visible || this.levelComplete.root.visible ||
      !!this.adDialog?.root.visible || !!game.away.report || game.levelFinished;
    this.boxShop?.update(dt, viewHeight, scale, this.top, this.bottom, blocked || !!this.managers?.open || game.drainingLevel);
    this.root.renderable = !this.boxShop?.reveal.active;
    this.layers.visible = !this.dailyQuests.revealing && !this.eventEntry?.rewardReveal.active && !this.boxShop?.showingGoldenDoor;
    this.managers?.update(dt, viewHeight, scale, this.top, this.bottom, blocked || !!this.boxShop?.open);
    this.updateFinishFocus();
    this.platform?.tick?.(dt);
    this.levelComplete.update(dt, viewHeight, this.top, this.bottom);
    this.arrival.update(dt, viewHeight, this.top);
    if (game.levelFinished) {
      this.balloonOffer.update(dt, false);
      this.fx.update(dt);
      return;
    }
    if (this.progressRevision !== game.upgradeRevision) {
      this.progressRevision = game.upgradeRevision;
      this.progressBar.setProgress(game.run.stationLevels, game.level.maxStationLevel);
    }
    if (this.revision !== game.revision) {
      this.revision = game.revision;
      this.markers.requestRefresh();
      this.topBar.setRings(formatRings(game.wallet.rings));
      this.topBar.setCash(formatRings(game.data.cash));
      if (!this.questTrack.motion.active) this.topBar.setGems(formatRings(game.data.gems));
    }
    const venueVisible = !this.managers?.pageOpen && !this.boxShop?.open;
    const hintsBlocked = this.adBreakBlocked || !!game.away.report;
    this.venueEntries.updateForLevel(game, dt);
    const entriesEnabled = !blocked && !this.away.root.visible && !this.managers?.open && !this.boxShop?.open && !game.drainingLevel;
    // Draining marks Finish ready; only actual overlays should defer its chime.
    const guideBoost = this.boost.guidingTutorial;
    this.questTrack.update(dt, guideBoost, !this.root.visible || !this.root.renderable || blocked
      || this.shop.open || !!this.managers?.open || !!this.boxShop?.open);
    // Figma "Campaign HUD · Reference layout": one tile per side in the top band under the task cards, the
    // balloon and the event entry in fixed slots below it, then two columns that grow up from the door dock.
    // Offers stack on the left, feature buttons on the right. See docs/hud-widget-rules.md.
    const band = this.questTrack.bottom + hudColumns.bandGap;
    const fixedSlot = band + hudColumns.balloonDrop;
    const venueEnabled = entriesEnabled && !this.eventEntry?.busy;
    this.mapEntry.root.visible = this.stop.absoluteLevel >= 2;
    if (this.mapEntry.root.visible)
      this.mapEntry.update(hudColumns.right, band, venueEnabled, venueVisible && !blocked ? dt : 0);
    this.adOffers?.root.position.set(hudColumns.left, band);
    this.eventEntry?.update(dt, viewHeight, this.top, this.bottom, fixedSlot, !entriesEnabled);
    this.offlineEventEntry?.update(fixedSlot, !!this.eventEntry?.visible, venueEnabled);
    // Daily quests stack in the right column (below); this only runs the entry, its dialog and reveal.
    this.dailyQuests.update(dt, viewHeight, scale, this.top, this.bottom, venueEnabled && !this.arrival.active);
    if (this.supplyRun) {
      this.supplyRun.update(dt, viewHeight, scale, this.top, this.bottom,
        entriesEnabled && this.root.renderable && this.layers.visible && !this.shop.open && !this.eventEntry?.busy && !this.arrival.active);
    }
    if (this.rankButton) {
      this.rankButton.root.visible = this.stop.absoluteLevel >= campaignRankUnlockLevel;
      this.rankButton.root.interactiveChildren = venueEnabled;
      if (this.rankButton.root.visible) this.ranks?.refreshPlace();
      this.rankButton.setRank(this.ranks?.place);
    }
    this.storedBoosts.entry.interactiveChildren = venueEnabled && !this.shop.open;
    this.vault?.updateEntry(venueEnabled);
    this.adOffers?.update(
      venueEnabled && !this.shop.open,
      !!this.adOfferPreview || !!this.platform?.noAdsOffer?.visible());
    this.puzzleReward.update(!blocked && !HudModal.active && !this.arrival.active && this.root.renderable
      && this.layers.visible && !this.managers?.open && !this.boxShop?.open && !this.eventEntry?.busy,
      viewHeight, this.top, this.bottom);
    if (this.flyout.update(dt)) this.topBar.popRings();
    if (this.gemFlyout.update(dt)) this.topBar.popGem();
    this.topBar.update(dt);
    // The balloon's capsule sits 64 under the top band; its balloon rises 4 above the capsule.
    this.balloonOffer.layout(this.top + 4, band + hudColumns.balloonDrop - 4);
    const miniEnabled = entriesEnabled && this.root.visible && this.root.renderable && this.layers.visible &&
      !this.shop.open && !this.eventEntry?.busy && !this.arrival.active && !HudModal.active && game.data.crankHintDone;
    this.miniOffer?.update(dt, miniEnabled);
    if (this.root.renderable && this.layers.visible) this.balloonOffer.update(dt, !hintsBlocked && !this.eventEntry?.busy);
    this.shop.update(dt, viewHeight, scale, this.top, this.bottom + 2, guideBoost || this.questTrack.guidingCollect,
      hintsBlocked || !!this.eventEntry?.busy, venueVisible && this.root.renderable && this.layers.visible);
    this.rateUs?.update(dt, viewHeight, this.top, this.bottom);
    this.boost.root.interactiveChildren = !this.shop.doorOpen;
    this.boost.update(dt, hintsBlocked || !!this.eventEntry?.busy);
    // The door dock's painted top edge. The dock gets the bottom inset plus its 2-unit margin.
    const lowest = lowestSlotTop(doorDockTop(viewHeight, this.bottom + 2));
    const right = (shown: () => boolean, target: () => Container | undefined, height = () => tileSize): StackedTile => ({
      get shown() { return shown(); },
      get height() { return height(); },
      place: top => target()?.position.set(hudColumns.right, top),
    });
    const left = (shown: () => boolean, target: () => Container | undefined, height: () => number): StackedTile => ({
      get shown() { return shown(); },
      get height() { return height(); },
      place: top => target()?.position.set(hudColumns.left, top),
    });
    const shop = this.boxShop?.column, mini = this.miniOffer, shopHud = this.shop, managers = this.managers;
    stackColumn([
      ...shop ? [shop.shop] : [],
      this.boost.columnTile,
      ...shop ? [shop.gift] : [],
      left(() => !!this.supplyRun?.entry.visible, () => this.supplyRun?.entry, () => this.supplyRun?.tileHeight ?? tileSize),
      ...shop ? [shop.starter] : [],
      ...mini ? [{
        get shown() { return mini.shown; }, get height() { return mini.height; },
        place: (top: number) => mini.place(hudColumns.left, top),
      }] : [],
    ], lowest);
    stackColumn([
      { get shown() { return shopHud.generalShown; }, height: tileSize, place: top => shopHud.placeGeneral(top) },
      { get shown() { return !!managers?.entryShown; }, height: tileSize,
        place: top => { if (managers) { managers.place.x = hudColumns.right; managers.place.y = top; } } },
      right(() => !!this.vault?.entry.visible, () => this.vault?.entry),
      right(() => this.storedBoosts.entry.visible, () => this.storedBoosts.entry),
      right(() => this.dailyQuests.entry.visible, () => this.dailyQuests.entry, () => this.dailyQuests.bottom - this.dailyQuests.entry.y),
      right(() => !!this.rankButton?.root.visible, () => this.rankButton?.root),
    ], lowest);
    this.stationMarkers.update(dt, viewHeight, entriesEnabled);
    this.feedback.update(dt, viewHeight, scale, this.adBreakBlocked || !!game.away.report,
      this.stop.absoluteLevel === 1 && !game.data.levelAdmitted);
    this.fx.update(dt);
    this.cityMap.update(dt, viewHeight, this.top, this.bottom);
    if (this.cityMap.root.visible) return;
    this.general.update(dt, viewHeight, scale, this.top, this.bottom);
    this.adDialog?.update(dt, viewHeight, this.top, this.bottom);
    if (this.general.root.visible || this.adDialog?.root.visible) return;
    this.away.update(dt, viewHeight, this.top, this.bottom);
    this.catchUp?.update(dt, viewHeight, this.top, this.bottom,
      this.adBreakBlocked || !!game.away.report || !!this.eventEntry?.busy || !!this.boxShop?.reveal.active ||
      document.hidden);
  }

  destroy() {
    this.detachScreenTap();
    this.host.removeEventListener('hud-insets', this.invalidateInsets);
    window.removeEventListener('pageshow', this.markers.requestRefresh);
    this.markers.dispose();
    this.game.onLevelStarted = undefined;
    this.game.onQuestCollected = undefined;
    this.boxShop?.destroy();
    this.managers?.destroy();
    this.supplyRun?.destroy();
    this.dailyQuests.destroy();
    this.vault?.destroy();
    this.miniOffer?.destroy();
    this.storedBoosts.destroy();
    this.rankButton?.destroy();
    this.leaderboard?.destroy();
    this.mapEntry.destroy();
    this.cityMap.destroy();
    this.topBar.destroy();
    this.questTrack.destroy();
    this.adOffers?.destroy();
    this.adDialog?.destroy();
    this.catchUp?.destroy();
    this.rateUs?.destroy();
    this.general.destroy();
    this.arrival.destroy();
    this.levelComplete.destroy();
    this.balloonOffer.destroy();
    this.eventEntry?.destroy();
    this.offlineEventEntry?.destroy();
    this.away.destroy(); this.fx.destroy(); this.feedback.destroy(); this.boost.destroy(); this.shop.destroy(); this.root.destroy({ children: true });
  }
}
