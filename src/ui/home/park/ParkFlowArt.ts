import { BufferGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { flowArrows } from '../../../game/minigame/RescueFlowArt';
import type { ParkFlowPath } from '../../../game/park/ParkFlowPaths';

/** Sparse puzzle-style signs, with shared clearance where separate routes meet or overlap. */
export function parkFlowArrows(paths: readonly ParkFlowPath[]) {
  const centers: [number, number][] = [];
  const accept = (x: number, z: number) => {
    for (const [cx, cz] of centers) if (Math.hypot(x - cx, z - cz) < 1.8) return false;
    centers.push([x, z]);
    return true;
  };
  const parts = paths.map(points => flowArrows({ points }, 0, 2.8, accept));
  const geometry = parts.length ? mergeGeometries(parts, false)! : new BufferGeometry();
  for (const part of parts) part.dispose();
  return geometry;
}
