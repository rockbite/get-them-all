import { Container, Sprite, Texture } from 'pixi.js';
import { bindEventAdRewards } from '../app/RewardedAds';
import type { GameView } from '../engine/GameView';
import { campaignPosition } from '../game/economy/Balance';
import progression from '../game/data/progression.json';
import type { GameSession } from '../game/GameSession';
import { LteVisitAnalytics } from '../analytics/LteAnalytics';
import type { SceneSettings } from '../game/settings';
import { installAppLifecycle } from '../platform/native/AppLifecycle';
import { nativePlatform } from '../platform/native/NativePlatform';
import type { GamePlatform, GameCommerce } from '../platform/GamePlatform';
import type { GameHud } from '../ui/GameHud';
import type { HudKit } from '../ui/HudKit';
import type { HudEffects } from '../vfx/HudEffects';
import { AwardInbox } from './awards/AwardInbox';
import { AwardsApi } from './awards/AwardsApi';
import { CompetitionClient } from './competition/CompetitionClient';
import { ScoreReporter } from './competition/ScoreReporter';
import { BUCKET_CAPACITY } from './contract/competition';
import { clientCatalog } from './content/clientCatalog';
import { EventContentLoader } from './content/EventContentLoader';
import { IndexedContentStore } from './content/ContentStore';
import type { ByteRange } from './content/PackageFiles';
import { DevContentSource } from './content/ContentSource';
import { eventSceneSettings } from './content/eventVenue';
import type { EventContent, SkinDoc } from './content/types';
import { loadEventPortraits } from '../ui/managers/ManagerArt';
import { EventClassHost } from './eventClass/EventClassHost';
import { EventEntryFlow } from './EventEntryFlow';
import { EventSession } from './EventSession';
import { LtePresentation } from './LtePresentation';
import { ModeController, type ModeHud } from './ModeController';
import { EventCalendar } from './net/EventCalendar';
import type { LteHttp } from './net/LteHttp';
import { pinnedPlayableSkin } from './save/EventSave';
import type { EventSaveStore } from './save/EventSaveStore';
import { monsterAudioPreview } from '../debug/MonsterAudioPreview';

interface GameOptions {
  host: HTMLElement;
  game: GameSession;
  view: GameView;
  kit: HudKit;
  fx: HudEffects;
  platform?: GamePlatform;
  commerce?: GameCommerce;
  campaignHud: GameHud;
  homeHud: ModeHud;
  settings: SceneSettings;
  http: LteHttp;
  store: EventSaveStore;
  storage: Storage;
  preview?: string;
  saveAwards: () => Promise<void>;
  prepareAwards: () => Promise<void>;
}

async function withCastPortraits(content: EventContent) {
  if ([...content.managers.values()].some(member => member.sourceArt)) await loadEventPortraits();
  return content;
}

export function startLteGame(options: GameOptions) {
  const { game, view, http, platform, store, preview } = options;
  const abort = new AbortController();
  const calendar = new EventCalendar(http, options.storage);
  const source = import.meta.env.DEV && preview !== undefined && preview !== 'live' ? new DevContentSource() : {
    doc: (kind: string, id: string, version: number, range?: ByteRange) =>
      http.bytes('/v1/content/' + kind + '/' + encodeURIComponent(id) + '/' + version, range),
    asset: (id: string, version: number, file: string, range?: ByteRange) =>
      http.bytes('/v1/content/skin/' + encodeURIComponent(id) + '/' + version + '/assets/' + encodeURIComponent(file), range),
  };
  const loader = new EventContentLoader(source, new IndexedContentStore(), clientCatalog, BUCKET_CAPACITY,
    import.meta.env.DEV && preview !== undefined && preview !== 'live'
      ? {layoutId:new URLSearchParams(location.search).get('sceneLayout') ?? undefined} : undefined);
  const competition = new CompetitionClient(http);
  const inbox = new AwardInbox(new AwardsApi(http), game.inventory, () => calendar.serverNow(),
    options.saveAwards, options.prepareAwards, (id): string | undefined => {
      try {
        const record = modes.record(id);
        return record && record.lifecycle !== 'settled' ? record.content.skin.id : undefined;
      } catch {
        // A missing local run must not prevent collecting an award from the server inbox.
        return undefined;
      }
    });
  const places = new Map<string, number>();
  let settings = options.settings;
  let skin: SkinDoc | undefined;
  const classes = new EventClassHost();
  let updateReveal: ((dt: number) => void) | undefined;
  let updatePreview: ReturnType<typeof monsterAudioPreview> | undefined;
  const playerId = () => http.currentPlayerId ?? '';
  const analytics = preview === undefined && platform?.lteEvents ? new LteVisitAnalytics({
    events: platform.lteEvents, storage: options.storage, playerId,
    accountCurrent: () => store.accountCurrent,
    canObserve: () => !platform.reviewBlocked,
    activeOccurrence: () => calendar.snapshot?.active?.occurrence,
    hasSave: id => store.ids(playerId()).includes(id),
  }) : undefined;
  analytics?.flush();
  const modes = new ModeController({
    game, homeHud: options.homeHud, store, playerId, calendar, analytics,
    testOfferPurchases: import.meta.env.DEV && nativePlatform.platform === 'web' &&
      (preview === 'offer' || preview === 'offer-hud'),
    prune: refs => loader.prune(refs),
    loadContent: refs => loader.load(refs).then(withCastPortraits),
    canSettle: id => !inbox.hasOpenAwards(id),
    notify: reason => reporter.notify(({ enter: 'entered', home: 'home', background: 'backgrounded', away: 'credited', 'time-forward': 'credited' } as const)[reason]),
    restoreScene() { skin = undefined; view.world.apply(settings); },
    mount(occurrence, content, economy, timekeeper, persistence) {
      view.world.fieldManagers.set([]);
      skin = content.skin;
      view.world.apply(eventSceneSettings(settings, skin));
      const layer = new Container({ label: 'Event decorations' });
      const stage = view.ui.stage;
      const index = stage.getChildIndex(options.campaignHud.root) + 1;
      stage.addChildAt(layer, index);
      const session = new EventSession({ economy, content, scene: view.world, timekeeper,
        canShowBalloon: () => !!hud && !hud.busy && !updateReveal && !!options.commerce?.rewarded.isReady('event-balloon'),
      });
      let hud: ReturnType<LtePresentation['createHud']> | undefined;
      function dispose() {
        updateReveal = undefined;
        updatePreview?.dispose(); updatePreview = undefined;
        hud?.destroy();
        classes.unmount();
        session.dispose();
        layer.destroy({ children: true });
      }
      try {
        view.world.startRun(session);
        let ready = classes.mount(content, view.world, layer, economy);
        // A lab draft may differ from the published mesh. Bake that draft only in the local editor build.
        if (import.meta.env.DEV && (!skin.assets.quay || new URLSearchParams(location.search).has('sceneLayout'))) {
          const places = view.world.plaza?.places;
          const ground = places?.[0]?.ground;
          if (ground?.spec.terraced && places) ready = Promise.resolve(ready).then(async()=>{
            const {bakeBridge}=await import('../../tools/lte/flood/BridgeQuay');
            if (view.world.plaza?.places===places) view.world.setHarborSurface(bakeBridge(ground,places));
          });
        }
        if (ready) {
          const veil = new Sprite(Texture.WHITE);
          veil.tint = skin.scene.floorColor ?? settings.floorColor;
          veil.eventMode = 'none';
          layer.addChild(veil);
          let prepared = false, elapsed = 0;
          const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
          void ready.then(() => { prepared = true; }, () => { prepared = true; });
          updateReveal = dt => {
            veil.width = view.ui.renderer.screen.width / stage.scale.x;
            veil.height = view.ui.renderer.screen.height / stage.scale.y;
            if (!prepared) return;
            elapsed += dt;
            const u = reduced ? 1 : Math.min(1, elapsed / .38);
            veil.alpha = 1 - u * u * (3 - 2 * u);
            if (u === 1) {
              veil.destroy();
              updateReveal = undefined;
              if (import.meta.env.DEV && preview === 'godzilla') updatePreview = monsterAudioPreview(economy, game, classes);
              if (import.meta.env.DEV && preview === 'strike') {
                // In this session-only preview, show a real automated station's payout immediately.
                const station = economy.stationIds[1];
                economy.runtime.setBusinessLevel(station, 81);
                economy.runtime.setHostAutomation(station, true);
                game.data.gems.setString('19');
                game.gemJournal.announce();
                for (let i = 0; i < 220 && !economy.packageAction; i++) classes.update(1);
              }
            }
          };
          updateReveal(0);
        }
        hud = presentation.createHud({
          playableSkinHash: persistence.record.playableSkinPinned ? persistence.record.content.skin.sha256 : undefined,
          uiRenderer: view.ui.renderer, occurrence, content, economy, world: view.world, session, tutorial: game.tutorial,
          away: () => timekeeper.report,
          dismissAway: id => timekeeper.dismissReport(id) });
        stage.addChildAt(hud.root, index + 1);
        return { session, hud, dispose };
      } catch (error) { dispose(); throw error; }
    },
  });
  const reporter = new ScoreReporter({
    http, current: () => modes.scoreState(), serverNow: () => calendar.serverNow(),
    onAccepted: (score, time, id) => modes.onAccepted(score, time, id),
    onClosed: id => modes.onClosed(id),
    onStanding: result => { places.set(result.occurrenceId, result.place); },
    onVestedAwards: awards => inbox.accept(awards),
  });
  const flow = new EventEntryFlow({ calendar, modes, analytics, rewardsBeforeEntry: (): boolean => presentation.rewardsBeforeEntry(), loadContent: (occurrence, progress, signal) => {
      const pinned = pinnedPlayableSkin(modes.record(occurrence.id), occurrence);
      return loader.installPlayable(occurrence, pinned, progress, signal).then(withCastPortraits);
    },
    prepared: (id, content) => presentation.prepared(id, content),
    join: async (id, skin) => { const joined = await competition.join(id, skin); places.set(id, joined.place); } });
  // AQ builds show the live calendar on a fresh install; release keeps the campaign unlock.
  const unlocked = () => preview !== undefined || import.meta.env.VITE_DEPLOY_ENV === 'staging'
      || (import.meta.env.DEV && game.data.debugEventsUnlocked)
      || campaignPosition(game.data.location, game.levelIndex).absoluteLevel >= progression.lteUnlockAbsoluteLevel;
  platform?.setEventReminders(() => {
    if (!unlocked() || calendar.status !== 'fresh') return {};
    const offset = Date.now() - calendar.serverNow();
    const next = calendar.snapshot?.next, active = calendar.snapshot?.active;
    const visit = modes.mode.kind === 'event' && modes.mode.occurrenceId === active?.occurrence.id ? modes.mode.visit : null;
    const model = visit?.economy.model;
    const now = Date.now();
    return {
      event: next?.eligibility.eligible ? { id: next.occurrence.id, starts: Date.parse(next.occurrence.startsAt) + offset, ends: Date.parse(next.occurrence.endsAt) + offset } : undefined,
      visit: model && active?.eligibility.eligible ? {
        id: active.occurrence.id, ends: Date.parse(active.occurrence.endsAt) + offset,
        crateAt: model.timedBox ? now + model.timedBox.secondsLeft * 1000 : undefined,
        questReady: Object.values(model.quests).some(quest => quest?.claimable),
        cardsAt: model.shop.cards.length && model.shop.cardsRefreshSeconds > 0
          ? now + model.shop.cardsRefreshSeconds * 1000 : undefined,
      } : undefined,
    };
  });
  calendar.start(abort.signal);
  const presentation = new LtePresentation({ ...options, uiRenderer: view.ui.renderer, flow, modes, calendar, loader, inbox, unlocked, analytics,
    standings: id => competition.standings(id), place: id => places.get(id), setPlace: (id, place) => places.set(id, place), flushScore: () => reporter.flush() });
  platform?.setSwordPushHandler(id => {
    void calendar.refresh('enter').then(snapshot => {
      const active = snapshot.active;
      if (!abort.signal.aborted && modes.mode.kind === 'home' && active?.joined && active.eligibility.eligible && active.occurrence.id===id)
        flow.enter(id, 'notification');
    }).catch(() => {});
  });
  const unbindAds = bindEventAdRewards((...args) => modes.applyAdReward(...args),
    (...args) => modes.redeemAdTicket(...args));
  const recoverAwards = () => {
    if (game.data.lteAwardsApplied.length) void presentation.syncAwards().then(() => modes.refreshRecords());
  };
  const eventStore = platform?.eventOfferStore;
  if (eventStore) eventStore.owner = modes;
  const recoverOffers = () => {
    if (eventStore && playerId()) void platform?.billing?.recover().catch(() => console.warn('Event purchase recovery pending.'));
  };
  const stopOfferRecovery = calendar.onChange(recoverOffers);
  recoverOffers();
  recoverAwards();
  installAppLifecycle({ foreground() { presentation.restoreIcons(); recoverAwards(); }, background() { analytics?.pause(); } }, abort.signal);
  if (analytics) window.addEventListener('pagehide', () => analytics.pause(), { signal: abort.signal });
  return {
    modes, flow, presentation, calendar,
    update(dt: number) {
      let activeSeconds = 0;
      if (modes.mode.kind === 'event') {
        updateReveal?.(dt);
        const elapsed = platform?.tick(dt) ?? 0;
        const { session, timekeeper, persistence } = modes.mode.visit;
        if (timekeeper.isOver) classes.end();
        else if (!session.simulationPaused) {
          if (analytics && !updateReveal && calendar.serverNow() < persistence.record.endsAtMs) activeSeconds = elapsed;
          classes.update(session.takeActiveSeconds());
          updatePreview?.update();
        }
      }
      analytics?.update(dt, activeSeconds);
      modes.update(dt);
    },
    applySettings(next: SceneSettings) {
      settings = next;
      view.world.apply(skin ? eventSceneSettings(next, skin) : next);
    },
    dispose() {
      analytics?.pause();
      platform?.setEventReminders();
      platform?.setSwordPushHandler();
      if (eventStore?.owner === modes) eventStore.owner = undefined;
      stopOfferRecovery();
      flow.cancel(); abort.abort(); unbindAds(); reporter.dispose();
      modes.destroy(); presentation.dispose();
    },
  };
}
