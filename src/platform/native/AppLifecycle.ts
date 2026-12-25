import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { nativePlatform } from './NativePlatform';

export interface AppLifecycleHandlers {
  /** The app left the foreground: force-save now, the process may be killed without another event. */
  background(): void;
  foreground(): void;
}

/**
 * One background/foreground signal from page visibility and, in the store app, Capacitor's
 * pause/resume and iOS resign-active. Native state wins: the WebView can still report
 * "visible" while the activity is paused, so visibility cannot bring the app back on its own.
 */
export function installAppLifecycle(handlers: AppLifecycleHandlers, signal: AbortSignal): void {
  let background = document.hidden;
  let nativePaused = false;
  const update = (): void => {
    const next = nativePaused || document.hidden;
    if (next === background) return;
    background = next;
    if (next) handlers.background();
    else handlers.foreground();
  };
  document.addEventListener('visibilitychange', update, { signal });
  if (!nativePlatform.isNative) return;
  const setPaused = (paused: boolean): void => { nativePaused = paused; update(); };
  const listeners: Promise<PluginListenerHandle>[] = [
    App.addListener('pause', () => setPaused(true)),
    App.addListener('resume', () => setPaused(false)),
    App.addListener('appStateChange', state => setPaused(!state.isActive)),
  ];
  signal.addEventListener('abort', () => {
    for (const listener of listeners) void listener.then(handle => handle.remove());
  }, { once: true });
}
