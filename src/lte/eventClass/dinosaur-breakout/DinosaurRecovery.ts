import { BoxGeometry, BufferGeometry, Color, Float32BufferAttribute, Vector3 } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';

const station = new Vector3();

export function holdingBay(scene: EventClassScene, out = { x: 0, z: 0, yaw: 0 }) {
  const { gate, approachAxis: axis } = scene;
  // Measure parked stops, including locked ones, so departures and unlocks never move the bay.
  let lastStopDepth = gate.radius, lastStopSide = 0;
  for (let slot = 0; scene.stationCenter(slot, station); slot++) {
    const x = station.x - gate.offsetX, z = station.z - gate.offsetZ;
    const depth = x * axis.x + z * axis.z;
    if (depth > lastStopDepth) {
      lastStopDepth = depth;
      lastStopSide = x * axis.z - z * axis.x;
    }
  }
  // Set the crosswise cage beyond the rear doors, toward the opposite side of the plaza.
  const depth = lastStopDepth + 7;
  const side = -2 * Math.sign(lastStopSide);
  out.x = gate.offsetX + axis.x * depth + axis.z * side;
  out.z = gate.offsetZ + axis.z * depth - axis.x * side;
  out.yaw = Math.atan2(-axis.z, axis.x);
  return out;
}

function ease(start: number, end: number, age: number) {
  const t = Math.max(0, Math.min(1, (age-start)/(end-start)));
  return t*t*(3-2*t);
}

export const recovery = {
  crateDrop: 3.18,
  travel: (age: number) => ease(.94, 2.12, age),
  lift: (age: number) => 3.2 * (ease(.32, .94, age) - ease(2.12, 2.80, age)),
  reel: (age: number) => 1 - ease(0, .32, age) + ease(2.80, 3.18, age),
};

// Each prop is one retained, vertex-painted clay part. Assemble its rigid bars once on load.
type Point = [number, number, number];
function frameGeometry(build: (bar: (a: Point, b: Point, width: number, depth: number, tint: number) => void) => void) {
  const box = new BoxGeometry(1, 1, 1);
  const unit = box.toNonIndexed();
  box.dispose();
  const vertices: number[] = [], normals: number[] = [], colors: number[] = [];
  const up = new Vector3(0,1,0), axis = new Vector3(), side = new Vector3(), face = new Vector3();
  const color = new Color();
  build((a,b,width,depth,tint) => {
    axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const length = axis.length();
    axis.divideScalar(length);
    // Keep sling straps flat across the chest, including on the diagonal reaches.
    if (Math.abs(axis.z) < .95) side.set(0,0,1).cross(axis).normalize();
    else side.copy(up).cross(axis).normalize();
    face.crossVectors(side,axis);
    color.setHex(tint);
    const pos = unit.attributes.position, n = unit.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)*width, y = (pos.getY(i)+.5)*length, z = pos.getZ(i)*depth;
      vertices.push(a[0]+side.x*x+axis.x*y+face.x*z, a[1]+side.y*x+axis.y*y+face.y*z, a[2]+side.z*x+axis.z*y+face.z*z);
      const nx = n.getX(i), ny = n.getY(i), nz = n.getZ(i);
      normals.push(side.x*nx+axis.x*ny+face.x*nz, side.y*nx+axis.y*ny+face.y*nz, side.z*nx+axis.z*ny+face.z*nz);
      colors.push(color.r,color.g,color.b);
    }
  });
  unit.dispose();
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(vertices,3));
  geo.setAttribute('normal', new Float32BufferAttribute(normals,3));
  geo.setAttribute('color', new Float32BufferAttribute(colors,3));
  return geo;
}

export function createRecoveryRig(scene: EventClassScene) {
  const paint = scene.paint(.78);
  return scene.buildParts(() => {
    const pad = scene.clay(frameGeometry(bar => {
      for (const x of [-1,1]) for (const z of [-1,1]) {
        const end: Point = [1.23*x,.026,2.65*z];
        bar([end[0],.026,1.99*z],end,.13,.025,0xc99750);
        bar([.70*x,.026,end[2]],end,.025,.13,0xc99750);
      }
    }),paint);
    pad.name = 'Holding bay corners';
    const bay = holdingBay(scene);
    pad.position.set(bay.x,0,bay.z);
    pad.rotation.y = bay.yaw;
    const sling = scene.clay(frameGeometry(bar => {
      for (const z of [-.49,.50]) {
        bar([-.57,.98,z],[.57,.98,z],.07,.15,0xe7a13c);
        for (const x of [-1,1]) {
          bar([x*.55,.98,z],[x*.71,1.60,z],.075,.16,0xe7a13c);
          bar([x*.71,1.60,z],[x*.71,2.43,z],.075,.16,0xf6bf53);
          bar([x*.71,2.43,z],[x*.18,2.99,0],.048,.054,0x51574c);
        }
      }
      bar([-.25,2.98,0],[.25,2.98,0],.25,.27,0xbf853a);
    }),paint);
    sling.name = 'Ranger recovery sling';
    sling.visible = false;
    const cable = scene.clay(frameGeometry(bar => bar([0,0,0], [0,1,0], .045, .048, 0x575c50)), paint);
    cable.name = 'Ranger winch cable';
    cable.position.y = 3.05;
    sling.add(cable);
    const cameraUp = new Vector3(), top = new Vector3();
    function placeSling(x: number, lift: number, z: number, yaw: number, age: number) {
      const camera = scene.camera;
      // The orthographic shot can pan or zoom mid-lift. Keep the line vertical in the shot and
      // at the hook's camera depth so the near plane cannot reveal a cut end on a wide view.
      cameraUp.setFromMatrixColumn(camera.matrixWorld, 1);
      const ceiling = top.set(0, 1.08, .5).unproject(camera).dot(cameraUp);
      sling.position.set(x, lift, z);
      const toEdge = Math.max(0, ceiling - sling.position.dot(cameraUp));
      sling.position.addScaledVector(cameraUp, toEdge * recovery.reel(age));
      sling.rotation.y = yaw;
      cable.quaternion.copy(sling.quaternion).invert().multiply(camera.quaternion);
      const hookHeight = sling.position.dot(cameraUp) + cable.position.y * cameraUp.y;
      cable.scale.y = Math.max(.01, ceiling - hookHeight);
    }
    function placePad() {
      holdingBay(scene,bay);
      pad.position.set(bay.x,0,bay.z);
    }
    return {pad,sling,placePad,placeSling};
  });
}
