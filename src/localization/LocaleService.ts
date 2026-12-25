import { STORAGE_PREFIX } from '../shared/constants';
export type Catalog = Readonly<Record<string, string>>;
export type MessageParams = Readonly<Record<string, string | number>>;
type PreferenceStore = Pick<Storage, 'getItem' | 'setItem'>;
const preference = STORAGE_PREFIX + ':language';

export const availableLocales = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
  { id: 'hy', name: 'Հայերեն' },
  { id: 'ar', name: 'العربية' },
  { id: 'de', name: 'Deutsch' },
  { id: 'fr', name: 'Français' },
  { id: 'it', name: 'Italiano' },
  { id: 'ja', name: '日本語' },
  { id: 'ko', name: '한국어' },
  { id: 'pl', name: 'Polski' },
  { id: 'pt-BR', name: 'Português (Brasil)' },
  { id: 'ru', name: 'Русский' },
  { id: 'tr', name: 'Türkçe' },
  { id: 'uk', name: 'Українська' },
  { id: 'zh', name: '简体中文' },
] as const;
export type LocaleId = typeof availableLocales[number]['id'];
export type ContentPluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export interface LocaleBundle {
  messages: Catalog;
  plurals?: Readonly<Record<string, Partial<Record<Intl.LDMLPluralRule, string>>>>;
}

function isSupported(id: string): id is LocaleId {
  return availableLocales.some(locale => locale.id === id);
}

export function matchLanguage(tags: readonly string[]): LocaleId {
  for (const tag of tags) {
    const normalized = tag.toLowerCase().replaceAll('_', '-');
    const base = normalized.split('-')[0];
    const exact = availableLocales.find(locale => locale.id.toLowerCase() === normalized);
    if (exact) return exact.id;
    if (base === 'pt') return 'pt-BR';
    if (base === 'zh' && /-(?:hant|tw|hk|mo)(?:-|$)/.test(normalized)) continue;
    if (isSupported(base)) return base;
  }
  return 'en';
}

const placeholder = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

/** Owns the active catalog and device choice. Only the latest selection can replace it. */
export class LocaleService {
  locale: LocaleId = 'en';
  revision = 0;
  private catalog: LocaleBundle = { messages: {} };
  private request = 0;
  private store?: PreferenceStore;
  private rules = new Intl.PluralRules('en');
  private numbers = new Intl.NumberFormat('en');
  private listeners = new Set<() => void>();

  constructor(private load: (id: LocaleId) => Promise<LocaleBundle>) {}

  async start(store: PreferenceStore | undefined, languages: readonly string[]) {
    this.store = store;
    let saved: string | null | undefined;
    try { saved = store?.getItem(preference); }
    catch { this.store = undefined; }
    const locale = saved && isSupported(saved) ? saved : matchLanguage(languages);
    try {
      await this.switchTo(locale, false);
    } catch (error) {
      // First launch must still reach the game when an optional language asset is unavailable.
      console.warn('Could not load saved game language', locale, error);
    }
  }

  async switchTo(id: string, save = true) {
    if (!isSupported(id)) throw new Error('Unsupported game language: ' + id);
    const request = ++this.request;
    const changed = id !== this.locale;
    let catalog = this.catalog;
    if (changed) {
      try {
        catalog = await this.load(id);
      } catch (error) {
        if (request === this.request) throw error;
        return;
      }
    }
    if (request !== this.request) return;
    if (save && this.store) {
      try { this.store.setItem(preference, id); }
      catch { this.store = undefined; } // Keep the selection for this session in storage-restricted playables.
    }
    if (!changed) return;
    this.catalog = catalog;
    this.locale = id;
    this.rules = new Intl.PluralRules(id);
    this.numbers = new Intl.NumberFormat(id);
    this.revision++;
    for (const listener of [...this.listeners]) listener();
  }

  onChange(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  translate(message: string, params?: MessageParams) {
    const translated = this.catalog.messages[message];
    const template = typeof translated === 'string' && translated.length ? translated : message;
    return this.format(template, params);
  }

  private format(template: string, params?: MessageParams) {
    if (!params) return template;
    return template.replace(placeholder, (symbol, key: string) => {
      const value = params[key];
      if (typeof value === 'number') return this.numbers.format(value);
      return typeof value === 'string' ? value : symbol;
    });
  }

  contentPluralParts(forms: ContentPluralForms, count: number) {
    const template = forms[this.rules.select(count)] ?? forms.other;
    const [before, ...following] = template.split('{count}');
    const number = following.length ? this.numbers.format(count) : '';
    return { before, number, after: following.join(number) };
  }

  plural(singular: string, other: string, count: number, params?: MessageParams) {
    const form = this.rules.select(count);
    const override = this.catalog.plurals?.[other]?.[form];
    const values = { ...params, count };
    return override ? this.format(override, values) : this.translate(form === 'one' ? singular : other, values);
  }
}
