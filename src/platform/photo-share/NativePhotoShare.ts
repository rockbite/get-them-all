/** A temporary export folder in the app's cache (Android's FileProvider exposes only its cache-path to other apps). */
export interface PhotoShareFiles {
  /** Writes the file and returns the file:// URL the share sheet hands to the chosen app. */
  write(name: string, file: Blob): Promise<string>;
  /** Files currently in the export folder; empty when it does not exist. */
  list(): Promise<readonly { readonly name: string; readonly mtime: number }[]>;
  remove(name: string): Promise<void>;
}

export interface PhotoSharePorts {
  readonly files: PhotoShareFiles;
  /** Presents the system share sheet for one file; settles when the sheet closes. */
  open(url: string): Promise<void>;
  readonly log: Pick<Console, 'warn'>;
  now?(): number;
  later?(run: () => void, ms: number): void;
}

/**
 * A receiving app can read the shared file well after the sheet closes (an Android mail draft reads
 * its attachment on send), so exports are only removed once they are this old.
 */
export const SHARE_FILE_LIFETIME_MS = 60 * 60_000;

/** Both share plugins reject a dismissed sheet with this message (iOS: not completed; Android: RESULT_CANCELED). */
const isCancel = (error: unknown): boolean => (error as { message?: unknown } | null)?.message === 'Share canceled';

/** Hands a finished PNG to the system share sheet through a temporary file. */
export class NativePhotoShare {
  private readonly now: () => number;
  private readonly later: (run: () => void, ms: number) => void;
  /** One write per photograph, whether `prepare` or `share` asked first. */
  private readonly written = new WeakMap<File, Promise<string>>();
  constructor(private readonly ports: PhotoSharePorts) {
    this.now = ports.now ?? Date.now;
    this.later = ports.later ?? ((run, ms) => void setTimeout(run, ms));
  }

  /** Starts writing the export while the player still reads the post question, so the sheet that follows
   * opens at once. A failure is reported by the `share` that needs the file. */
  prepare(file: File): void { void this.write(file).catch(() => {}); }

  /**
   * Resolves when the sheet closes: true when the player chose a destination, false when they dismissed
   * the sheet or it never opened. Choosing a destination does not prove anything was posted there.
   * Rejects when the file cannot be written or the sheet fails. Never opens once `wanted` is false.
   */
  async share(file: File, wanted: () => boolean, opened?: () => void): Promise<boolean> {
    if (!wanted()) return false;
    const url = await this.write(file);
    // The write served this one sheet: a later share of the same photograph writes its file again.
    this.written.delete(file);
    if (!wanted()) { await this.remove(file.name); return false; }
    try { await this.ports.open(url); opened?.(); return true; }
    catch (error) { if (!isCancel(error)) throw error; opened?.(); return false; }
    finally { this.later(() => void this.prune(), SHARE_FILE_LIFETIME_MS); }
  }

  private write(file: File): Promise<string> {
    let url = this.written.get(file);
    if (!url) {
      const writing = url = this.prune().then(() => this.ports.files.write(file.name, file));
      this.written.set(file, writing);
      // A failed write is tried again by the next share of the same photograph.
      writing.catch(() => { if (this.written.get(file) === writing) this.written.delete(file); });
    }
    return url;
  }

  /** Removes exports older than their lifetime. Cleanup never blocks or fails a share. */
  private async prune(): Promise<void> {
    try {
      const cutoff = this.now() - SHARE_FILE_LIFETIME_MS;
      for (const entry of await this.ports.files.list())
        if (entry.mtime <= cutoff) await this.remove(entry.name);
    } catch (error) { this.ports.log.warn('Photo share cleanup failed', error); }
  }

  private async remove(name: string): Promise<void> {
    try { await this.ports.files.remove(name); }
    catch (error) { this.ports.log.warn('Photo share cleanup failed', error); }
  }
}
