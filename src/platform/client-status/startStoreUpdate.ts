import { App } from '@capacitor/app';
import { LiveUpdate } from '@capawesome/capacitor-live-update';
import type { LteHttp } from '../../lte/net/LteHttp';
import type { LoadingSplash } from '../../ui/LoadingSplash';
import { installAppLifecycle } from '../native/AppLifecycle';
import { nativePlatform } from '../native/NativePlatform';
import { needsStoreUpdate } from './storeUpdate';

export async function startStoreUpdate(http: LteHttp, baseUrl: string, storage: Storage, splash: LoadingSplash) {
  const { platform } = nativePlatform;
  if (platform === 'web') return false;
  const check = () => needsStoreUpdate(platform, baseUrl, storage, () => http.storeMinimums(),
    async () => (await App.getInfo()).version);
  if (!await check()) return false;
  await splash.requireUpdate(platform);
  // This is a successful boot. Skipping the normal live-update check must not roll back this bundle.
  await LiveUpdate.ready().catch(console.warn);
  const lifecycle = new AbortController();
  installAppLifecycle({
    background() {},
    foreground() {
      void check().then(blocked => {
        if (!blocked) {
          lifecycle.abort();
          location.reload();
        }
      }).catch(console.warn);
    },
  }, lifecycle.signal);
  return true;
}
