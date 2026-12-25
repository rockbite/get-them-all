import { z } from 'zod';

const name = z.string().trim().min(1).max(64);
const description = z.string().trim().min(1).max(400);
const locale = z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);
const heading = z.strictObject({ name: name.optional(), description: description.optional() });

/** Small enough for the calendar. Localized cast and behavior text travels only with the skin. */
export const skinHeadingSchema = z.strictObject({
  name, description, translations: z.record(locale, heading).optional(),
});
export type SkinHeading = z.infer<typeof skinHeadingSchema>;
const pluralForms = z.strictObject({
  zero: description.optional(), one: description.optional(), two: description.optional(),
  few: description.optional(), many: description.optional(), other: description,
});
export const skinTranslationsSchema = z.record(locale, heading.extend({
  cast: z.record(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), name).optional(),
  messages: z.record(z.string().min(1).max(400), description).optional(),
  plurals: z.record(z.string().min(1).max(400), pluralForms).optional(),
}));
export type SkinTranslations = z.infer<typeof skinTranslationsSchema>;

export function skinHeading(skin: SkinHeading): SkinHeading {
  const { name, description, translations } = skin;
  if (!translations) return { name, description };
  const headings: NonNullable<SkinHeading['translations']> = {};
  for (const [locale, entry] of Object.entries(translations)) {
    if (entry.name || entry.description) headings[locale] = { name: entry.name, description: entry.description };
  }
  return { name, description, translations: headings };
}
