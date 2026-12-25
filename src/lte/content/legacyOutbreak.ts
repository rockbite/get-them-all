import { z } from 'zod';
import type { SkinDoc } from './types';

// Published Zombie skins through catalog 17 stored their package settings in this host field.
export const legacyOutbreakSchema = z.strictObject({
  intervalSeconds: z.number().positive(),
  maxIntervalSeconds: z.number().int().positive().optional(),
  biteIntervalSeconds: z.number().positive(),
  biteRadius: z.number().positive(),
  maxBitesPerTick: z.number().int().positive(),
  infectedColor: z.string().regex(/^#[0-9a-f]{6}$/i),
}).refine(o => o.maxIntervalSeconds === undefined ||
  (Number.isInteger(o.intervalSeconds) && o.maxIntervalSeconds >= o.intervalSeconds), 'Invalid outbreak interval range');

export type LegacyOutbreakSettings = z.infer<typeof legacyOutbreakSchema>;

export function validateLegacyOutbreak(skin: SkinDoc, issue: (rule: string, path: string, message: string) => void) {
  if (skin.requiresCatalog >= 18) {
    if (skin.outbreak) issue('S11', 'outbreak', 'Use behaviorConfig for packaged behavior settings');
    return;
  }
  if (skin.eventClass === 'zombie-outbreak' && (!skin.outbreak || !skin.assets.behavior || skin.requiresCatalog < 14))
    issue('S11', 'outbreak', 'Zombie Outbreak requires outbreak tuning, a behavior module and catalog 14');
  if (skin.outbreak?.maxIntervalSeconds !== undefined && skin.requiresCatalog < 15)
    issue('S11', 'requiresCatalog', 'Infected station arrivals require catalog 15');
  if (skin.outbreak && skin.eventClass !== 'zombie-outbreak')
    issue('S11', 'eventClass', 'Outbreak tuning requires the Zombie Outbreak behavior');
}
