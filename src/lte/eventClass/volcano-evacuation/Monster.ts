import { coneShift, volcanoDepth, volcanoSide } from './Location';
import { Group, Vector3, type Raycaster } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
import { Heat } from './Heat';
import { loadModel } from './Model';
import { Shapes } from './Shapes';
import { ease, reform, sealed, sealing, spill, windowed } from './Timing';

export function volcanoOrigin(scene: EventClassScene, out: Vector3) {
  const { gate, approachAxis: a } = scene;
  const depth = gate.radius + volcanoDepth,
    side = volcanoSide;
  return out.set(gate.offsetX + a.x * depth + a.z * side, 0, gate.offsetZ + a.z * depth - a.x * side);
}

// Lava and eyes glow above the clay's usual range, like the river.
const pieces: [name: string, light: number][] = [
  ['Cone', 1],
  ['Lava', 1.3],
  ['Eyes', 1.35],
];

const tau = Math.PI * 2;
// Three wedges of cooled rock fill the crater mouth. Together they read as
// one plug; they fly apart when it cracks.
function wedge(i: number) {
  const a = (i * tau) / 3 + 0.5;
  return new Shapes()
    .oval(0x6c5650, 0, 0, 0, 0.74, 0.27, 0.64, 12)
    .oval(0x8a7268, 0.08 * Math.cos(a), 0.15, -0.08 * Math.sin(a), 0.44, 0.15, 0.38, 10);
}

// The crater winds up and launches a boulder. The helicopter seals it
// with a stone plug that cracks off when protection ends.
export class Monster {
  readonly root = new Group();
  private readonly body = new Group();
  private loaded = false;
  private disposed = false;
  private readonly glow;
  private readonly plug;
  private lava?: ReturnType<Shapes['part']>;

  readonly crater = new Vector3();
  private readonly craterRest = new Vector3();
  private readonly center = new Vector3();

  constructor(private readonly scene: EventClassScene) {
    const { root, body } = this;
    root.name = 'Volcano';
    root.rotation.y = Math.atan2(scene.approachAxis.x, scene.approachAxis.z);
    volcanoOrigin(scene, root.position);
    scene.root.add(root);
    root.add(body);
    body.position.x = coneShift;
    this.glow = new Heat(scene);
    this.plug = Array.from({ length: 3 }, (_, i) => {
      const a = (i * tau) / 3 + 0.5;
      const part = wedge(i).part(scene);
      part.name = 'Crater plug';
      part.visible = false;
      body.add(part);
      return { part, x: 0.42 * Math.cos(a), z: -0.42 * Math.sin(a), spin: i - 1 };
    });
  }

  hit(ray: Raycaster) {
    this.root.updateMatrixWorld();
    this.body.getWorldPosition(this.center);
    this.center.y = 2.9;
    return ray.ray.distanceSqToPoint(this.center) < 3.3 ** 2;
  }

  async attach(bytes: Uint8Array) {
    const model = await loadModel(bytes);
    try {
      if (this.disposed) return;
      for (const [name, light] of pieces) {
        const part = model.shapes(name, light).part(this.scene, false);
        if (name === 'Lava') this.lava = part;
        this.body.add(part);
      }
      this.craterRest.copy(model.node('Crater').position);
      this.loaded = true;
    } finally {
      model.dispose();
    }
  }

  dispose() {
    this.disposed = true;
  }

  pose(s: Record<string, number>) {
    const { time, rescue, spill: t } = s;
    const { root, body } = this;
    if (!this.loaded) return;
    volcanoOrigin(this.scene, root.position);
    const plugged = rescue >= 0;
    const reopening = plugged && rescue >= s.wake;
    const age = rescue - s.wake;
    // The water sets the crater lava into a plug. At the end of protection
    // it shakes loose and the three wedges fly off down the slopes.
    const set = !plugged ? 0 : reopening ? 1 : ease((rescue - sealing) / (sealed - sealing));
    const pop = reopening ? ease((age - 0.75) / 0.95) : 0;
    const quake = reopening ? windowed(age, 0, 0.45, 0.6, 0.9) : 0;
    // A short rumble before each spill.
    const rumble = t >= 0 ? windowed(t, 0, 0.12, 0.45, 0.8) : 0;
    const heat = !plugged ? 1 : reopening ? ease((age - 0.9) / (reform - 0.9)) : 1 - ease((rescue - 2) / 1.57);
    const jolt = 0.045 * (quake + 0.7 * rumble) * Math.sin(time * 41);
    const windup = windowed(t, 0, 0.32, 0.32, spill.launch);
    const thrust = windowed(t, 0.34, spill.launch, spill.launch + 0.035, 0.89);
    const stretch = 0.093 * thrust - 0.062 * windup;
    body.scale.set(1 - stretch * 0.48, 1 + stretch, 1 - stretch * 0.48);
    body.position.set(coneShift + jolt, 0, 0.6 * jolt);

    for (const { part, x, z, spin } of this.plug) {
      part.visible = set > 0 && pop < 1;
      if (!part.visible) continue;
      const shrink = 1 - ease((pop - 0.6) / 0.4);
      const size = (0.45 + 0.55 * set) * shrink;
      part.position.set(
        x * (1 + 3.4 * pop) + 0.03 * quake * Math.sin(time * 37 + spin),
        this.craterRest.y + 0.16 - 0.55 * (1 - set) + 1.6 * Math.sin(Math.PI * pop) - 1.9 * pop * pop,
        z * (1 + 3.4 * pop)
      );
      part.rotation.set(1.3 * spin * pop, 0, -1.8 * pop * Math.sign(x || 1));
      part.scale.set(size, size, size);
    }

    // With the crater sealed, its pool and flow cool to dark rock.
    const chill = !plugged ? 0 : reopening ? 1 - ease((age - 0.9) / (reform - 0.9)) : set;
    this.lava?.paint.color.setRGB(1 - 0.7 * chill, 1 - 0.77 * chill, 1 - 0.79 * chill);

    root.updateMatrixWorld();
    body.localToWorld(this.crater.copy(this.craterRest));
    // The crater flares for a moment when a spill starts.
    this.glow.update(root.position, this.crater, time, heat * (1 + 0.35 * rumble));
  }
}
