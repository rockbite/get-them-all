import {
  BufferAttribute, BufferGeometry, Matrix4, Mesh,
  TSL, Vector3, type OrthographicCamera, type SkinnedMesh,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import atlas from '../../../assets/runtime/managers/field-cards.json';
import type { ManagerModels } from './ManagerModels';
import { FieldIdle, fieldIdleDuration } from './FieldIdle';
import { fieldEdges, FieldSilhouette } from './FieldSilhouette';

export const fieldScale = 1.3;
export const detailLimit = 4;
const joints = 6;
const modelScale = new Vector3(fieldScale, fieldScale, fieldScale);
const cacheLimit = 8;
const unit = fieldScale * atlas.span / atlas.cellSize;
export const detailNoise = TSL.interleavedGradientNoise(TSL.screenCoordinate.xy.floor());

export interface DetailPlacement {
  id: string;
  position: Vector3;
  phase: number;
  fade: number;
}

interface Outfit {
  mesh: SkinnedMesh;
  idle: FieldIdle;
  edges: ReturnType<typeof fieldEdges>;
  lastUse: number;
}

function section(mesh: SkinnedMesh, slot: number) {
  const source = mesh.geometry;
  const geometry = new BufferGeometry();
  for (const name of ['position', 'normal', 'color', '_finish', 'uv']) {
    geometry.setAttribute(name, source.getAttribute(name));
  }
  const bones = source.getAttribute('skinIndex');
  const indices = new Float32Array(bones.count);
  for (let i = 0; i < bones.count; i++) indices[i] = slot * joints + bones.getX(i);
  geometry.setAttribute('fieldBone', new BufferAttribute(indices, 1));
  geometry.setIndex(source.index);
  return geometry;
}

function release(outfit: Outfit) {
  outfit.idle.dispose();
  outfit.mesh.geometry.dispose();
  outfit.mesh.skeleton.dispose();
}

/** Two shared submissions for all close outfits. The solid needs the packed skin
 * finish, and the two ink silhouettes need ordered coverage without depth writes. */
export class FieldDetailBatch {
  readonly body;
  private readonly silhouette: FieldSilhouette;
  get ink() { return this.silhouette.mesh; }
  private readonly directions = Array.from({ length: detailLimit * joints }, () => new Vector3());
  private readonly palette = Array.from({ length: detailLimit * joints }, () => new Matrix4());
  private readonly fades = Array<number>(detailLimit).fill(0);
  private readonly anchor = new Matrix4();
  private readonly cache = new Map<string, Outfit>();
  private readonly loading = new Set<string>();
  private readonly retryAfter = new Map<string, number>();
  private readonly bound: string[] = [];
  private disposed = false;
  private warmed = false;

  constructor(private readonly models: ManagerModels) {
    const bone = TSL.attribute('fieldBone', 'float');
    const transform = TSL.uniformArray<'mat4'>(this.palette).element(bone.toInt());
    const fade = TSL.varying(TSL.uniformArray<'float'>(this.fades).element(bone.div(joints).floor().toInt()));
    const position = transform.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz;

    const material = models.fieldMaterial();
    material.positionNode = TSL.Fn(() => {
      TSL.normalLocal.assign(TSL.transformNormal(TSL.normalGeometry, transform));
      return position;
    })();
    const mask = detailNoise.lessThan(fade);
    material.maskNode = mask;
    const geometry = new BufferGeometry();
    this.body = new Mesh(geometry, material);
    this.silhouette = new FieldSilhouette(transform, mask, unit);
    this.body.renderOrder = 2;
    this.body.name = 'Close manager bodies';
    this.body.visible = this.ink.visible = false;
    this.body.frustumCulled = false;
  }

  async warmUp() {
    if (this.warmed) return;
    const sample = await this.models.warmupMesh();
    if (this.disposed || this.warmed) return;
    this.warmed = true;
    this.replaceGeometry(section(sample, 0).clone());
    this.silhouette.bind([fieldEdges(sample.geometry)], joints);
  }

  private replaceGeometry(next: BufferGeometry) {
    this.body.geometry.dispose();
    this.body.geometry = next;
  }

  request(id: string, now: number) {
    const cached = this.cache.get(id);
    if (cached) { cached.lastUse = now; return true; }
    if (this.loading.size >= 2 || this.loading.has(id) || (this.retryAfter.get(id) ?? 0) > now) return false;
    this.loading.add(id);
    const url = new URL(`../../../assets/runtime/managers/${id}-field.glb`, import.meta.url);
    void this.models.load(url.href).then(({ scene }) => {
      const mesh = scene.getObjectByProperty('isSkinnedMesh', true) as SkinnedMesh;
      const outfit = { mesh, idle: new FieldIdle(scene, id), edges: fieldEdges(mesh.geometry), lastUse: now };
      if (this.disposed) { release(outfit); return; }
      this.cache.set(id, outfit);
      this.retryAfter.delete(id);
      if (this.cache.size > cacheLimit) {
        let oldest: string | undefined;
        for (const [key, entry] of this.cache) {
          if (key !== id && !this.bound.includes(key) && (!oldest || entry.lastUse < this.cache.get(oldest)!.lastUse)) oldest = key;
        }
        if (oldest) { release(this.cache.get(oldest)!); this.cache.delete(oldest); }
      }
    }).catch(() => { this.retryAfter.set(id, performance.now() + 5000); }).finally(() => this.loading.delete(id));
    return false;
  }

  draw(cards: readonly DetailPlacement[], camera: OrthographicCamera, elapsed: number) {
    this.body.visible = this.ink.visible = cards.length > 0;
    if (!cards.length) return;
    if (this.bound.length !== cards.length || cards.some((card, i) => this.bound[i] !== card.id)) {
      const parts = cards.map((card, i) => section(this.cache.get(card.id)!.mesh, i));
      this.replaceGeometry(mergeGeometries(parts)!);
      this.silhouette.bind(cards.map(card => this.cache.get(card.id)!.edges), joints);
      this.bound.length = 0;
      for (const card of cards) this.bound.push(card.id);
    }
    const e = camera.matrixWorld.elements;
    const yaw = Math.atan2(e[8], e[10]);
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i], outfit = this.cache.get(card.id)!;
      const current = elapsed * atlas.fps;
      // At the handoff use the exact stepped card pose, then reveal subframe motion.
      const time = (Math.floor(current) + (current % 1) * card.fade + card.phase) / atlas.fps % fieldIdleDuration;
      outfit.idle.sample(time);
      outfit.mesh.parent!.updateWorldMatrix(true, true);
      this.anchor.makeRotationY(yaw).scale(modelScale);
      this.anchor.setPosition(card.position);
      const skeleton = outfit.mesh.skeleton;
      for (let b = 0; b < joints; b++) {
        this.palette[i * joints + b].multiplyMatrices(this.anchor, skeleton.bones[b].matrixWorld)
          .multiply(skeleton.boneInverses[b]).multiply(outfit.mesh.bindMatrix);
      }
      this.fades[i] = card.fade;
    }
    this.silhouette.update(camera.matrixWorld, this.palette, this.directions, joints);
  }

  dispose() {
    this.disposed = true;
    for (const outfit of this.cache.values()) release(outfit);
    this.cache.clear();
    this.body.geometry.dispose();
    this.silhouette.dispose();
    this.body.material.dispose();
  }
}
