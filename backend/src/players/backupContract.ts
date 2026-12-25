import { validProfileFlag } from '../../../src/shared/countries';
import { z } from 'zod';
import { portraitIds, validName } from '../../../src/lte/contract/publicProfile';
export const revision = z.number().int().nonnegative();
export const profileSchema = z.object({
  name: z.string().min(1).max(20).refine(validName),
  avatar: z.string().refine(id => portraitIds.includes(id)),
  country: z.string().refine(validProfileFlag).optional(),
  introduced: z.boolean().optional(),
});
const snapshot = z.object({
  version: z.literal(1), profile: profileSchema,
  campaign: z.object({ version: z.literal(3), run: z.object({}).passthrough(), levelIndex: revision, location: revision }).passthrough(),
  events: z.array(z.object({ playerId: z.string(), occurrenceId: z.string().min(1).max(180), version: z.literal(1) }).passthrough()).max(128),
});
export const backupWrite = z.object({ playerId: z.string(), revision, sourceRevision: revision.optional(), snapshot });
export const backupHead = 'id AS "playerId", backup_revision AS revision, backup_time AS "savedAt", recovery_hash IS NOT NULL AS "hasKey", firebase_method AS method';
