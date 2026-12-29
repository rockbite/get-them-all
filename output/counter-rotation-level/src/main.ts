import '../../../src/app/game.css';
import { RescueView } from '../../../src/engine/RescueView';
import preferred from '../../../src/game/preferred.json';
import { readSettings } from '../../../src/game/settings';
import { startLocalization } from '../../../src/localization';
import { loadHudKit } from '../../../src/ui/HudKit';
import { CounterPreview } from './CounterPreview';

declare global {
  interface Window { __COUNTER_ROTATION__?: {snapshot(): ReturnType<CounterPreview['snapshot']>}; }
}

const memory: Storage = {
  length: 0, key: () => null, getItem: () => null,
  setItem() {}, removeItem() {}, clear() {},
};

async function boot() {
  const host = document.getElementById('game')!;
  const fit = () => { host.dataset.presentation = innerWidth > innerHeight ? 'desktop-frame' : ''; };
  fit(); window.addEventListener('resize', fit);
  await startLocalization(memory, ['en']);
  const settings = readSettings(preferred);
  const view = new RescueView(host, settings, {forceWebGL: true});
  const [, kit] = await Promise.all([view.init(), loadHudKit()]);
  const preview = new CounterPreview(host, view, kit, settings);
  // This review intentionally initializes no game account, storage, services, haptics or audio.
  window.__COUNTER_ROTATION__ = {snapshot: () => preview.snapshot()};
  view.start(dt => preview.update(dt), () => preview.render(), () => {});
  const dispose = () => {
    delete window.__COUNTER_ROTATION__;
    window.removeEventListener('resize', fit);
    preview.destroy(); view.destroy();
  };
  import.meta.hot?.dispose(dispose);
}

void boot().catch(error => {
  console.error(error);
  document.getElementById('game')!.textContent = 'The puzzle preview could not load. See the console for details.';
});
