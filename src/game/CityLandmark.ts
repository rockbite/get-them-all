import { Group, Mesh, type BufferGeometry } from 'three/webgpu';
import { ClayPart } from './batch/ClayBatch';
import type { SceneArt } from './batch/SceneArt';
import { gateAxis } from './gate/GateContact';
import { footprint } from './stations/stationFootprint';

/** The current city's painted miniature on the far side of the campaign gate. */
export class CityLandmark {
  readonly root = new Group();
  private readonly shadow;
  private city?: number;
  private part?: ClayPart;
  private revision = 0;

  constructor(private readonly art: SceneArt) {
    this.root.name = 'City landmark';
    this.root.visible = false;
    // Reserve the footprint before the station layout registers its own decals.
    this.shadow = footprint(art.shadows, 0, 0, 1, .8, .32);
    this.shadow.color.setHex(0x73624d);
    this.shadow.opacity = .13;
    this.shadow.position.set(.09, .014, .05);
    this.root.add(this.shadow);
  }

  place(radius: number) {
    const depth = radius - .4, side = radius + 1.1;
    this.root.position.set(-gateAxis.x * depth - gateAxis.z * side, 0, -gateAxis.z * depth + gateAxis.x * side);
  }

  setCity(city?: number) {
    if (city === this.city) return;
    this.city = city;
    const revision = ++this.revision;
    this.root.visible = false;
    if (this.part) {
      this.art.clay.replaceParts([this.part], []);
      this.part.removeFromParent();
      this.part.geometry.dispose();
      this.part = undefined;
    }
    if (city === undefined) return;
    void this.load(city, revision).catch(error => {
      if (revision !== this.revision) return;
      this.city = undefined;
      console.warn('City landmark unavailable', city, error);
    });
  }

  private async load(city: number, revision: number) {
    const id = String(city).padStart(2, '0');
    const url = new URL(`../../assets/runtime/city-landmarks/${id}.glb`, import.meta.url);
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    if (revision !== this.revision) return;
    const { scene } = await new GLTFLoader().loadAsync(url.href);
    const mesh = scene.getObjectByProperty('isMesh', true) as Mesh<BufferGeometry>;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) material.dispose();
    const geometry = mesh.geometry;
    if (revision !== this.revision) { geometry.dispose(); return; }
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    const width = max.x - min.x, depth = max.z - min.z, height = max.y - min.y;
    const scale = Math.min(2.8 / Math.max(width, depth), 3.75 / height);
    const part = new ClayPart(geometry, this.art.clay.paint(.96));
    part.scale.set(scale, scale * 1.12, scale);
    part.rotation.y = city === 2 ? 0 : .35;
    this.art.clay.replaceParts([], [part]);
    this.root.add(part);
    this.part = part;
    this.shadow.scale.set(Math.max(.35, width * scale * .75), 1, Math.max(.35, depth * scale * .75));
    this.root.visible = true;
  }

  dispose() {
    this.setCity(undefined);
    this.shadow.dispose();
    this.root.removeFromParent();
  }
}
