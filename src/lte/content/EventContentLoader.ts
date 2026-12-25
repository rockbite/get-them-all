import { loadLteBalance } from '../../../vendor/lte-runner/src/runtime/balance';
import type { ContentRef, OccurrenceDescriptor } from '../contract/calendar';
import type { ContentSource } from './ContentSource';
import type { ContentStore } from './ContentStore';
import type { ClientCatalog, ContentKind, EventContent, EventContentRefs, SkinAsset } from './types';
import { readSkin } from './readSkin';
import { readRewardPack } from './readRewardPack';
import { applyEventSceneLayout } from './eventSceneLayout';
import { resolveEventContent } from './resolveEventContent';
import { validateSkin } from './validate';
import { PackageFiles, ContentLoadError } from './PackageFiles';
export { ContentLoadError } from './PackageFiles';

export interface DownloadProgress {
  received: number;
  total: number;
  bytesPerSecond: number;
  sampledAt?: number;
}

const docKey = (kind: ContentKind, r: ContentRef) => kind + '/' + r.id + '@' + r.version + '#' + r.sha256;
const skinPrefix = (r: ContentRef) => 'skin/' + r.id + '@' + r.version + '/';
const contentKey = (r: EventContentRefs) =>
  [docKey('skin', r.skin), docKey('balance', r.balance), docKey('reward-pack', r.rewardPack)].join('|');
type FileProgress = (available: number, networkDelta: number) => void;

export class EventContentLoader {
  private resolved = new Map<string, EventContent>();
  private files: PackageFiles;
  constructor(
    private source: ContentSource,
    private store: ContentStore,
    private catalog: ClientCatalog,
    private capacity: number,
    private previewScene?: { layoutId?: string }
  ) { this.files = new PackageFiles(store); }

  private async document<T extends { id: string; version?: number; requiresCatalog?: number }>(
    kind: ContentKind, ref: ContentRef, parse: (value: unknown) => T, progress?: FileProgress, signal?: AbortSignal
  ): Promise<T> {
    const bytes = await this.files.get(docKey(kind, ref), ref, range => this.source.doc(kind, ref.id, ref.version, range), progress, signal);
    let doc: T;
    try {
      const raw = JSON.parse(new TextDecoder().decode(bytes));
      if (raw.requiresCatalog > this.catalog.version)
        throw new ContentLoadError('update-required', 'A newer event catalog is needed');
      doc = parse(raw);
    } catch (e) {
      if (e instanceof ContentLoadError) throw e;
      throw new ContentLoadError('invalid', String(e));
    }
    if (doc.id !== ref.id || (kind !== 'balance' && doc.version !== ref.version))
      throw new ContentLoadError('invalid', 'Content address mismatch');
    return doc;
  }
  private assetBytes(ref: ContentRef, asset: SkinAsset, progress?: FileProgress, signal?: AbortSignal) {
    return this.files.get('asset/' + asset.sha256, asset,
      range => this.source.asset(ref.id, ref.version, asset.file, range), progress, signal, skinPrefix(ref) + asset.file + '#' + asset.sha256);
  }
  private async image(ref: ContentRef, asset: SkinAsset) {
    return new Blob([new Uint8Array(await this.assetBytes(ref, asset))], { type: 'image/webp' });
  }
  skin(ref: ContentRef) {
    return this.document('skin', ref, readSkin);
  }
  async model(ref: ContentRef, key: string) {
    const skin = await this.skin(ref);
    const asset = Object.hasOwn(skin.assets, key) ? skin.assets[key] : undefined;
    if (!asset?.file.endsWith('.glb')) throw new ContentLoadError('invalid', 'Missing skin model: ' + key);
    return this.assetBytes(ref, asset);
  }
  async loadCard(ref: ContentRef) {
    const skin = await this.skin(ref);
    const issues = validateSkin(skin, this.catalog);
    if (issues.length) throw new ContentLoadError('invalid', issues.map(i => i.message).join(', '));
    return { skin, icon: await this.image(ref, skin.assets.icon) };
  }
  async header(ref: ContentRef) {
    const skin = await this.skin(ref);
    return this.image(ref, skin.assets.header);
  }
  peek(refs: EventContentRefs) { return this.resolved.get(contentKey(refs)); }

  /** Briefing, rewards and background settlement need only the three documents. */
  async load(refs: EventContentRefs) {
    const hit = this.peek(refs);
    if (hit) return hit;
    const skin = await this.skin(refs.skin);
    return this.resolve(refs, skin);
  }
  private async resolve(refs: EventContentRefs, skin: ReturnType<typeof readSkin>,
    balanceProgress?: FileProgress, rewardProgress?: FileProgress, signal?: AbortSignal) {
    const [balance, pack] = await Promise.all([
      this.document('balance', refs.balance, loadLteBalance, balanceProgress, signal),
      this.document('reward-pack', refs.rewardPack, readRewardPack, rewardProgress, signal),
    ]);
    try {
      const bound = resolveEventContent(refs, skin, balance, pack, () => this.catalog, this.capacity);
      const content = applyEventSceneLayout(bound, this.previewScene);
      this.resolved.set(contentKey(refs), content);
      return content;
    } catch (e) { throw new ContentLoadError('invalid', String(e)); }
  }

  async installPlayable(occurrence: OccurrenceDescriptor, pinned: ContentRef | undefined,
    report: (progress: DownloadProgress) => void, signal: AbortSignal) {
    const { skin, balance, rewardPack, playableSkin } = occurrence;
    const install = (selected: ContentRef) => this.install({skin: selected, balance, rewardPack}, report, signal);
    if (pinned) return install(pinned);
    if (playableSkin && playableSkin.sha256 !== skin.sha256) {
      try { return await install(playableSkin); }
      catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof ContentLoadError)) throw error;
      }
    }
    return install(skin);
  }

  /** Every entry checks the pinned bytes, even after a successful visit in this process. */
  async install(refs: EventContentRefs, report: (progress: DownloadProgress) => void, signal?: AbortSignal) {
    const samples: { at: number; bytes: number }[] = [];
    let total = 0;
    const started = performance.now();
    const counts = new Map<string, number>();
    const progress = (key: string): FileProgress => (bytes, delta) => {
      counts.set(key, bytes);
      const now = performance.now();
      if (delta) samples.push({at: now, bytes: delta});
      while (samples[0] && now - samples[0].at > 2000) samples.shift();
      const network = samples.reduce((sum, sample) => sum + sample.bytes, 0);
      if (total && !signal?.aborted) report({
        received: [...counts.values()].reduce((a, b) => a + b, 0), total,
        bytesPerSecond: network * 1000 / Math.max(100, Math.min(now - started, 2000)), sampledAt: now,
      });
    };
    const skin = await this.document('skin', refs.skin, readSkin, progress('skin'), signal);
    signal?.throwIfAborted();
    const assets = Object.entries(skin.assets);
    total = refs.skin.bytes + refs.balance.bytes + refs.rewardPack.bytes + assets.reduce((n, [, a]) => n + a.bytes, 0);
    const content = await this.resolve(refs, skin, progress('balance'), progress('reward-pack'), signal);
    const installed = new Map<string, Uint8Array>();
    for (const [key, asset] of assets) {
      signal?.throwIfAborted();
      const bytes = await this.assetBytes(refs.skin, asset, progress('asset/' + key), signal);
      if (key !== 'icon' && key !== 'header') installed.set(key, bytes);
    }
    signal?.throwIfAborted();
    const behavior = installed.get('behavior');
    try {
      const factory = behavior ? await (await import('../eventClass/packageRuntime')).openBehavior(behavior, skin.assets.behavior.sha256) : undefined;
      installed.delete('behavior');
      return { ...content, installed: { assets: installed, factory } };
    } catch (error) { throw new ContentLoadError('invalid', String(error)); }
  }

  async prune(keep: readonly EventContentRefs[]) {
    const live = new Set(keep.map(contentKey));
    const documents = new Set([...live].flatMap(k => k.split('|')));
    for (const key of this.resolved.keys()) if (!live.has(key)) this.resolved.delete(key);
    const skins = keep.map(r => skinPrefix(r.skin));
    const retain = new Set<string>();
    let known = true;
    for (const ref of keep) {
      const bytes = await this.store.get(docKey('skin', ref.skin));
      try {
        const skin = bytes && readSkin(JSON.parse(new TextDecoder().decode(bytes)));
        if (!skin) known = false;
        else for (const asset of Object.values(skin.assets)) retain.add('asset/' + asset.sha256);
      } catch { known = false; }
    }
    // A new announcement may reuse most of the previous skin. Wait for its manifest before collecting shared blobs.
    for (const key of await this.store.keys()) {
      const file = key.split('/part/')[0];
      if (this.files.busy(file) || documents.has(file) || skins.some(p => file.startsWith(p))) continue;
      if (file.startsWith('asset/') && (!known || retain.has(file))) continue;
      await this.store.delete(key);
    }
  }
}
