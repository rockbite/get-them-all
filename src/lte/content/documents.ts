import { layoutSchema } from '../../game/layouts/layoutValidation';
import { skinTranslationsSchema } from './skinCopy';
import { z } from 'zod';
import { consumableDeliveries, consumableIds, maxConsumablesPerReward } from '../../game/rewards/RewardItem';
import { legacyOutbreakSchema } from './legacyOutbreak';
import { skinAssetFilename } from './skinAssets';
const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const positive = z.number().int().positive();
const envelope = { id, version: positive, requiresCatalog: positive, schemaVersion: z.literal(1) };
const member = z.strictObject({ art: id, name: z.string().min(1).max(24) });
const asset = (file: string, limit: number) =>
  z.strictObject({
    file: z.literal(file),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: positive.max(limit),
  });
const modelAsset = z.strictObject({
  file: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*\.glb$/),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: positive,
});
const skinAssets = z.object({ header: asset('header.webp', 512 * 1024), icon: asset('icon.webp', 128 * 1024) })
  .catchall(z.union([modelAsset, asset('behavior.mjs', 2 * 1024 * 1024), asset('action-art.webp', 512 * 1024), asset('action-icon.webp', 128 * 1024)]))
  .refine(files => Object.entries(files).every(([key, ref]) =>
    /^[a-z0-9]+(-[a-z0-9]+)*$/.test(key) && ref.file === skinAssetFilename(key)), 'Skin asset key must match its filename');
const color = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .optional();
export const skinSchema = z.strictObject({
  ...envelope,
  format: z.literal('get-them-out.lte-skin'),
  name: z.string().min(1).max(32),
  description: z.string().min(1).max(240),
  translations: skinTranslationsSchema.optional(),
  eventClass: id,
  behaviorConfig: z.record(z.string(), z.json()).optional(),
  outbreak: legacyOutbreakSchema.optional(),
  assets: skinAssets,
  scene: z.strictObject({
    wallColor: color, floorColor: color, doorColor: color, humanColor: color, sleepingHumanColor: color,
    restingSpacing: z.number().positive().optional(),
  }),
  venues: z.array(z.strictObject({ stations: positive, layoutId: id, stationIds: z.array(id),
    presentation: z.strictObject({id,layout:layoutSchema}).optional() })).min(1),
  cast: z.strictObject({
    leads: z.record(id, member),
    support: z.array(member),
    collectors: z.array(member),
    globals: z.array(member),
  }),
});
const amount = z.string().regex(/^[1-9][0-9]{0,8}$/);
const item = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('consumable'), id: z.enum(consumableIds), delivery: z.enum(consumableDeliveries), count: positive.max(maxConsumablesPerReward) }),
  z.strictObject({ kind: z.literal('cash'), amount }),
  z.strictObject({ kind: z.literal('gems'), amount }),
  z.strictObject({ kind: z.literal('box'), box: z.enum(['small', 'big']), count: positive.max(20) }),
  z.strictObject({ kind: z.literal('manager-cards'), managerId: id, count: positive.max(500) }),
  z.strictObject({ kind: z.literal('event-manager-level'), managerId: id }),
]);
const items = (min: number, max: number) =>
  z
    .array(item)
    .min(min)
    .max(max)
    .refine((list) => {
      const targets = list.map((i) =>
        i.kind === 'consumable' ? 'consumable:' + i.id + ':' + i.delivery : 'managerId' in i ? 'manager:' + i.managerId : i.kind === 'box' ? 'box:' + i.box : i.kind
      );
      return new Set(targets).size === targets.length;
    }, 'Duplicate reward target');
export const packSchema = z
  .strictObject({
    ...envelope,
    format: z.literal('get-them-out.lte-reward-pack'),
    stages: z.array(z.strictObject({ items: items(0, 4) })).min(1),
    ranks: z.array(z.strictObject({ from: positive, to: positive, items: items(1, 6) })).min(1),
  })
  .superRefine((pack, context) => {
    if (pack.requiresCatalog < 19 && [...pack.stages, ...pack.ranks].some(row => row.items.some(item => item.kind === 'consumable'))) {
      context.addIssue({ code: 'custom', path: ['requiresCatalog'], message: 'Consumable rewards require catalog 19' });
    }
    if (pack.requiresCatalog < 13) {
      pack.stages.forEach((stage, index) => {
        if (stage.items.length === 0) context.addIssue({
          code: 'custom', path: ['stages', index, 'items'], message: 'Stages without prizes require catalog 13',
        });
      });
    }
    let from = 1;
    pack.ranks.forEach((row, index) => {
      if (row.from !== from || row.to < row.from)
        context.addIssue({
          code: 'custom',
          path: ['ranks', index],
          message: 'Expected consecutive inclusive places starting at ' + from,
        });
      from = row.to + 1;
    });
  });
