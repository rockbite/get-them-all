import type { DecalBatch } from '../batch/DecalBatch';
import { BarrierRun } from '../gate/BarrierGeometry';
import { ContactShadow, ContactShadowGeometry } from '../gate/ContactShadow';

const strip = (x: number, z: number, length: number, width: number) =>
  Object.assign(new BarrierRun(1), { x, z, length, thickness: width });
const bound = (x: number, z: number, length: number, width: number, blur: number) =>
  Math.abs(x) + Math.abs(z) + length + width + blur;

/** A feathered strip in the station's shared ground draw. */
export function footprint(batch: DecalBatch, x: number, z: number, length: number, width: number, blur: number, order = 0) {
  const lobe = new ContactShadowGeometry([strip(x, z, length, width)]);
  lobe.reshape(bound(x, z, length, width, blur), blur);
  return batch.part(lobe, order);
}

/** The same strip as its own mesh, for a surface with its own shader. */
export function footprintMesh(x: number, z: number, length: number, width: number, blur: number) {
  const shadow = new ContactShadow([strip(x, z, length, width)]);
  shadow.reshape(bound(x, z, length, width, blur), blur);
  return shadow;
}
