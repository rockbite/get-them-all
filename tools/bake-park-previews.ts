// Offline CPU thumbnails of the actual construction geometry. No runtime camera/pass or texture bake.
import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { Box3, Matrix3, Mesh, Vector3, TSL } from 'three/webgpu';
import { parkAttractions } from '../src/game/park/ParkCatalog';
import { ParkMaterials, disposeParkGeometry } from '../src/ui/home/park/ParkGeometry';
import { bumperModel, slideModel, stageModel, swingsModel, teacupModel, trampolineModel } from '../src/ui/home/park/ParkRideModels';
import { ferrisModel } from '../src/ui/home/park/ParkFerris';

const size = 192, materials = new ParkMaterials(TSL.output);
const builders = { trampoline: trampolineModel, slide: slideModel, teacups: teacupModel, bumper: bumperModel, swings: swingsModel, stage: stageModel };
const right = new Vector3(.8, 0, -.6), up = new Vector3(-.36, .8, -.48), depth = new Vector3(.48, .6, .64);
const light = new Vector3(-.4, .85, .6).normalize();
for (const ride of parkAttractions) {
  const model = ride.key === 'ferris' ? ferrisModel(materials, ride.capacity) : builders[ride.key](materials);
  model.root.updateMatrixWorld(true);
  for (const part of ride.parts) {
    for (const groups of Object.values(model.parts)) for (const group of groups) group.visible = false;
    for (const key of part.visuals) for (const group of model.parts[key]) group.visible = true;
    const triangles: { x: number; y: number; z: number; shade: number; color: number[] }[][] = [];
    const bounds = new Box3();
    model.root.traverseVisible(object => {
      if (!(object instanceof Mesh)) return;
      const positions = object.geometry.getAttribute('position'), normals = object.geometry.getAttribute('normal');
      const index = object.geometry.index, count = index ? index.count : positions.count;
      const normalMatrix = new Matrix3().getNormalMatrix(object.matrixWorld);
      const color = (Array.isArray(object.material) ? object.material[0] : object.material).color.clone().convertLinearToSRGB();
      const rgb = [color.r, color.g, color.b];
      for (let i = 0; i < count; i += 3) {
        const triangle = [];
        for (let k = 0; k < 3; k++) {
          const at = index ? index.getX(i + k) : i + k;
          const point = new Vector3().fromBufferAttribute(positions, at).applyMatrix4(object.matrixWorld);
          const normal = new Vector3().fromBufferAttribute(normals, at).applyMatrix3(normalMatrix).normalize();
          const projected = new Vector3(point.dot(right), point.dot(up), point.dot(depth));
          bounds.expandByPoint(projected);
          triangle.push({ x: projected.x, y: projected.y, z: projected.z,
            shade: .64 + .36 * Math.max(0, normal.dot(light)), color: rgb });
        }
        triangles.push(triangle);
      }
    });
    if (!triangles.length) throw Error('Empty construction preview: ' + part.preview);
    const scale = (size - 28) / Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y);
    const centerX = (bounds.min.x + bounds.max.x) / 2, centerY = (bounds.min.y + bounds.max.y) / 2;
    const image = new PNG({ width: size, height: size }), zbuffer = new Float64Array(size * size).fill(-Infinity);
    for (const triangle of triangles) {
      const [a, b, c] = triangle.map(p => ({ ...p, x: size / 2 + (p.x - centerX) * scale, y: size / 2 - (p.y - centerY) * scale }));
      const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
      if (Math.abs(area) < .0001) continue;
      for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y))); y <= Math.min(size - 1, Math.ceil(Math.max(a.y, b.y, c.y))); y++)
        for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x))); x <= Math.min(size - 1, Math.ceil(Math.max(a.x, b.x, c.x))); x++) {
          const u = ((b.y - c.y) * (x + .5 - c.x) + (c.x - b.x) * (y + .5 - c.y)) / area;
          const v = ((c.y - a.y) * (x + .5 - c.x) + (a.x - c.x) * (y + .5 - c.y)) / area, w = 1 - u - v;
          if (u < 0 || v < 0 || w < 0) continue;
          const z = a.z * u + b.z * v + c.z * w, at = y * size + x;
          if (z < zbuffer[at]) continue;
          zbuffer[at] = z;
          const shade = a.shade * u + b.shade * v + c.shade * w;
          for (let channel = 0; channel < 3; channel++) image.data[at * 4 + channel] = Math.round(a.color[channel] * shade * 255);
          image.data[at * 4 + 3] = 255;
        }
    }
    writeFileSync(new URL('../assets/raw/hud/' + part.preview + '.png', import.meta.url), PNG.sync.write(image));
  }
  disposeParkGeometry(model.root);
}
materials.dispose();
