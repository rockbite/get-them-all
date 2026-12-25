import { z } from 'zod';

const tint = z.string().regex(/^#[a-f0-9]{6}$/i).optional();
export const flavourSchema = z.strictObject({
  schemaVersion: z.literal(1),
  name: z.string().trim().min(1).max(60),
  skin: z.strictObject({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    version: z.number().int().positive(),
  }),
  scene: z.strictObject({ wallColor: tint, doorColor: tint, humanColor: tint, sleepingHumanColor: tint, floorColor: tint }),
});
export type Flavour = z.infer<typeof flavourSchema>;
