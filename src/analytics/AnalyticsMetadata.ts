import type { AnalyticsParams } from './RockbiteAnalytics';

export function normalizeCountry(value: unknown): string | undefined {
  const country = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{2}$/.test(country) && country !== 'ZZ' ? country : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function nativeDeviceParams(info: { deviceModel?: unknown; osVersion?: unknown }): AnalyticsParams {
  const device = text(info.deviceModel), os = text(info.osVersion);
  return { ...(device ? { device_model: device } : {}), ...(os ? { os_version: os } : {}) };
}

export interface NativeMetadataPorts {
  app(): Promise<{ build?: string }>;
  bundle(): Promise<{ bundleId?: string | null }>;
  device(): Promise<AnalyticsParams>;
  country(): Promise<AnalyticsParams>;
}

/** Each independent native fact can succeed on its own. Late facts only enrich future events. */
export function collectNativeAnalyticsMetadata(ports: NativeMetadataPorts, assetBuild: string | undefined,
  publish: (params: AnalyticsParams) => void, waitMs = 1000): Promise<void> {
  let nativeBuild: string | undefined, bundleId: string | undefined;
  const publishBuild = () => {
    const build = bundleId ?? nativeBuild ?? assetBuild;
    publish({ ...(build ? { build_id: build } : {}),
      ...(nativeBuild ? { native_build_id: nativeBuild } : {}),
      ...(bundleId ? { live_update_bundle_id: bundleId } : {}) });
  };
  const tasks = [
    Promise.resolve().then(() => ports.app()).then(info => { nativeBuild = text(info.build); publishBuild(); }),
    Promise.resolve().then(() => ports.bundle()).then(info => { bundleId = text(info.bundleId); publishBuild(); }),
    Promise.resolve().then(() => ports.device()).then(publish),
    Promise.resolve().then(() => ports.country()).then(publish),
  ];
  return new Promise(resolve => {
    const timeout = setTimeout(resolve, waitMs);
    void Promise.allSettled(tasks).then(() => { clearTimeout(timeout); resolve(); });
  });
}
