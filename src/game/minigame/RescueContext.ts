import type { Node, OrthographicCamera, Scene } from 'three/webgpu';

/** Shared presentation needed by rescue scenes; no campaign simulation or economy. */
export interface RescueContext {
  readonly camera: OrthographicCamera;
  readonly scene: Scene;
  readonly art: { readonly output: Node };
}
