import { z } from 'zod';

export const incomeBoostDockedKey = 'income_boost_docked';
export const incomeBoostDocked = z.boolean().default(false).meta({
  title: 'Campaign income boost button',
  description: 'False keeps the original lower-left tile. True shows the blue boost button above the center of the upgrade tray. The free first-boost tutorial is controlled separately by x2_boost_config.',
  examples: [false, true],
});

export const incomeBoostDockedJsonSchema = z.toJSONSchema(incomeBoostDocked);
