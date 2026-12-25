/** Suppress browser editing gestures at the shell, including loading and replacement canvases. */
export function protectGameSurface(host: HTMLElement) {
  const events = new AbortController();
  const prevent = (event: Event) => {
    const target = event.target instanceof HTMLElement ? event.target
      : event.target instanceof Node ? event.target.parentElement : null;
    // GameTextField uses a real input for the keyboard, clipboard and selection.
    if (target?.matches('input, textarea') || target?.isContentEditable) return;
    event.preventDefault();
  };
  const options = { capture: true, passive: false, signal: events.signal };
  for (const type of ['selectstart', 'contextmenu', 'dragstart']) {
    host.addEventListener(type, prevent, options);
  }
  // Pixi's Pointer Events path does not cancel touchstart. On iOS, cancel the
  // native long-press gesture before it starts; keep pointer events propagating
  // to Pixi for taps, holds, scrolling and GameTextField's synchronous focus.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) host.addEventListener('touchstart', prevent, options);
  return () => events.abort();
}
