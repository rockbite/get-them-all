import { skinSchema } from './documents';
import type { SkinDoc } from './types';
export function readSkin(input: unknown): SkinDoc {
  return skinSchema.parse(input);
}
