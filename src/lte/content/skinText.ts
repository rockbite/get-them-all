import { currentLocale, contentPluralParts, tContent } from '../../localization';
import type { SkinHeading } from './skinCopy';
import type { CastMember, SkinDoc } from './types';

export function skinName(skin: SkinHeading, locale: string = currentLocale()) {
  return skin.translations?.[locale]?.name ?? skin.name;
}

export function skinDescription(skin: SkinHeading, locale: string = currentLocale()) {
  return skin.translations?.[locale]?.description ?? skin.description;
}

export function castName(skin: SkinDoc, member: CastMember, locale: string = currentLocale()) {
  return skin.translations?.[locale]?.cast?.[member.sourceArt ?? member.art] ?? member.name;
}

function translatedMessage(skin: SkinDoc, english: string, locale: string) {
  const messages = skin.translations?.[locale]?.messages;
  return messages && Object.hasOwn(messages, english) ? messages[english] : undefined;
}

/** Downloaded behavior supplies the English fallback; its translations are pinned to the same skin. */
export function packageText(skin: SkinDoc, english: string, locale: string = currentLocale()) {
  return translatedMessage(skin, english, locale) ?? english;
}

/** Optional action labels can reuse an existing game translation or supply a skin translation. */
export function actionText(skin: SkinDoc, english: string) {
  return translatedMessage(skin, english, currentLocale()) ?? tContent(english);
}

export function packagePluralParts(skin: SkinDoc, singular: string, other: string, count: number) {
  const forms = skin.translations?.[currentLocale()]?.plurals?.[other];
  return contentPluralParts(forms ?? { other: count === 1 ? singular : other }, count);
}
