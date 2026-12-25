import { z } from 'zod';
import { harborProps } from './harborProps';

export const terminalTypes = [
  'disc',
  'subway',
  'bus',
  'ambulance',
  'ferry',
  'train',
  'local-train',
  'helipad',
  'twin-prop',
  'jumbo',
  'zeppelin',
  'starship',
] as const;
const number = z.number().min(-250).max(250);
const angle = z.number().min(-360).max(360);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
export const layoutIdPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const slot = z.strictObject({ depth: number.positive(), side: number, yaw: angle });
const binding = z.strictObject({
  slot: z.number().int().nonnegative(),
  type: z.enum(terminalTypes),
  model: z.literal('rescue-boat').optional(),
  paint: hex.optional(),
});
const section = z.strictObject({ depth: number, left: number, right: number });
const terrain = z.strictObject({
  water: hex,
  paving: hex.optional(),
  terraced: z.strictObject({
    dryApron: number, transition: number.positive(), bridgeHalfWidth: number.positive(),
    treadBevel: number.positive().optional(),
    streetHalfWidth: number.positive().optional(),
    squareStart: number, squareFlare: number.nonnegative(), endRetreat: z.number().min(0).max(1),
    midRise: z.number().gt(0).lt(1).optional(),
    canalHeight: number, freeboard: z.number().min(0).max(.99),
    profile: z.array(z.tuple([z.number().min(0).max(1), number])).length(6)
      .refine(rows=>rows[0][0]===0 && rows[5][0]===1 &&
        rows.every(([t,y],i)=>i===0 || t>rows[i-1][0] && y>rows[i-1][1]), 'Use six rising terrace samples'),
  }).optional(),
  shore: z.array(section).min(2).max(64),
  props: z.array(z.strictObject({ kind: z.enum(harborProps), depth: number, side: number, yaw: angle })).max(24),
});
export const layoutSchema = z
  .strictObject({
    packageOnly: z.boolean().optional(),
    slots: z.array(slot).min(1).max(10),
    stations: z.record(z.string().regex(layoutIdPattern), binding),
    openingView: z.strictObject({ focusDepth: number, zoom: z.number().min(0.15).max(2), yaw: angle }),
    terrain: terrain.optional(),
  })
  .superRefine((layout, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message });
    const entries = Object.values(layout.stations);
    if (
      entries.length !== layout.slots.length ||
      new Set(entries.map((s) => s.slot)).size !== entries.length ||
      entries.some((s) => s.slot >= layout.slots.length)
    )
      fail('Assign each station to one distinct slot.');
    if (entries.some((s) => (s.model && (s.type !== 'ferry' || !layout.terrain)) || (s.paint && !s.model)))
      fail('Rescue ferries need a ferry berth and a waterfront.');
    const outer = layout.terrain?.shore.at(-1);
    if (outer && outer.left !== outer.right && outer.right - outer.left < 2)
      fail('Leave at least two units across the outer end for waiting walkers.');
    if (layout.terrain?.shore.some((s, i, rows) => s.left > s.right || (s.left === s.right && i !== rows.length-1) || (i > 0 && s.depth <= rows[i - 1].depth)))
      fail('Shore sections need increasing depths and a left edge below the right edge.');
  });
