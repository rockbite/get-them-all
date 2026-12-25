// Authoring only. Run bakeSwimSprites() on the local Vite origin and save the returned PNG.
import {
  type Node,
  InstancedBufferAttribute,
  LinearSRGBColorSpace,
  Mesh,
  OrthographicCamera,
  Quaternion,
  Scene,
  TSL,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';
import preferred from '../src/game/preferred.json';
import { readSettings } from '../src/game/settings';
import { HumanGeometry } from '../src/game/crowd/HumanGeometry';
import { humanMaterial } from '../src/game/crowd/crowdMaterials';
import { ATLAS_ELEVATION_SIN, ATLAS_TILE, TILE_TEXELS } from '../src/game/crowd/WalkSpriteQuad';
import { swimTile, swimCenterY, swimFrames, swimHeadings } from '../src/game/crowd/swimSprite';

const settings = readSettings(preferred);
const down = new Vector3(0, -1, 0),
  across = new Vector3(1, 0, 0);

// Pose the actual game walker offline. Its shoulder pivots and head dimensions are the same on land.
function swimmer(phase: number, travelling: boolean) {
  const body = new HumanGeometry();
  body.reshape(settings);
  const { position, normal, limbJoint, headCorner } = body.attributes;
  const lean = new Quaternion().setFromAxisAngle(across, travelling ? -1.16 : -0.9);
  const head = new Vector3().fromBufferAttribute(position, 0);
  const origin = new Vector3(
    0,
    (travelling ? 0.21 : 0.25) + 0.015 * Math.cos(phase * 2),
    travelling ? -0.19 : -0.1,
  );
  const v = new Vector3(),
    n = new Vector3(),
    shoulder = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    n.fromBufferAttribute(normal, i);
    const arm = limbJoint.getZ(i) > 0 && limbJoint.getY(i) !== 0 && !headCorner.getZ(i);
    if (arm) {
      const side = Math.sign(limbJoint.getW(i));
      const stroke = phase + (travelling && side < 0 ? Math.PI : 0);
      const direction = new Vector3(
        side * (0.85 + 0.38 * Math.sin(stroke)),
        0.04 + 0.28 * Math.sin(stroke),
        -0.25 - (travelling ? 1.28 : 0.67) * Math.cos(stroke),
      ).normalize();
      const reach = new Quaternion().setFromUnitVectors(down, direction);
      shoulder.set(limbJoint.getW(i), limbJoint.getX(i), 0);
      v.sub(shoulder).applyQuaternion(reach).add(shoulder.sub(head).applyQuaternion(lean)).add(origin);
      n.applyQuaternion(reach);
    } else {
      v.sub(head).applyQuaternion(lean).add(origin);
      n.applyQuaternion(lean);
    }
    position.setXYZ(i, v.x, v.y, v.z);
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return body;
}

export async function bakeSwimSprites() {
  const renderer = new WebGPURenderer({ alpha: true, antialias: true, forceWebGL: true });
  renderer.outputColorSpace = LinearSRGBColorSpace;
  // Keep the walker's texels per world unit, including when the camera zooms in.
  const tilePixels = 4 * Math.ceil(((swimTile / ATLAS_TILE) * TILE_TEXELS) / 4);
  const rows = swimHeadings * 2,
    width = swimFrames * tilePixels,
    height = rows * tilePixels;
  renderer.setSize(width * 2, height * 2, false);
  await renderer.init();
  const clay = humanMaterial(true, undefined, TSL.vec3(0));
  // Red carries diffuse + sheen, green carries sheen alone. Recolor the same lighting for every fare.
  clay.material.color.setRGB(1, 0, 0);
  clay.material.maskNode = (clay.material.maskNode as Node<'bool'>).and(TSL.positionWorld.y.greaterThan(0));
  clay.headSize.value.set(0.225 * settings.headSize, settings.headWidth);
  const key = (settings.lightAngle * Math.PI) / 180;
  clay.keyDirection.value.set(-0.66 * Math.cos(key), 0.72, 0.54 - 0.46 * Math.sin(key)).normalize();
  clay.contrast.value = settings.contrast;
  const scene = new Scene();
  const camera = new OrthographicCamera(
    (-swimFrames * swimTile) / 2,
    (swimFrames * swimTile) / 2,
    (rows * swimTile) / 2,
    (-rows * swimTile) / 2,
    0.1,
    120,
  );
  camera.position.set(
    0,
    swimCenterY + 40 * ATLAS_ELEVATION_SIN,
    40 * Math.sqrt(1 - ATLAS_ELEVATION_SIN ** 2),
  );
  camera.lookAt(0, swimCenterY, 0);
  const figures: HumanGeometry[] = [];
  try {
    for (let mode = 0; mode < 2; mode++)
      for (let frame = 0; frame < swimFrames; frame++) {
        const geometry = swimmer((2 * Math.PI * frame) / swimFrames, mode === 1);
        figures.push(geometry);
        const places = new InstancedBufferAttribute(new Float32Array(swimHeadings * 4), 4);
        for (let row = 0; row < swimHeadings; row++) {
          const yaw = (2 * Math.PI * row) / swimHeadings;
          places.setXYZW(
            row,
            (frame - (swimFrames - 1) / 2) * swimTile,
            (-(row + mode * swimHeadings - (rows - 1) / 2) * swimTile) / ATLAS_ELEVATION_SIN,
            Math.sin(yaw),
            Math.cos(yaw),
          );
        }
        geometry.setAttribute('personPlacement', places);
        geometry.instanceCount = swimHeadings;
        const mesh = new Mesh(geometry, clay.material);
        mesh.frustumCulled = false;
        scene.add(mesh);
      }
    renderer.setClearColor(0, 0);
    renderer.render(scene, camera);
    const sheet = document.createElement('canvas');
    sheet.width = width;
    sheet.height = height;
    sheet.getContext('2d')!.drawImage(renderer.domElement, 0, 0, width, height);
    return sheet.toDataURL('image/png');
  } finally {
    for (const shape of figures) shape.dispose();
    clay.material.dispose();
    renderer.dispose();
  }
}
