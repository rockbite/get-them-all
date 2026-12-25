import type { Node } from 'three/webgpu';
import { SceneClayBatch } from './SceneClayBatch';
import { DecalBatch } from './DecalBatch';

/** The scene's shared draws. The gate and every station register their parts here instead of making meshes and materials. */
export interface SceneArt {
  /** The display transfer every material ends with. */
  output: Node;
  /** Every plainly painted solid part. */
  clay: SceneClayBatch;
  /** Roads, banks and taxiways. Drawn before everything else on the ground. */
  ground: DecalBatch;
  /** Contact shadows and ground markings. */
  shadows: DecalBatch;
}

export function createSceneArt(output: Node): SceneArt {
  return { output, clay: new SceneClayBatch(output), ground: new DecalBatch(output, 'ground'), shadows: new DecalBatch(output, 'shadows') };
}

export const artBatches = (art: SceneArt) => [art.clay, art.ground, art.shadows];
