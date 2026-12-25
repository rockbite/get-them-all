import { LiveUpdate } from '@capawesome/capacitor-live-update';
import type { LiveUpdatePort } from './LiveUpdatePort';

/** LiveUpdatePort over the Capawesome plugin. Native only; the caller checks the platform first. */
export function capawesomeLiveUpdatePort(): LiveUpdatePort {
  return {
    ready: () => LiveUpdate.ready(),
    appId: async () => (await LiveUpdate.getConfig()).appId ?? undefined,
    currentBundleId: async () => (await LiveUpdate.getCurrentBundle()).bundleId,
    channel: async () => (await LiveUpdate.getChannel()).channel,
    nextBundleId: async () => (await LiveUpdate.getNextBundle()).bundleId,
    nativeVersionName: async () => (await LiveUpdate.getVersionName()).versionName,
    nativeBuild: async () => (await LiveUpdate.getVersionCode()).versionCode,
    fetchLatestBundle: () => LiveUpdate.fetchLatestBundle(),
    blockedBundleIds: async () => (await LiveUpdate.getBlockedBundles()).bundleIds,
    downloadedBundleIds: async () => (await LiveUpdate.getDownloadedBundles()).bundleIds,
    async download(bundle, onProgress) {
      const listener = await LiveUpdate.addListener('downloadBundleProgress', event => {
        if (event.bundleId === bundle.bundleId && event.totalBytes > 0 && Number.isFinite(event.progress))
          onProgress(Math.max(0, Math.min(1, event.progress)));
      });
      try {
        await LiveUpdate.downloadBundle(bundle);
      } finally {
        await listener.remove();
      }
    },
    setNextBundle: bundleId => LiveUpdate.setNextBundle({ bundleId }),
    reset: () => LiveUpdate.reset(),
    reload: () => LiveUpdate.reload(),
  };
}
