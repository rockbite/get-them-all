import { Group, Matrix4, Mesh, type Object3D } from 'three/webgpu';
import type { EventClassScene } from '../EventClass';
// Rebake vertex occlusion after editing station geometry. From the repository root,
// run these two commands with Blender on PATH. The runtime uses only the baked strings.
// node --import tsx --input-type=module -e 'import {stationModels} from "./src/lte/eventClass/volcano-evacuation/StationModels.ts";
//   console.log(JSON.stringify(Object.fromEntries(Object.entries(stationModels).map(([k, make]) => [k, make().surfaceData()]))))' > /tmp/volcano-stations.json
// blender --background --factory-startup --python-exit-code 1 --python tools/lte/alien-pickup/occlusion.py -- /tmp/volcano-stations.json src/lte/eventClass/volcano-evacuation/StationAO.json
import ao from './StationAO.json';
import { climb } from './StationCrossings';
import { stationModels } from './StationModels';

type Part = ReturnType<EventClassScene['clay']>;
type Model = keyof typeof stationModels;

const fleet = [
  ['City bus', 'Bus stop sign and bench', 'busStop', 'evacuationBus', -0.72],
  ['Rescue ambulance', 'Ambulance landing', 'rescueBase', 'mountainTruck', 0],
  ['Local locomotive and coach', 'Local train platform', 'cableTerminal', 'gondolas', 0],
  ['Shinkansen', 'Commuter platform and tunnel', 'railPlatform', 'rescueTrain', 0],
] as const;

// Follow the invisible host services. They still own trip timing, footprints,
// contact shadows and boarding paths, even while a manual trip waits for a tap.
export class Stations {
  private readonly poses: ((time: number) => void)[] = [];
  private readonly restore: (() => void)[] = [];

  constructor(
    private readonly scene: EventClassScene,
    isLocked: (slot: number) => boolean
  ) {
    const root = scene.root.parent!;
    const stairs = root.getObjectByName('Subway masonry')!;
    scene.replaceSolids(stairs);
    this.follow(this.part('shelterExit'), stairs.parent!);
    for (const [i, [name, platform, base, model, parked]] of fleet.entries()) {
      const service = root.getObjectByName(name)!;
      const stop = service.parent!;
      const fixed = stop.getObjectByName(platform)!;
      if (model === 'rescueTrain') {
        // This service owns a separate tunnel shader and clipped car batch.
        // Keep the host trip and door transforms, hide its render meshes.
        stop.traverse((part) => {
          if (!(part instanceof Mesh)) return;
          const visible = part.visible;
          part.visible = false;
          this.restore.push(() => {
            part.visible = visible;
          });
        });
      } else {
        scene.replaceSolids(fixed);
        scene.replaceSolids(service);
      }
      this.follow(this.part(base), stop, model === 'rescueTrain');
      const body = this.part(model);
      body.matrixAutoUpdate = false;
      const dock = new Matrix4().makeTranslation(parked, 0, 0);
      const pose = this.animate(model, body, service);
      this.poses.push((time) => {
        const locked = isLocked(i + 1);
        body.visible = locked || service.visible;
        if (!body.visible) return;
        const parent = locked ? stop : service;
        parent.updateWorldMatrix(true, false);
        body.matrix.copy(parent.matrixWorld);
        if (locked) body.matrix.multiply(dock);
        body.paint.color.setHex(locked ? 0xefe6ea : 0xffffff);
        pose(locked, time);
        body.matrixWorldNeedsUpdate = true;
      });
    }
  }

  private part(model: Model, parent?: Part) {
    const part = stationModels[model]().part(this.scene, true, ao[model]);
    part.name = model;
    if (parent) parent.add(part);
    return part;
  }

  private follow(part: Part, parent: Object3D, reverse = false) {
    const turn = new Matrix4().makeRotationY(Math.PI);
    part.matrixAutoUpdate = false;
    this.poses.push(() => {
      parent.updateWorldMatrix(true, false);
      part.matrix.copy(parent.matrixWorld);
      if (reverse) part.matrix.multiply(turn);
      part.matrixWorldNeedsUpdate = true;
    });
  }

  private animate(model: (typeof fleet)[number][3], body: Part, service: Object3D) {
    switch (model) {
      case 'evacuationBus': {
        const hinge = service.children.find((child) => child instanceof Group)!;
        const left = this.part('left', body),
          right = this.part('right', body);
        return (locked: boolean) => {
          const travel = locked ? 0 : Math.abs(hinge.rotation.y) * 0.265;
          left.position.x = -travel;
          right.position.x = travel;
        };
      }
      case 'mountainTruck': {
        const rear = service.children.find((child) => child.userData.side === 1)!;
        const shutter = this.part('rearShutter', body);
        shutter.position.set(1.482, 1.663, 0);
        return (locked: boolean) => {
          shutter.scale.y = locked ? 1 : 1 - Math.abs(rear.rotation.y) * 0.54;
        };
      }
      case 'gondolas': {
        const door = service.children.find((child) => child.position.x < -2)!;
        const slider = this.part('gondolaDoors', body);
        const offset = new Matrix4(),
          swing = new Matrix4();
        const pivot = new Matrix4().makeTranslation(2.63, -2.76, 0);
        return (locked: boolean, time: number) => {
          slider.position.x = locked ? 0 : door.position.x + 4.34;
          const travel = locked ? 0 : -service.position.x;
          // Sample the cable under each grip. The train levels out at the platform.
          const a = Math.max(0, travel - 1.145) * climb;
          const b = Math.max(0, travel - 3.995) * climb;
          const tilt = Math.atan2(b - a, 2.85);
          offset.makeRotationZ(tilt).setPosition(-2.63, 2.76 + 0.5 * (a + b), 0);
          swing.makeRotationX(0.021 * Math.sin(2.84 * time) * Math.min(1, travel));
          body.matrix.multiply(offset).multiply(swing).multiply(pivot);
        };
      }
      case 'rescueTrain': {
        const turn = new Matrix4().makeRotationY(Math.PI);
        const travel = new Matrix4();
        const leaf = service.children[1];
        const doors = [0.7, -0.38].map((x) => ({ x, door: this.part('trainDoors', body) }));
        return (locked: boolean) => {
          // The stock train disappears into a short tunnel. Stretch that
          // trip over the full open track, keeping its original stopping time.
          const distance = locked ? 0 : service.position.x;
          body.matrix
            .copy(service.parent!.matrixWorld)
            .multiply(turn)
            .multiply(travel.makeTranslation(-distance * 3.33, 0, 0));
          if (!locked) body.matrix.scale(service.scale);
          const open = locked ? 0 : Math.min(1, Math.max(0, (-0.7 - 0.69 * 0.25 - leaf.position.x) / (0.69 * 0.53)));
          for (const { x, door } of doors) {
            const sign = Math.sign(x);
            door.position.set(x + sign * 0.719 * open, 0, -0.769 + 0.096 * open);
          }
        };
      }
    }
  }

  update(time: number) {
    for (let i = 0; i < this.poses.length; i++) this.poses[i](time);
  }

  dispose() {
    for (const reset of this.restore) reset();
  }
}
