import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicNodeMaterial, TSL, Vector3, type Node, type Quaternion,
} from 'three/webgpu';
import type { EventClassScene } from '../EventClass';

/** Use the host's tumbling crowd walker, including its billboard head and flyer pose shader. */
export class AirbornePassenger {
  readonly mesh;
  private readonly tilt;
  private readonly gait;
  private readonly pivot;
  private readonly headRadius;
  private readonly headVertex;
  private readonly size = TSL.uniform(1);
  private readonly point = new Vector3();

  constructor(scene: EventClassScene) {
    let source: Mesh<BufferGeometry, MeshBasicNodeMaterial> | undefined;
    scene.root.parent?.traverse(node => {
      if (node instanceof Mesh && node.material instanceof MeshBasicNodeMaterial &&
        node.geometry.hasAttribute('personTilt') && node.geometry.hasAttribute('headCorner') &&
        node.geometry.hasAttribute('limbJoint') && node.geometry.isInstancedBufferGeometry) source = node;
    });
    if (!source) throw Error('Dinosaur Breakout requires the airborne crowd walker');

    // The single event rider has its own pose streams. The crowd keeps its live instances and GPU resources.
    const geometry = new BufferGeometry();
    geometry.setIndex(source.geometry.index!.clone());
    for (const name of ['position', 'normal', 'color', 'limbJoint', 'headCorner'])
      geometry.setAttribute(name, source.geometry.getAttribute(name).clone());
    const { position, headCorner, limbJoint } = geometry.attributes;
    let headVertex = 0, torsoTop = -Infinity;
    for (let i = 0; i < position.count; i++) {
      if (headCorner.getZ(i)) headVertex = i;
      else if (!limbJoint.getY(i)) torsoTop = Math.max(torsoTop, position.getY(i));
    }
    this.headVertex = headVertex;
    // HumanGeometry seats the head .042 units into the top of the torso.
    const headCenter = position.getY(headVertex);
    this.headRadius = headCenter - (torsoTop - .042);
    this.pivot = (headCenter + this.headRadius) / 2;
    const placement = new Float32BufferAttribute(new Float32Array(position.count * 4), 4);
    for (let i = 0; i < position.count; i++) placement.setZ(i, -this.pivot);
    this.gait = new Float32BufferAttribute(new Float32Array(position.count * 3), 3);
    this.tilt = new Float32BufferAttribute(new Float32Array(position.count * 4), 4);
    geometry.setAttribute('personPlacement', placement);
    geometry.setAttribute('personGait', this.gait);
    geometry.setAttribute('personTilt', this.tilt);

    // This mesh needs the crowd's head mask, lighting and depth shader, including when magnified on the glass.
    const material = source.material.clone();
    const planeDepth = TSL.viewZToOrthographicDepth(TSL.positionView.z, TSL.cameraNear, TSL.cameraFar);
    material.depthNode = planeDepth.add((source.material.depthNode as Node<'float'>).sub(planeDepth).mul(this.size));
    this.mesh = new Mesh(geometry, material);
    this.mesh.name = 'Tossed passenger';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    scene.root.add(this.mesh);
  }

  pose(rotation: Quaternion, phase: number, flail: number, spread: number) {
    this.size.value = this.mesh.scale.x;
    for (let i = 0; i < this.gait.count; i++) {
      this.gait.setXYZ(i, phase, flail, spread);
      this.tilt.setXYZW(i, rotation.x, rotation.y, rotation.z, rotation.w);
    }
    this.gait.needsUpdate = this.tilt.needsUpdate = true;
  }

  /** At touchdown the limbs have settled. Include the round head beyond its four coincident billboard vertices. */
  floorContact(rotation: Quaternion, clearance: number, landed: boolean) {
    const vertices = this.mesh.geometry.attributes.position;
    let low = Infinity;
    for (let i = 0; i < vertices.count; i++) {
      this.point.fromBufferAttribute(vertices, i).y -= this.pivot;
      this.point.applyQuaternion(rotation);
      low = Math.min(low, this.point.y - (i === this.headVertex ? this.headRadius : 0));
    }
    const bottom = this.mesh.position.y + low * this.mesh.scale.y;
    if (landed || bottom < .012) this.mesh.position.y += .012 + clearance - bottom;
  }
}
