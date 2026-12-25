/** Bottom occlusion in HUD units, combining Android's physical IME inset and the visual viewport. */
export class KeyboardViewport {
  private nativeHeight = 0;
  private readonly events = new AbortController();

  constructor(private host: HTMLElement, changed: () => void) {
    const options = { signal: this.events.signal };
    window.addEventListener('rockbite-keyboard-inset-change', e => {
      this.nativeHeight = (e as CustomEvent<{ height: number }>).detail.height / window.devicePixelRatio;
      changed();
    }, options);
    window.visualViewport?.addEventListener('resize', changed, options);
    window.visualViewport?.addEventListener('scroll', changed, options);
  }

  get bottom() {
    const rect = this.host.getBoundingClientRect();
    if (!rect.width) return 0;
    const viewport = window.visualViewport;
    const visibleBottom = Math.min(window.innerHeight - this.nativeHeight,
      viewport ? viewport.offsetTop + viewport.height : window.innerHeight);
    return Math.max(0, rect.bottom - visibleBottom) * 390 / rect.width;
  }

  destroy() { this.events.abort(); }
}
