export const gameTime = () => Date.now();

export function onInputInterrupted(cancel: () => void, signal: AbortSignal) {
  window.addEventListener('blur', cancel, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); }, { signal });
}
