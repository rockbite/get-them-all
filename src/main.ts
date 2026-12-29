import { createAppServices } from './app/services';
import { GameSound } from './audio/GameSound';
import { RescueView } from './engine/RescueView';
import { developmentForcesWebGL, selectGameBackend } from './engine/rendererBackend';
import preferred from './game/preferred.json';
import { readSettings } from './game/settings';
import { startLocalization } from './localization';
import { installAppLifecycle } from './platform/native/AppLifecycle';
import { nativePlatform } from './platform/native/NativePlatform';
import { bindHapticPreference } from './platform/native/GameHaptics';
import { RescueSave, RESCUE_SAVE_KEY } from './storage/RescueSave';
import { accountEpochKey } from './storage/accountEpoch';
import { loadHudKit } from './ui/HudKit';
import type { LoadingSplash } from './ui/LoadingSplash';
import { HomeScreen } from './ui/home/HomeScreen';
import { RescueMiniGame } from './ui/minigame/RescueMiniGame';
import { RescueTicketDialog } from './ui/minigame/RescueTicketDialog';
import type { attachRescueDebug } from './debug/attachRescueDebug';

export async function boot(host: HTMLElement, splash: LoadingSplash) {
  let storage: Storage = localStorage;
  let playtestId: number | undefined;
  if (import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true') {
    const { createRescuePlaytest } = await import('./debug/RescuePlaytest');
    const playtest = createRescuePlaytest(location.search, storage);
    if (playtest) { storage = playtest.storage; playtestId = playtest.id; }
  }
  await startLocalization(storage);
  const services = createAppServices(storage);
  const firstLaunch = storage.getItem(RESCUE_SAVE_KEY) === null;
  const progress = new RescueSave(storage);
  const activity = new AbortController();
  bindHapticPreference(() => services.device.vibration, activity.signal);
  const settings = readSettings(preferred);
  const backend = await selectGameBackend(nativePlatform.platform, navigator.gpu, developmentForcesWebGL());
  const view = new RescueView(host, settings, backend);
  let mini: RescueMiniGame | undefined;
  let home: HomeScreen | undefined;
  let tickets: RescueTicketDialog | undefined;
  let debug: ReturnType<typeof attachRescueDebug> | undefined;
  let resetting = false;
  const musicState = { progress: 0, playing: false, interrupted: false };
  const sound = GameSound.start(() => services.device.sound, activity.signal, {
    volume: () => services.device.music,
    state: () => {
      musicState.progress = mini?.active ? mini.currentPuzzle.rescued / mini.currentPuzzle.survivors.length : 0;
      musicState.playing = !!mini?.active && mini.currentScreen === 'playing';
      musicState.interrupted = !!debug?.open;
      return musicState;
    },
  });
  const applyDisplay = () => {
    view.frameRateLimit = services.device.frameRate;
    view.setQuality(services.device.quality);
    sound?.refreshVolume();
  };
  const checkpoint = () => { if (!resetting) { home?.checkpoint(); mini?.checkpoint(); } };
  installAppLifecycle({ foreground: () => sound?.setActive(true),
    background: () => { try { checkpoint(); } finally { sound?.setActive(false); } } }, activity.signal);
  window.addEventListener('pagehide', checkpoint, { signal: activity.signal });
  window.addEventListener('storage', event => {
    if (event.storageArea === storage && (event.key === RESCUE_SAVE_KEY || event.key === accountEpochKey)) location.reload();
  }, { signal: activity.signal });

  const dispose = () => {
    debug?.destroy(); tickets?.destroy(); mini?.destroy(); home?.destroy();
    activity.abort(); services.dispose(); view.destroy();
  };
  try {
    splash.advance(.3);
    const [, kit] = await Promise.all([view.init(), loadHudKit()]);
    splash.advance(.8);
    applyDisplay();
    tickets = new RescueTicketDialog(kit, host, view.ui.stage, progress);
    const openLevel = (id: number) => {
      if (progress.status(id) === 'locked' || mini?.active) return;
      home?.checkpoint();
      mini!.open(id, earnedReward => home?.returnFromRescue(earnedReward), services.createPuzzleAnalytics(id, progress.completedCount));
    };
    home = new HomeScreen(kit, host, view.ui.stage, progress,
      { openLevel, openTickets: () => tickets!.open(), setProfileName: name => progress.setProfileName(name),
        completeParkArrival: () => progress.completeParkArrival(),
        buildParkPart: (id, part) => progress.buildParkPart(id, part), grantParkHappiness: amount => { progress.grantParkHappiness(amount); } },
      { device: services.device, renderer: view.ui.renderer, applyDisplay, settings });
    mini = new RescueMiniGame(kit, host, view.ui.stage, view.world, settings, progress, progress,
      () => home?.update(0), id => tickets!.tryEnter(id));
    if (import.meta.env.DEV || import.meta.env.VITE_DEBUG === 'true') {
      const { attachRescueDebug } = await import('./debug/attachRescueDebug');
      debug = attachRescueDebug({ host, stage: view.ui.stage, kit, mini, view, progress, openLevel,
        inspectMap: () => home!.inspectRescueMap(),
        inspectBuild: () => home!.inspectBuild(),
        parkPopulation: count => home!.setParkDebugPopulation(count),
        parkFocus: id => home!.focusPark(id),
        parkStep: seconds => home!.advancePark(seconds),
        showBuild: () => { if (!mini?.active) home?.select('build'); },
        homeTab: () => home!.currentTab,
        buildParkPart: () => home!.debugBuildPart(id => progress.addDebugParkPart(id)),
        reset() {
          resetting = true;
          // Both owners flush unsaved progress as the page unloads; retire them before clearing the save.
          mini?.destroy(); mini = undefined;
          home?.destroy(); home = undefined;
          progress.reset();
          location.reload();
        } });
    }
    view.start(dt => {
      tickets?.update(dt);
      home?.update(debug?.open ? 0 : dt);
      mini?.update(debug?.open ? 0 : dt);
      sound?.refreshVolume();
      sound?.updateRotation(mini?.active ? mini.angularSpeed : home?.angularSpeed ?? 0, !!mini?.active || !!home?.root.visible, !!debug?.open);
    }, () => mini?.active ? mini.render(view.renderer) : home?.render(view.renderer) ?? false, now => debug?.frame(now));
    splash.finish();
    if (playtestId !== undefined) openLevel(playtestId);
    else if (firstLaunch) {
      progress.recordBuildIntro();
      openLevel(1);
    }
    import.meta.hot?.dispose(dispose);
  } catch (error) {
    dispose();
    throw error;
  }
}
