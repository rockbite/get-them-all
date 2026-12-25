import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { nativePlatform } from '../native/NativePlatform';
import { NativePhotoShare, type PhotoShareFiles } from './NativePhotoShare';

/** Android: cacheDir, listed as a cache-path in android/app/src/main/res/xml/file_paths.xml. iOS: Library/Caches. */
const directory = Directory.Cache;
const FOLDER = 'photo-share';
const MISSING = 'OS-PLUG-FILE-0008';

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => { const url = String(reader.result); resolve(url.slice(url.indexOf(',') + 1)); };
    reader.onerror = () => reject(reader.error ?? new Error('The photo could not be read'));
    reader.readAsDataURL(blob);
  });
}

const files: PhotoShareFiles = {
  // Without an encoding the plugin decodes base64; Blob data is web-only.
  async write(name, file) {
    return (await Filesystem.writeFile({ path: `${FOLDER}/${name}`, directory, data: await base64(file), recursive: true })).uri;
  },
  async list() {
    try { return (await Filesystem.readdir({ path: FOLDER, directory })).files; }
    catch (error) { if ((error as { code?: unknown } | null)?.code === MISSING) return []; throw error; }
  },
  async remove(name) {
    await Filesystem.deleteFile({ path: `${FOLDER}/${name}`, directory });
  },
};

/** The store app's system share sheet for Photo Booth pictures; null in the browser, which keeps its PNG download. */
export const photoShare: NativePhotoShare | null = nativePlatform.isNative
  ? new NativePhotoShare({ files, open: async url => { await Share.share({ files: [url] }); }, log: console })
  : null;
