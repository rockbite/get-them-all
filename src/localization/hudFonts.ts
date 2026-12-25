/// <reference types="vite/client" />
import type { LocaleId } from './LocaleService';

const loaded = new Map<string, Promise<void>>();
const cjkFonts = { ja: 'Gate Japanese', ko: 'Gate Korean', zh: 'Gate Chinese' } as const;
export const isCjkLocale = (id: LocaleId): id is keyof typeof cjkFonts => id === 'ja' || id === 'ko' || id === 'zh';
// Asap carries the HUD's Latin and Vietnamese text. Other scripts fall through to the packaged Noto faces.
const hudFonts = ['Asap', 'Gate Arabic', 'Gate Arabic Names', 'Gate Extended', 'Gate Armenian', 'Gate Native Names', 'Gate Korean Names', 'Arial', 'sans-serif'] as const;
const genericFamilies = new Set<string>(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);
// Pixi quotes the names of a style's fontFamily array in place, so every caller gets its own copy.
export const hudFontFamilies = (): string[] => [...hudFonts];
export const fontFamilies = (id: LocaleId): string[] => isCjkLocale(id) ? [cjkFonts[id], ...hudFonts] : [...hudFonts];

/** Bitmap HUD faces: body text is Asap Bold, values and buttons ExtraBold, dialog titles Black. */
export const hudFontWeight = (base: string) =>
  base === 'Gate medium' ? '500' : base === 'Gate black' ? '900' : base === 'Gate bold' || base === 'Gate shadow' ? '800' : '700';

/** CSS font shorthand for canvas 2D text. A canvas ignores an invalid value and keeps drawing at 10px. */
export function canvasFont(id: LocaleId, weight: number, size: number) {
  const stack = fontFamilies(id).map(name => genericFamilies.has(name) ? name : '"' + name + '"');
  return weight + ' ' + size + 'px ' + stack.join(', ');
}

function loadFace(family: string, file: string, unicodeRange?: string, weight = '100 900') {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  const previous = loaded.get(family);
  if (previous) return previous;
  const asset = new URL('assets/fonts/' + file + '.woff2', new URL(import.meta.env.BASE_URL, document.baseURI));
  const descriptors: FontFaceDescriptors = { weight };
  if (unicodeRange) descriptors.unicodeRange = unicodeRange;
  const face = new FontFace(family, 'url("' + asset.href + '")', descriptors);
  const loading = face.load().then(font => { document.fonts.add(font); }).catch(error => {
    loaded.delete(family);
    throw error;
  });
  loaded.set(family, loading);
  return loading;
}

/** Load the Latin HUD face before a bitmap font caches any glyphs drawn with a fallback. */
export function loadHudFace() {
  return loadFace('Asap', 'asap', undefined, '500 900');
}

/** The picker must be able to draw every language's own name before selecting it. */
export async function ensureHudFonts() {
  await Promise.all([
    loadHudFace(),
    loadFace('Gate Armenian', 'noto-sans-armenian', 'U+0530-058F,U+FB13-FB17'),
    loadFace('Gate Arabic Names', 'picker-arabic', 'U+0600-06FF'),
    loadFace('Gate Extended', 'noto-extended', 'U+0100-052F,U+1E00-1EFF,U+2116'),
    loadFace('Gate Native Names', 'picker-han'),
    loadFace('Gate Korean Names', 'picker-hangul'),
  ]);
}

export async function prepareLanguageFont(id: LocaleId) {
  if (isCjkLocale(id)) await loadFace(cjkFonts[id], 'noto-' + id);
  if (id === 'ar') await loadFace('Gate Arabic', 'noto-arabic', 'U+0600-06FF,U+0750-077F,U+08A0-08FF');
  if (id === 'hy') await ensureHudFonts();
}
