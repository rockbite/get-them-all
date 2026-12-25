import { availableLocales, LocaleService, type ContentPluralForms, type LocaleId, type MessageParams } from './LocaleService';
import { prepareLanguageFont } from './hudFonts';
import type spanish from './spanish';

export { availableLocales };
export type { LocaleId, MessageParams };
export type Message = keyof typeof spanish;
async function loadLanguage(id: LocaleId) {
  await prepareLanguageFont(id);
  if (id === 'en') return { messages: {} };
  if (id === 'es') return { messages: (await import('./spanish')).default };
  if (id === 'hy') return { messages: (await import('./armenian')).default };
  return (await import(`./locales/${id}.json`)).default;
}

// Lazy event packages and the live HUD can straddle a Vite hot update. Both must
// observe the same active language until the document is closed.
const hot = import.meta.hot;
const service: LocaleService = hot
  ? (hot.data.localeService ??= new LocaleService(loadLanguage))
  : new LocaleService(loadLanguage);

function applyDocumentLanguage() {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = service.locale;
    document.documentElement.dir = service.locale === 'ar' ? 'rtl' : 'ltr';
  }
}
const stopDocumentLanguage = service.onChange(applyDocumentLanguage);
hot?.dispose(stopDocumentLanguage);

// Embedded playables may disable Web Storage, including access to the property itself.
function defaultStorage() {
  try { return globalThis.localStorage; }
  catch { return undefined; }
}

export function startLocalization(
  storage: Storage | undefined = defaultStorage(),
  languages = globalThis.navigator?.languages ?? [],
) {
  return service.start(storage, languages).then(applyDocumentLanguage);
}

export const currentLocale = () => service.locale;
export const localeRevision = () => service.revision;
let percentLocale = currentLocale();
let percentFormat = new Intl.NumberFormat(percentLocale, { style: 'percent', maximumFractionDigits: 2 });

export function percent(fraction: number) {
  const locale = currentLocale();
  if (locale !== percentLocale) {
    percentLocale = locale;
    percentFormat = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 });
  }
  return percentFormat.format(fraction);
}

export const onLocaleChange = (listener: () => void) => service.onChange(listener);
export const setLocale = (id: string) => service.switchTo(id);
export const t = (message: Message, params?: MessageParams) => service.translate(message, params);
export const plural = (singular: Message, other: Message, count: number, params?: MessageParams) =>
  service.plural(singular, other, count, params);
/** English text from content data, including older payloads with no catalog entry. */
export const tContent = (message: string, params?: MessageParams) => service.translate(message, params);

export const contentPluralParts = (forms: ContentPluralForms, count: number) => service.contentPluralParts(forms, count);
