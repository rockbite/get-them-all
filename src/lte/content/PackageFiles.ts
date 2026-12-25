import { sha256Bytes } from '../../live-ops/Sha256';
import type { ContentStore } from './ContentStore';
import type { SkinAsset } from './types';

export type ContentFailure = 'network' | 'integrity' | 'invalid' | 'update-required' | 'storage';
export class ContentLoadError extends Error {
  constructor(readonly reason: ContentFailure, message: string, options?: ErrorOptions) { super(message, options); }
}

export interface ByteRange { start: number; end: number; total: number }
export const chunkSize = 64 * 1024;
type Stamp = Pick<SkinAsset, 'bytes' | 'sha256'>;
type Progress = (available: number, networkDelta: number) => void;
type Read = (range?: ByteRange) => Promise<Uint8Array>;

async function valid(data: Uint8Array, stamp: Stamp) {
  if (data.length !== stamp.bytes) return false;
  const hash = globalThis.crypto?.subtle
    ? new Uint8Array(await crypto.subtle.digest('SHA-256', data as Uint8Array<ArrayBuffer>))
    : sha256Bytes(data);
  return [...hash].map(n => n.toString(16).padStart(2, '0')).join('') === stamp.sha256;
}

/** Completed files keep their original cache keys. Checkpoints belong to that exact hash. */
export class PackageFiles {
  private pending = new Map<string, {
    result: Promise<Uint8Array>;
    listeners: Set<Progress>;
    available: number;
  }>();
  constructor(private store: ContentStore) {}

  busy(key: string) { return this.pending.has(key.split('/part/')[0]); }

  get(key: string, stamp: Stamp, read: Read, progress?: Progress, signal?: AbortSignal, previousKey?: string) {
    signal?.throwIfAborted();
    let job = this.pending.get(key);
    if (!job) {
      const listeners = new Set<Progress>();
      const transfer = { listeners, available: 0, result: this.read(key, stamp, read, (available, delta) => {
        transfer.available = available;
        for (const fn of listeners) fn(available, delta);
      }, () => listeners.size > 0, previousKey).finally(() => {
        if (this.pending.get(key) === transfer) this.pending.delete(key);
      }) };
      this.pending.set(key, transfer);
      job = transfer;
    }
    const listener: Progress = (bytes, delta) => progress?.(bytes, delta);
    job.listeners.add(listener);
    listener(job.available, 0);
    const active = job;
    const detach = () => active.listeners.delete(listener);
    signal?.addEventListener('abort', detach, {once: true});
    return active.result.finally(() => {
      detach();
      signal?.removeEventListener('abort', detach);
    });
  }

  private async read(key: string, stamp: Stamp, read: Read, progress: Progress, needed: () => boolean, previousKey?: string) {
    let cached = await this.store.get(key);
    if (!cached && previousKey) {
      const previous = await this.store.get(previousKey);
      if (previous && await valid(previous, stamp)) {
        await this.store.put(key, previous);
        cached = previous;
        await this.store.delete(previousKey);
      }
    }
    if (cached && await valid(cached, stamp)) {
      progress(cached.length, 0);
      return cached;
    }
    if (cached) await this.store.delete(key);
    const result = new Uint8Array(stamp.bytes);
    const ranged = result.length > chunkSize;
    const checkpoints = ranged ? Array.from({length: Math.ceil(result.length / chunkSize)},
      (_, i) => key + '/part/' + i * chunkSize) : [];
    for (let start = 0; start < result.length; start += chunkSize) {
      if (!needed()) throw new DOMException('Download cancelled', 'AbortError');
      const end = Math.min(start + chunkSize, result.length) - 1;
      const checkpoint = key + '/part/' + start;
      let chunk = ranged ? await this.store.get(checkpoint) : undefined;
      let network = 0;
      if (chunk?.length !== end - start + 1) {
        try { chunk = await read(ranged ? {start, end, total: result.length} : undefined); }
        catch (e) { throw new ContentLoadError('network', String(e), { cause: e }); }
        network = chunk.length;
        // Old servers may ignore Range. A complete body still needs the full pinned digest.
        if (ranged && chunk.length === result.length) {
          result.set(chunk);
          progress(result.length, network);
          break;
        }
        if (chunk.length !== end - start + 1) throw new ContentLoadError('integrity', 'Unexpected byte count for ' + key);
        if (ranged) await this.store.put(checkpoint, chunk);
      }
      result.set(chunk, start);
      progress(end + 1, network);
    }
    const intact = await valid(result, stamp);
    if (intact) await this.store.put(key, result);
    await Promise.all(checkpoints.map(part => this.store.delete(part)));
    if (!intact) throw new ContentLoadError('integrity', 'Hash mismatch for ' + key);
    return result;
  }
}

export function rangeHeader(range: ByteRange) { return 'bytes=' + range.start + '-' + range.end; }
export function checkRange(status: number, actual: string | null | undefined, range?: ByteRange) {
  if (status === 206 && (!range || actual !== 'bytes ' + range.start + '-' + range.end + '/' + range.total))
    throw Error('Content range does not match request');
}
