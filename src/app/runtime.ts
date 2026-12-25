import { nativePlatform } from '../platform/native/NativePlatform';

const desktopFrame = matchMedia('(min-width: 768px) and (pointer: fine)');

const isDebug = import.meta.env.DEV;

export const runtime = {
  mode: import.meta.env.MODE,
  isDebug,
  isProduction: import.meta.env.PROD,
  isNative: nativePlatform.isNative,
  get presentation() {
    return !nativePlatform.isNative && desktopFrame.matches ? 'desktop-frame' : 'fullscreen';
  },
};

export function applyPresentation(host: HTMLElement) {
  const update = () => { host.dataset.presentation = runtime.presentation; };
  const insets = (event: Event) => {
    const detail = (event as CustomEvent<{ top: number; bottom: number; left?: number; right?: number }>).detail;
    if (!detail || !Number.isFinite(detail.top) || !Number.isFinite(detail.bottom)) return;
    host.style.setProperty('--hud-top', detail.top / devicePixelRatio + 'px');
    host.style.setProperty('--hud-bottom', detail.bottom / devicePixelRatio + 'px');
    for (const side of ['left', 'right'] as const) {
      const value = detail[side];
      if (typeof value === 'number' && Number.isFinite(value))
        host.style.setProperty('--hud-' + side, Math.max(0, value) / devicePixelRatio + 'px');
    }
    host.dispatchEvent(new Event('hud-insets'));
  };
  window.addEventListener('rockbite-safe-area-change', insets);
  update();
  desktopFrame.addEventListener('change', update);
  return () => {
    desktopFrame.removeEventListener('change', update);
    window.removeEventListener('rockbite-safe-area-change', insets);
  };
}
