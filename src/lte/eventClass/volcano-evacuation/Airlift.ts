import { Group, Vector3 } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { AirliftMist } from './AirliftMist';
import { rotor, tanker } from './AirliftModel';
import { AirliftWater } from './AirliftWater';

export class Airlift {
  private readonly root = new Group();
  private readonly hull;
  private readonly rotor;
  private readonly tail;
  private readonly water;
  private readonly mist;
  private readonly outlet = new Vector3();
  private readonly impact = new Vector3();

  constructor(
    private readonly scene: EventClassScene,
    x: number,
    z: number
  ) {
    this.root.name = 'Airlift';
    this.root.visible = false;
    this.root.rotation.y = Math.atan2(scene.approachAxis.x, scene.approachAxis.z);
    this.setOrigin(x, z);
    scene.root.add(this.root);
    this.hull = tanker().part(scene);
    this.hull.name = 'Rescue helicopter';
    this.rotor = rotor(false).part(scene);
    this.rotor.position.y = 1.185;
    this.tail = rotor(true).part(scene);
    this.tail.position.set(2.844, 0.641, 0.164);
    this.tail.scale.set(0.179, 0.426, 0.224);
    this.hull.add(this.rotor, this.tail);
    this.root.add(this.hull);
    this.water = new AirliftWater(scene, this.root);
    this.mist = new AirliftMist(scene, this.root);
  }

  setOrigin(x: number, z: number) {
    this.root.position.set(x, 0, z);
  }

  update(elapsed: number, crater: Vector3) {
    this.root.visible = elapsed >= 0 && elapsed < 6;
    if (!this.root.visible) return;
    const t = elapsed;
    const inbound = Math.max(0, 1 - t / 1.52);
    const outbound = Math.max(0, (t - 3.58) / 2.42);
    const distance = inbound ** 2 - outbound ** 2;
    const offscreen = 13 + 1 / this.scene.camera.projectionMatrix.elements[0];
    const brake = Math.exp(-(((t - 1.19) / 0.315) ** 2));
    const climb = Math.exp(-(((t - 3.79) / 0.303) ** 2));
    const bob = Math.sin(3.52 * t);
    const { hull } = this;
    hull.position.set(
      0.138 + distance * offscreen + 0.114 * Math.sin(2.48 * t) - 0.15 * brake,
      7.27 + inbound * 1.86 + outbound * 3.25 + 0.086 * bob - 0.22 * brake + 0.096 * climb,
      -0.21 - 3.81 * inbound ** 2 + 2.94 * outbound ** 2 + 0.083 * Math.cos(2.67 * t)
    );
    // Nose down in forward flight, flare to brake above the crater, then bank
    // out once the last arc of water has cleared the tank.
    hull.rotation.set(
      -0.092 - 0.21 * inbound + 0.46 * outbound + 0.044 * bob,
      0.418 - 0.244 * inbound + 0.17 * outbound + 0.085 * Math.sin(1.87 * t),
      0.248 * inbound - 0.198 * brake - 0.107 * climb + 0.211 * outbound + 0.036 * Math.cos(3.39 * t),
      'YXZ'
    );
    this.rotor.rotation.y = 22.8 * t;
    this.tail.rotation.set(Math.PI / 2, -52 * t, 0);
    hull.updateMatrix();
    this.rotor.updateMatrix();
    // The monster recoils and slumps during the pour. Keep both ends of
    // the water column attached while the two models move independently.
    this.root.worldToLocal(this.impact.copy(crater));
    this.outlet.set(0, -0.841, 0).applyMatrix4(hull.matrix).sub(this.impact);
    this.water.update(t, this.outlet, this.impact);
    this.mist.update(t, hull, this.rotor);
  }

  dispose() {
    // The event scene releases registered clay parts, geometry and materials together.
    this.root.visible = false;
  }
}
