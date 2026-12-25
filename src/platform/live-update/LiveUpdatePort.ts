/** The slice of @capawesome/capacitor-live-update the service uses, so tests can pass a fake. */
export interface LiveUpdatePort {
  ready(): Promise<{ readonly currentBundleId: string | null; readonly previousBundleId: string | null; readonly rollback: boolean }>;
  /** Capawesome app id baked into the binary at `cap sync`. */
  appId(): Promise<string | undefined>;
  currentBundleId(): Promise<string | null>;
  channel(): Promise<string | null>;
  nextBundleId(): Promise<string | null>;
  nativeVersionName(): Promise<string>;
  nativeBuild(): Promise<string>;
  fetchLatestBundle(): Promise<LatestBundleInfo>;
  blockedBundleIds(): Promise<readonly string[]>;
  downloadedBundleIds(): Promise<readonly string[]>;
  /** Downloads and verifies the bundle; `onProgress` receives 0..1. */
  download(bundle: DownloadableBundle, onProgress: (progress: number) => void): Promise<void>;
  setNextBundle(bundleId: string): Promise<void>;
  /** Switches back to the binary's own web bundle from the next (re)load. */
  reset(): Promise<void>;
  /** Reloads the WebView into the next bundle. */
  reload(): Promise<void>;
}

export interface LatestBundleInfo {
  readonly bundleId: string | null;
  readonly artifactType?: 'manifest' | 'zip';
  readonly downloadUrl?: string;
  readonly checksum?: string;
  readonly signature?: string;
  readonly customProperties?: Readonly<Record<string, string>>;
}

export interface DownloadableBundle {
  readonly bundleId: string;
  readonly artifactType: 'manifest' | 'zip';
  readonly url: string;
  readonly checksum?: string;
  readonly signature?: string;
}
