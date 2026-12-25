import portraitUrl from './portraits.webp?url';
import atlas from './portraits.json';

export const managerIconIds = atlas.ids;
export const managerIconSize = atlas.size;

export function managerIconOrigin(index: number) {
  return { x: (index % atlas.columns) * atlas.size, y: Math.floor(index / atlas.columns) * atlas.size };
}

let portraits: Promise<HTMLImageElement> | undefined;
export function preloadPortrait() {
  if (!portraits) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = portraitUrl;
    portraits = img
      .decode()
      .then(() => img)
      .catch((error) => {
        portraits = undefined;
        throw error;
      });
  }
  return portraits;
}
