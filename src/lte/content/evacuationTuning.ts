import { z } from 'zod';
import legacy from '../../game/data/event-evacuation.json';
import fitBook from '../../game/data/event-evacuation-fits.json';

const integer = z.number().int().nonnegative();
const prices = z.array(z.string().regex(/^[1-9]\d*$/)).max(100);
const wheel = <T extends z.ZodType>(field: T) => z.strictObject({
  gear: field, flywheel: field, motor: field, size: field, blade: field,
});
const policy = z.strictObject({
  distributeWholeRings: z.boolean().optional(),
  openingLoad: z.strictObject({ slot: integer, throughLevel: integer.positive(), passengers: integer.positive() }).optional(),
  autoOpenImmediateOffers: z.boolean().optional(),
  showOffersWithoutQuote: z.boolean().optional(),
  fixedClosingOffers: z.boolean().optional(),
});
export type EvacuationPolicy = z.infer<typeof policy>;

const tuning = z.strictObject({
  policy: policy.optional(),
  walkers: z.strictObject({
    minDispatchSeconds: z.number().positive(), unpaidVehicles: integer.positive(),
    walkPacePurchases: integer, fullAtLevel: integer.positive().nullable(),
    seats: z.array(integer.positive()).nonempty().nullable(),
  }),
  // `headroom` sized the first fixed wheel. Published balances still carry it.
  wheel: z.strictObject({start: wheel(integer), prices: wheel(prices), headroom: z.number().positive()}),
  maxLiveStepSeconds: z.number().positive(),
});
export type EvacuationTuning = z.infer<typeof tuning>;

/** `npm run sim:lte:fit` measures each event economy and writes its row: the station level
 * that fills a vehicle and the door ranks its venue sells, priced where traffic needs them. */
const fits = z.record(z.string(), z.strictObject({
  fullAtLevel: integer.positive(), prices: wheel(prices), policy: policy.optional(),
})).parse(fitBook);
function balanceFit(balance: object) {
  return 'id' in balance && typeof balance.id === 'string' ? fits[balance.id] : undefined;
}

/** The tuning a balance was published with. Original pinned balances predate host tuning
 * and may already be installed on an offline device. */
export function authoredEvacuationTuning(balance: object): EvacuationTuning {
  const authored: EvacuationTuning = 'evacuation' in balance ? tuning.parse(balance.evacuation) : legacy;
  if (authored.policy) {
    if (!('requiresCatalog' in balance) || typeof balance.requiresCatalog !== 'number' ||
        !Number.isSafeInteger(balance.requiresCatalog) || balance.requiresCatalog < 18)
      throw Error('Authored evacuation policy requires host catalog 18');
    return authored;
  }
  // Installed balances published before the policy field keep their original dispatch and offer behavior.
  const installedPolicy = balanceFit(balance)?.policy;
  return installedPolicy ? { ...authored, policy: installedPolicy } : authored;
}

/** Every balance was published with the same door price list, whatever its economy.
 * A fitted balance takes its vehicle fill level and door prices from the fit book. */
export function evacuationTuning(balance: object): EvacuationTuning {
  const authored = authoredEvacuationTuning(balance);
  const fit = balanceFit(balance);
  if (!fit) return authored;
  return {
    ...authored,
    walkers: {...authored.walkers, fullAtLevel: authored.walkers.fullAtLevel ?? fit.fullAtLevel},
    wheel: {...authored.wheel, prices: fit.prices},
  };
}
