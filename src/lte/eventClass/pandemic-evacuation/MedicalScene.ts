import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Group, Mesh, Vector3 } from 'three/webgpu';
import type { EventClassContext, EventClassScene } from '../EventClass';
import { Medicine, sprayStart, impact, sprayEnd, positionAt } from './Medicine';

export { sprayStart, impact };
export const takeoff = 5.8;

function model(scene: EventClassScene, source: Group) {
  // The three moving parts are baked from Volcano's AirliftModel. Use only
  // vertex colors and geometry so all five solids share the host's clay draw.
  function part(name: string) {
    const mesh = source.getObjectByName(name);
    if (!(mesh instanceof Mesh) || !mesh.geometry.getAttribute('color')) throw Error('Missing medical model ' + name);
    const result = scene.clay(mesh.geometry, scene.paint(.51));
    result.name = name;
    return result;
  }
  const clinic = part('Clinic'), ambulance = part('Ambulance');
  const cabin = part('Cabin'), rotor = part('Rotor'), tail = part('Tail');
  const flight = new Group();
  flight.visible = false;
  scene.root.add(flight);
  flight.add(cabin);
  cabin.add(rotor, tail);
  rotor.position.y = 1.185;
  tail.position.set(2.844, .641, .164);
  tail.scale.set(.179, .426, .224);
  return { clinic, ambulance, flight, cabin, rotor, tail, medicine: new Medicine(scene, flight) };
}

export class MedicalScene {
  readonly ready: Promise<void>;
  private parts?: ReturnType<typeof model>;
  private disposed = false;
  private readonly sample = new Vector3();

  constructor(private readonly ctx: EventClassContext) {
    const bytes = new Uint8Array(ctx.asset('medical'));
    this.ready = new GLTFLoader().parseAsync(bytes.buffer, '').then(({ scene }) => {
      scene.traverse(node => {
        if (!(node instanceof Mesh)) return;
        if (this.disposed) node.geometry.dispose();
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) material.dispose();
      });
      if (this.disposed) return;
      this.parts = ctx.scene.buildParts(() => model(ctx.scene, scene));
      this.draw();
    });
  }

  // Plan the pass in the player's current view. Only the aircraft moves.
  aim() {
    const { gameplay, scene: { camera } } = this.ctx;
    const { state, passengers } = gameplay;
    const axes = camera.matrixWorld.elements;
    const pixels = 195 * camera.projectionMatrix.elements[0];
    const height = 2 * pixels / camera.projectionMatrix.elements[5];
    const scale = Math.min(1.4, 28 / pixels, (height - 238) / (8.2 * pixels));
    const size = pixels * Math.max(.05, scale);
    // Keep the rotor below quests and the treatment area above the dock.
    const low = height - 103, high = Math.min(low, 146 + 7.15 * size);
    const p = this.sample.set(0, 0, 0).unproject(camera);
    const cx = p.x - p.y * axes[8] / axes[9], cz = p.z - p.y * axes[10] / axes[9];
    let best = Infinity, right = 0, down = Math.max(high, height * .62);
    p.set(cx, 0, cz);
    for (let i = 0; i < 8 && gameplay.targetWalker(p, i === 0); i++) {
      p.y = .55;
      p.project(camera);
      const x = p.x * 195, y = (1 - p.y) * height / 2;
      const distance = x * x + (y - height * .62) ** 2;
      if (distance < best && Math.abs(x) < 195 && y > 132 && y < height - 75 &&
          passengers.hits(p.x / 2, -p.y / 2, height)) {
        best = distance;
        right = x;
        down = y + .55 * axes[5] * pixels;
      }
    }
    const dx = Math.max(-46, Math.min(46, right)) / pixels;
    const dz = (Math.max(high, Math.min(low, down)) - height / 2) / (pixels * axes[9]);
    state.x = cx + axes[0] * dx - axes[2] * dz;
    state.z = cz + axes[2] * dx + axes[0] * dz;
    state.heading = Math.atan2(axes[8], axes[10]);
    state.aircraftScale = size / pixels;
    state.travel = 5 + 255 / size;
  }

  draw() {
    if (!this.parts || this.disposed) return;
    const { scene, gameplay } = this.ctx;
    const { gate } = scene;
    const { clinic, ambulance, flight, cabin, rotor, tail, medicine } = this.parts;
    // Both medical posts stay on the far side of the walls as the wheel grows.
    const yaw = -gate.wallAngle;
    clinic.rotation.y = ambulance.rotation.y = yaw;
    clinic.position.set(-gate.radius - 2.17, 0, -1.78).applyQuaternion(clinic.quaternion);
    ambulance.position.set(gate.radius + 2.14, 0, -1.49).applyQuaternion(ambulance.quaternion);
    clinic.position.x += gate.offsetX;
    clinic.position.z += gate.offsetZ;
    ambulance.position.x += gate.offsetX;
    ambulance.position.z += gate.offsetZ;

    const { flight: t, x, z } = gameplay.state;
    flight.visible = t >= 0;
    if (!flight.visible) return;
    flight.position.set(x, 0, z);
    flight.rotation.y = gameplay.state.heading ?? 0;
    flight.scale.setScalar(gameplay.state.aircraftScale ?? 1);
    const inbound = Math.max(0, 1 - t / sprayStart);
    const outbound = Math.max(0, (t - sprayEnd) / (takeoff - sprayEnd));
    positionAt(t, cabin.position);
    cabin.position.x += (inbound ** 2 - outbound ** 2) * (gameplay.state.travel ?? 14);
    cabin.position.y += 2.9 * outbound ** 2;
    cabin.position.z += -3 * inbound ** 2 + 2.1 * outbound ** 2;
    cabin.rotation.set(-.04 + .42 * outbound, .98 - .53 * (inbound + outbound),
      .21 * inbound + .04 * Math.cos(4 * t) + .24 * outbound, 'YXZ');
    rotor.rotation.y = 22.8 * t;
    tail.rotation.set(Math.PI / 2, -52 * t, 0);
    cabin.updateMatrix();
    medicine.draw(t, cabin);
  }

  dispose() {
    this.disposed = true;
    if (this.parts) this.parts.flight.visible = false;
  }
}
