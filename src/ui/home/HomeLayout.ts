import { hudBottomInset } from '../hudBottomInset';

/** Shared page bounds leave the header, park action and native safe areas to the shell. */
export interface HomeFrame {
  pixelsPerUnit: number;
  height: number;
  top: number;
  bottom: number;
  contentTop: number;
  contentHeight: number;
  navigationY: number;
}

export function homeFrame(host: HTMLElement, page: 'build' | 'rescue' = 'rescue'): HomeFrame {
  const scale = Math.max(1, host.clientWidth) / 390;
  const height = host.clientHeight / scale;
  const style = getComputedStyle(host);
  const top = parseFloat(style.getPropertyValue('--hud-top')) / scale || 0;
  const bottom = hudBottomInset(style, scale);
  const navigationY = height - bottom - (page === 'build' ? 82 : 8);
  const contentTop = top + (page === 'build' ? 56 : 92);
  return { pixelsPerUnit: scale, height, top, bottom, navigationY, contentTop,
    contentHeight: Math.max(1, navigationY - contentTop - 8) };
}
