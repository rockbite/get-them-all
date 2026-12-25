import { currentLocale } from './index';

/** Standalone labels often start uppercase. German nouns keep their capital inside a sentence. */
export function inlineNoun(label: string) {
  const locale = currentLocale();
  return locale === 'de' ? label : label.toLocaleLowerCase(locale);
}
