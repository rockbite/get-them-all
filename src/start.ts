import { SplashScreen } from '@capacitor/splash-screen';
import { nativePlatform } from './platform/native/NativePlatform';
import { applyPresentation } from './app/runtime';
import { LoadingSplash } from './ui/LoadingSplash';
import { protectGameSurface } from './app/gameSurface';

const host = document.querySelector<HTMLElement>('#game')!;
const stopSurfaceProtection = protectGameSurface(host);
const stopPresentation = applyPresentation(host);
async function hideNativeSplash() {
  if (nativePlatform.isNative) await SplashScreen.hide({ fadeOutDuration: 0 }).catch(console.warn);
}

async function start() {
  let splash: LoadingSplash | undefined;
  try {
    splash = await LoadingSplash.open(host);
    await hideNativeSplash();
    splash.logo.play();
    // The build preloads the game module during playback. Evaluating it and
    // warming the world share Pixi's drawing thread, so wait for the final pose.
    await splash.logo.finished;
    const { boot } = await import('./main');
    await boot(host, splash);
  } catch (error) {
    console.error('Game startup failed', error);
    const [{ StartupScreen }, { captureCrash }] = await Promise.all([
      import('./ui/StartupScreen'), import('./platform/crash/CrashReporting'),
    ]);
    captureCrash(error);
    try {
      const message = 'Get Them Out could not start. See the browser console for details.';
      const screen = await StartupScreen.open(host, message);
      screen.show(message, () => location.reload());
    } finally {
      splash?.destroy();
      await hideNativeSplash();
    }
  }
}

import.meta.hot?.dispose(() => {
  stopSurfaceProtection();
  stopPresentation();
});
void start();
