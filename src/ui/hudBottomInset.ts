/** Native banner coverage already includes the system inset below the ad. */
export function hudBottomInset(style: Pick<CSSStyleDeclaration, 'getPropertyValue'>, scale: number) {
  const pixels = (key: string) => parseFloat(style.getPropertyValue(key)) || 0;
  return Math.max(pixels('--hud-bottom'), pixels('--hud-banner-height')) / scale;
}

export function setHudBannerHeight(host: HTMLElement, height: number) {
  host.style.setProperty('--hud-banner-height', height + 'px');
  host.dispatchEvent(new Event('hud-insets'));
}
