import { Color, TSL } from 'three/webgpu';

// In the baked station meshes, white vertices take their paint from the plaza walls.
export const wallPaint = 0xffffff;

export function stationWallPaint() {
  const pigment = TSL.uniform(new Color());
  const isWall = TSL.vertexColor().rgb.dot(TSL.vec3(1)).greaterThanEqual(3);
  return { color: pigment.value, node: TSL.varying(TSL.select(isWall, pigment.rgb, TSL.materialColor.rgb)) };
}
