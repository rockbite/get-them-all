import { Group, type Mesh } from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { EventClassScene } from '../EventClass';

function ease(start: number, end: number, time: number) {
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

/** Seconds from the start of a capture until the falling cage first touches the ground. */
export const cageLanding = .22;
const dropHeight = 2.4;
const bounceSeconds = .17;

/** Height and vertical scale of the capturing cage: it accelerates down, squashes on impact and bounces twice. */
function landing(seconds: number) {
  if (seconds < cageLanding) {
    const fall = seconds / cageLanding;
    return { lift: dropHeight * (1 - fall * fall), squash: 1 + .07 * fall * fall };
  }
  const after = seconds - cageLanding, phase = Math.PI * after / bounceSeconds;
  return {
    lift: .18 * Math.exp(-7 * after) * Math.abs(Math.sin(phase)),
    squash: 1 - .18 * Math.exp(-9 * after) * Math.cos(2 * phase),
  };
}

/** The front gate's authored origin is on its hinge. Both rigid parts share the plaza's clay draw. */
export class TransportCage {
  readonly root = new Group();
  private readonly door: ReturnType<EventClassScene['clay']>;
  private readonly skidEdge: number;

  constructor(scene: EventClassScene, model: GLTF) {
    model.scene.updateMatrixWorld(true);
    const frame = model.scene.getObjectByName('Body') as Mesh | undefined;
    const gate = model.scene.getObjectByName('Gate') as Mesh | undefined;
    if (!frame?.isMesh || !gate?.isMesh || !frame.geometry.hasAttribute('color') || !gate.geometry.hasAttribute('color'))
      throw Error('Dinosaur Breakout requires a painted transport cage with a hinged gate');

    const paint = scene.paint(.62);
    const hinge = new Group();
    gate.matrixWorld.decompose(hinge.position, hinge.quaternion, hinge.scale);
    this.skidEdge = Math.abs(hinge.position.x);
    this.door = scene.buildParts(() => {
      const body = scene.clay(frame.geometry.clone().applyMatrix4(frame.matrixWorld), paint);
      const door = scene.clay(gate.geometry.clone(), paint);
      hinge.add(door);
      this.root.add(body, hinge);
      return door;
    });
    this.root.name = 'Dinosaur transport cage';
    this.root.visible = false;
    scene.root.add(this.root);
  }

  pose(x: number, z: number, yaw: number, escaping: boolean, seconds: number) {
    // On capture the cage lands with a squash and two small bounces, then the gate swings shut.
    // Only the cage deforms. Its origin is on the ground, so it squashes toward the plaza.
    const { lift: drop, squash } = escaping ? { lift: 0, squash: 1 } : landing(seconds);
    const open = escaping ? ease(.12, .43, seconds) : 1 - ease(.34, .66, seconds);
    this.door.rotation.y = -1.82 * open;
    const spread = 1 / Math.sqrt(squash);
    this.root.scale.set(spread, squash, spread);

    // The gate bursts open before the Allosaurus knocks the frame sideways over its skid.
    const tip = escaping ? ease(.40, .98, seconds) : 0;
    const roll = -1.65 * tip;
    const shake = escaping ? Math.sin(seconds * 48) * .026 * (1 - ease(.16, .36, seconds)) : 0;
    const shift = this.skidEdge * (1 - Math.cos(roll));
    const settle = escaping ? (2 * this.skidEdge + .6) * ease(.95, 1.2, seconds) : 0;
    this.root.position.set(x + Math.cos(yaw) * shift, .012 + drop - this.skidEdge * Math.sin(roll) - settle,
      z - Math.sin(yaw) * shift);
    this.root.rotation.set(0, yaw, roll + shake, 'YXZ');
  }
}
