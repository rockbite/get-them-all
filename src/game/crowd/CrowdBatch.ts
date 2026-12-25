import {
  Float32BufferAttribute, Group, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry,
  Points, PointsNodeMaterial, TSL, type InstancedBufferAttribute, type Node,
} from 'three/webgpu';
import type { SceneSettings } from '../settings';
import { vipWalkerScale } from './vipAppearance';
import { HumanGeometry } from './HumanGeometry';
import { contactMaterial, humanMaterial, setWalkerLight, personGait, personPlacement, polishedGold } from './crowdMaterials';
import type { WalkAtlas } from './WalkAtlas';
import { ATLAS_CENTER_Y } from './WalkSpriteQuad';

export type CrowdTier = 'walker' | 'sprite' | 'point';

function instancedPlane(shape: PlaneGeometry) {
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(shape.index);
  for (const name of ['position', 'normal', 'uv']) geometry.setAttribute(name, shape.attributes[name]);
  return geometry;
}

export class CrowdBatch {
  readonly root = new Group();
  readonly geometry: HumanGeometry;
  private readonly surface: ReturnType<typeof humanMaterial>;
  private readonly stamp: ReturnType<typeof contactMaterial>;
  private readonly body: Mesh;
  private readonly shadow: Mesh<InstancedBufferGeometry>;
  private readonly sprite: Mesh<InstancedBufferGeometry, MeshBasicNodeMaterial>;
  private readonly point: Points<InstancedBufferGeometry, PointsNodeMaterial>;
  count = 0;
  get usesSprites() { return this.root.visible && this.sprite.visible; }

  private shadowStrength = 1;

  constructor(atlas: WalkAtlas, detail: 'game' | 'reference', place: Node<'vec4'> = personPlacement,
    gait: Node<'vec3'> = personGait, falls = false, scale: Node<'float'> = TSL.float(1), tint?: Node<'vec3'>,
    groundY: Node<'float'> = TSL.float(0), shadowY = groundY, role?: Node<'float'>, gold?: Node<'float'>, whiteBody = role,
    pose?: Node<'vec4'>) {
    const vipScale = role ? role.greaterThan(0).select(vipWalkerScale, 1) : TSL.float(1);
    const modelScale = scale.mul(vipScale);
    const lift = place.z;
    // The quaternion supplies yaw. Packing height here keeps the compact flyer at WebGPU’s eight-buffer limit.
    if (falls) place = TSL.vec4(place.xy, 0, 1);
    this.geometry = new HumanGeometry(detail);
    this.surface = humanMaterial(detail === 'game', place, gait, falls, modelScale, tint, groundY, whiteBody, gold, pose);
    this.body = new Mesh(this.geometry, this.surface.material);
    this.stamp = contactMaterial(place, pose ? modelScale.mul(pose.z) : modelScale, shadowY);
    this.shadow = new Mesh(instancedPlane(new PlaneGeometry(1.4, .94).rotateX(-Math.PI / 2).translate(.36, 0, 0)), this.stamp.material);
    const spriteMaterial = new MeshBasicNodeMaterial();
    // The white VIP atlas panel doubles as a baked light map for the gold finish.
    const whitePanel = whiteBody && gold ? whiteBody.max(gold) : whiteBody;
    const sprite = atlas.sample(place, falls ? TSL.vec3(0) : gait, whitePanel);
    const claySprite = tint ? sprite.rgb.mul(tint) : sprite.rgb;
    spriteMaterial.colorNode = gold && tint ? gold.greaterThan(.5).select(polishedGold(tint, sprite.r), claySprite) : claySprite;
    spriteMaterial.opacityNode = sprite.a;
    spriteMaterial.alphaTest = .25;
    const height = (falls ? lift : groundY).add(modelScale.mul(ATLAS_CENTER_Y));
    const center = TSL.vec3(place.x, height, place.y);
    let corner = TSL.positionGeometry.xy;
    if (falls) {
      const q = TSL.attribute('personTilt', 'vec4');
      const up = TSL.vec3(0, 1, 0);
      const top = up.add(q.xyz.cross(q.xyz.cross(up).add(up.mul(q.w))).mul(2));
      const right = TSL.cameraWorldMatrix.mul(TSL.vec4(1, 0, 0, 0)).xyz;
      const vertical = TSL.cameraWorldMatrix.mul(TSL.vec4(0, 1, 0, 0)).xyz;
      const projected = TSL.vec2(top.dot(right), top.dot(vertical));
      const axis = projected.div(projected.length().max(.0001));
      corner = TSL.vec2(axis.y, axis.x.negate()).mul(corner.x).add(axis.mul(corner.y));
    }
    const billboardOffset = TSL.cameraWorldMatrix.mul(TSL.vec4(corner, 0, 0)).xyz;
    spriteMaterial.positionNode = center.add(billboardOffset.mul(modelScale));
    this.sprite = new Mesh(instancedPlane(atlas.spriteQuad), spriteMaterial);
    const pointMaterial = new PointsNodeMaterial({ size: 1, sizeAttenuation: false, alphaToCoverage: false });
    // Keep an active divisor-zero position on the WebGL 2 point draw.
    pointMaterial.positionNode = center.add(TSL.positionGeometry);
    // Hardware points bottom out at one pixel. Fade its coverage as the figure shrinks.
    const dot = whitePanel ? TSL.varying(whitePanel).greaterThan(0).select(TSL.vec3(1), TSL.materialColor.rgb) : TSL.materialColor.rgb;
    if (tint || role) pointMaterial.colorNode = tint ? dot.mul(tint) : dot;
    pointMaterial.transparent = true;
    pointMaterial.opacityNode = TSL.varying(scale);
    pointMaterial.sizeNode = vipScale.div(TSL.screenDPR);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0], 3));
    this.point = new Points(geometry, pointMaterial);
    this.root.add(this.body, this.shadow, this.sprite, this.point);
    for (const object of this.root.children) object.frustumCulled = false;
    this.show('walker');
  }

  bindStreams(placement: InstancedBufferAttribute, gait: InstancedBufferAttribute,
    tilt?: InstancedBufferAttribute) {
    if (tilt) {
      this.geometry.setAttribute('personTilt', tilt);
      this.sprite.geometry.setAttribute('personTilt', tilt);
    }
    for (const g of [this.geometry, this.sprite.geometry, this.shadow.geometry, this.point.geometry]) {
      g.setAttribute('personPlacement', placement);
      g.setAttribute('personGait', gait);
    }
  }

  bindAttribute(name: string, values: InstancedBufferAttribute) {
    for (const g of [this.geometry, this.sprite.geometry, this.shadow.geometry, this.point.geometry])
      g.setAttribute(name, values);
  }

  apply(s: SceneSettings) {
    this.geometry.reshape(s);
    this.surface.bodyPivot.value = (.335 * s.legLength + .565 * s.bodyHeight + .45 * s.headSize - .104) / 2;
    this.surface.material.color.set(s.humanColor);
    this.point.material.color.set(s.humanColor);
    this.surface.headSize.value.set(.225 * s.headSize, s.headWidth);
    this.shadowStrength = s.shadowStrength;
    const azimuth = s.lightAngle * Math.PI / 180;
    this.stamp.direction.value.set(Math.cos(azimuth), Math.sin(azimuth));
    setWalkerLight(this.surface.keyDirection.value, azimuth);
    this.surface.contrast.value = s.contrast;
    this.stamp.size.value.set(.22 * s.legLength + .44 * s.bodyHeight + .34 * s.headSize,
      .48 * s.headWidth * s.headSize + .52 * s.bodyWidth);
  }

  show(tier: CrowdTier, contact = 1, submit = true) {
    const count = this.count;
    this.root.visible = count > 0;
    this.body.visible = tier === 'walker';
    this.shadow.visible = this.body.visible && this.shadowStrength * contact > 0;
    this.stamp.material.opacity = this.shadowStrength * contact;
    this.sprite.visible = tier === 'sprite';
    this.point.visible = tier === 'point';
    // Zero instances keep visible batches in Three's render list for normal buffer uploads.
    this.geometry.instanceCount = this.shadow.geometry.instanceCount = this.sprite.geometry.instanceCount =
      this.point.geometry.instanceCount = submit ? count : 0;
  }

  dispose() {
    this.geometry.dispose();
    this.surface.material.dispose();
    this.shadow.geometry.dispose();
    this.stamp.material.dispose();
    this.stamp.texture.dispose();
    this.sprite.geometry.dispose();
    this.sprite.material.dispose();
    this.point.geometry.dispose();
    this.point.material.dispose();
  }
}
