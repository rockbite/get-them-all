import { z } from 'zod';
import { countries } from '../../shared/countries';

export const premiumStarterPackKey = 'premium_starter_pack';
export const premiumStarterPackSchema = z.strictObject({
  enabled: z.boolean().meta({ description: 'Show the premium starter choice to eligible players.' }),
  countries: z.array(z.enum(countries)).meta({
    description: 'Uppercase detected country codes eligible when a new starter offer opens.',
  }),
});
export type PremiumStarterPackConfig = z.infer<typeof premiumStarterPackSchema>;

export const premiumStarterPackJsonSchema = () => z.toJSONSchema(premiumStarterPackSchema);
