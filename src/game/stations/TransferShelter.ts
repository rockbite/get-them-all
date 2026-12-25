import { ClayShapes } from '../arrivals/ClayShapes';

export interface TransferExit { x: number; z: number }

/** A covered assembly area with an open front at the positive X end. */
export function addTransferShelter(shapes: ClayShapes, exit: TransferExit, accent: number) {
  const x = exit.x - .59, z = exit.z;
  const canvas = 0xe5d7bf, frame = 0x93877a;
  shapes.box(0xd6c7af, x, .025, z, 1.38, .05, 1.36, .025);
  for (const dx of [-.58, .58]) for (const dz of [-.55, .55]) {
    shapes.box(frame, x + dx, .60, z + dz, .045, 1.18, .045, .01);
  }
  shapes.box(canvas, x - .58, .59, z, .035, 1.13, 1.10, .012);
  shapes.box(canvas, x, 1.23, z, 1.45, .12, 1.42, .046);
  shapes.box(accent, x, 1.15, z, 1.43, .06, 1.39, .02);
}
