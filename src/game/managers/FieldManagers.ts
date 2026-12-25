import {
  ImageLoader, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshBasicNodeMaterial,
  PlaneGeometry, SRGBColorSpace, Texture, TSL, Vector3, type OrthographicCamera,
} from 'three/webgpu';
import atlas from '../../../assets/runtime/managers/field-cards.json';
import { FieldDetailBatch, detailLimit, detailNoise, fieldScale, type DetailPlacement } from './FieldDetailBatch';
import type { ManagerModels } from './ManagerModels';

const atlasUrl = new URL('../../../assets/runtime/managers/field-cards.webp', import.meta.url).href;
const cells = new Map(atlas.managers.map((id, i) => [id, i]));

export const fieldCenterY = atlas.centerY * fieldScale;

export interface FieldCard {
  readonly id: string;
  readonly position: Vector3;
}

/** Station figures share one depth-tested atlas draw. Camera movement only changes the billboard basis. */
export class FieldManagers {
  private readonly geometry = new InstancedBufferGeometry();
  private readonly material = new MeshBasicNodeMaterial({ alphaToCoverage: true });
  private readonly texture = new Texture();
  private readonly frame = TSL.uniform(0);
  private readonly reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  private elapsed = 0;
  private ready?: Promise<void>;
  private strips = new InstancedBufferAttribute(new Float32Array(atlas.managers.length * 3), 3);
  private placements = new InstancedBufferAttribute(new Float32Array(atlas.managers.length * 4), 4);
  readonly mesh = new Mesh(this.geometry, this.material);

  readonly detail: FieldDetailBatch;
  private cards: (DetailPlacement & { priority: number; onScreen: boolean })[] = [];
  private readonly candidates: typeof this.cards = [];
  private readonly selected: typeof this.cards = [];
  private readonly projected = new Vector3();
  private detailAmount = new InstancedBufferAttribute(new Float32Array(atlas.managers.length), 1);
  private step = 0;

  constructor(models: ManagerModels) {
    this.detail = new FieldDetailBatch(models);
    const { height, top, cellSize } = atlas;
    const unit = atlas.span * fieldScale / cellSize;
    const plane = new PlaneGeometry(1, height * unit);
    plane.translate(0, (cellSize / 2 - top - height / 2) * unit, 0);
    this.geometry.setIndex(plane.index);
    for (const name of ['position', 'uv']) this.geometry.setAttribute(name, plane.getAttribute(name));
    this.geometry.setAttribute('placement', this.placements);
    this.geometry.setAttribute('strip', this.strips);
    this.geometry.setAttribute('detailAmount', this.detailAmount);
    this.geometry.instanceCount = 0;
    this.mesh.name = 'Station manager cards';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.texture.colorSpace = SRGBColorSpace;
    const place = TSL.attribute('placement', 'vec4');
    const phase = place.w.mul(37).add(TSL.float(TSL.instanceIndex).mul(23));
    const frame = this.frame.add(phase).mod(atlas.frameCount);
    // Each outfit owns a vertical strip. Its original left margin keeps the
    // pivot aligned with the 3D model when the camera crosses the zoom threshold.
    const strip = TSL.attribute('strip', 'vec3');
    const x = TSL.uv().x.mul(strip.z);
    const position = TSL.vec2(x.add(strip.y).sub(cellSize / 2).mul(unit), TSL.positionGeometry.y);
    const uv = TSL.varying(TSL.vec2(
      x.add(strip.x).div(atlas.width),
      TSL.float(atlas.frameCount - 1).sub(frame).add(TSL.uv().y).div(atlas.frameCount),
    ));
    const pixel = TSL.texture(this.texture, uv);
    // Atlas alpha encodes distance from the character in bake texels. Feather each
    // rim over one screen pixel as the camera zooms, keeping the authored radii.
    const { distanceRange, whiteRadius, outerRadius } = atlas.outline;
    const distance = pixel.a.oneMinus().mul(distanceRange);
    const pixelWidth = TSL.fwidth(distance).max(.001);
    const coverage = (radius: number) => TSL.float(radius).sub(distance).div(pixelWidth).add(.5).saturate();
    this.material.colorNode = TSL.mix(TSL.color(0x101010), pixel.rgb, coverage(whiteRadius));
    const outerCoverage = coverage(outerRadius);
    this.material.opacityNode = outerCoverage;
    const detail = TSL.attribute('detailAmount', 'float');
    this.material.maskNode = outerCoverage.greaterThan(0).and(detailNoise.greaterThanEqual(TSL.varying(detail)));
    this.material.positionNode = place.xyz.add(TSL.vec3(0, fieldCenterY, 0))
      .add(TSL.cameraWorldMatrix.mul(TSL.vec4(position.mul(detail.lessThan(1).toFloat()), 0, 0)).xyz);
  }

  update(dt: number, displayDt = dt) {
    this.step = displayDt;
    if (!this.cards.length || this.reducedMotion?.matches) return;
    this.elapsed = (this.elapsed + dt) % (atlas.frameCount / atlas.fps);
    this.frame.value = Math.floor(this.elapsed * atlas.fps);
  }

  selectDetail(camera: OrthographicCamera, bufferHeight: number) {
    const pixels = atlas.span * fieldScale * bufferHeight * camera.zoom / (camera.top - camera.bottom);
    const candidates = this.candidates, selected = this.selected;
    candidates.length = selected.length = 0;
    if (!this.cards.length) return;
    // Hysteresis is measured in drawing-buffer pixels for the original square tile.
    // Even a fast zoom back can finish a visible fade before releasing the mesh.
    const checkVisibility = pixels >= 104 || this.detail.body.visible;
    if (checkVisibility) {
      camera.updateMatrixWorld();
      const marginY = atlas.span * fieldScale * camera.zoom / (camera.top - camera.bottom);
      const marginX = atlas.span * fieldScale * camera.zoom / (camera.right - camera.left);
      for (const card of this.cards) {
        const p = this.projected.copy(card.position);
        p.y += fieldCenterY;
        p.project(camera);
        card.onScreen = Math.abs(p.x) <= 1 + marginX && Math.abs(p.y) <= 1 + marginY && Math.abs(p.z) <= 1;
        if (!card.onScreen || (pixels < 104 && card.fade === 0)) continue;
        card.priority = p.x * p.x + p.y * p.y;
        candidates.push(card);
      }
      candidates.sort((a, b) => a.priority - b.priority);
      candidates.length = Math.min(candidates.length, detailLimit);
    }
    const now = performance.now();
    for (const card of candidates) {
      if (this.detail.request(card.id, now)) selected.push(card);
    }
    // Keep placement order stable for animation phase and for the merged bone table.
    candidates.length = 0;
    const delta = this.reducedMotion?.matches ? 1 : this.step / .16;
    let showCards = false;
    for (let i = 0; i < this.cards.length; i++) {
      const card = this.cards[i], ready = selected.includes(card);
      const promote = ready && pixels >= (card.fade > 0 ? 120 : 150);
      const fade = !ready ? 0 : Math.max(0, Math.min(1, card.fade + (promote ? delta : -delta)));
      if (fade !== card.fade) {
        card.fade = fade;
        this.detailAmount.setX(i, fade);
        this.detailAmount.addUpdateRange(i, 1);
        this.detailAmount.needsUpdate = true;
      }
      if (fade > 0) candidates.push(card);
      if (fade < 1 && (!checkVisibility || card.onScreen)) showCards = true;
    }
    this.mesh.visible = showCards;
    this.detail.draw(candidates, camera, this.elapsed);
  }

  prepare() {
    return this.ready ??= new ImageLoader().loadAsync(atlasUrl).then(image => {
      this.texture.image = image;
      this.texture.needsUpdate = true;
    }).catch(error => { this.ready = undefined; throw error; });
  }

  set(cards: readonly FieldCard[]) {
    this.detail.ink.visible = this.detail.body.visible = false;
    const previous = this.cards;
    this.cards = [];
    if (cards.length > this.placements.count) {
      this.geometry.dispose();
      this.strips = new InstancedBufferAttribute(new Float32Array(cards.length * 3), 3);
      this.geometry.setAttribute('strip', this.strips);
      this.placements = new InstancedBufferAttribute(new Float32Array(cards.length * 4), 4);
      this.geometry.setAttribute('placement', this.placements);
      this.detailAmount = new InstancedBufferAttribute(new Float32Array(cards.length), 1);
      this.geometry.setAttribute('detailAmount', this.detailAmount);
    }
    for (let i = 0; i < cards.length; i++) {
      const { id, position } = cards[i];
      const cell = cells.get(id);
      if (cell === undefined) throw Error('Missing field card for ' + id);
      const fade = previous[i]?.id === id ? previous[i].fade : 0;
      this.cards.push({ id, position: position.clone(), phase: (cell * 37 + i * 23) % atlas.frameCount, fade, priority: 0, onScreen: true });
      this.detailAmount.setX(i, fade);
      const strip = atlas.strips[cell];
      this.strips.setXYZ(i, strip.x, strip.left, strip.width);
      this.placements.setXYZW(i, position.x, position.y, position.z, cell);
    }
    this.detailAmount.clearUpdateRanges();
    this.placements.clearUpdateRanges();
    if (cards.length) {
      // Keep the whole roster pending even if a move or fade adds a smaller range before the draw.
      this.detailAmount.addUpdateRange(0, cards.length);
      this.placements.addUpdateRange(0, cards.length * this.placements.itemSize);
      this.detailAmount.needsUpdate = true;
      this.placements.needsUpdate = true;
      this.strips.needsUpdate = true;
    }
    this.geometry.instanceCount = cards.length;
    this.mesh.visible = cards.length > 0;
  }

  move(index: number, position: Vector3) {
    this.cards[index].position.copy(position);
    this.placements.setXYZ(index, position.x, position.y, position.z);
    this.placements.addUpdateRange(index * 4, 3);
    this.placements.needsUpdate = true;
  }

  dispose() {
    this.detail.dispose();
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
