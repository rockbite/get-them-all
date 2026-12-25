import { ContentLoadError } from './PackageFiles';

export interface ContentStore {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, bytes: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

/** Only committed IndexedDB transactions count as downloaded checkpoints. */
export class IndexedContentStore implements ContentStore {
  private db?: Promise<IDBDatabase>;
  private database() {
    return this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('get-them-out:lte-content', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('bytes');
      let blocked = false;
      open.onblocked = () => { blocked = true; reject(Error('Event storage is in use')); };
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); this.db = undefined; };
        resolve(db);
      };
    }).catch(error => { this.db = undefined; throw error; });
  }
  private async run<T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>) {
    try {
      const db = await this.database();
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('bytes', mode);
        const request = op(tx.objectStore('bytes'));
        tx.oncomplete = () => resolve(request.result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } catch (error) { throw new ContentLoadError('storage', String(error)); }
  }
  get(key: string): Promise<Uint8Array | undefined> { return this.run('readonly', s => s.get(key)); }
  async put(key: string, bytes: Uint8Array) { await this.run('readwrite', s => s.put(bytes, key)); }
  async delete(key: string) { await this.run('readwrite', s => s.delete(key)); }
  async keys() { return (await this.run('readonly', s => s.getAllKeys())).map(String); }
}
