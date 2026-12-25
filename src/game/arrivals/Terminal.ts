import { Group, Mesh, MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { ENTRY_ANGLE } from '../gate/GateContact';
import type { ArrivalService } from '#rules/arrivals/ArrivalService';
import { approachTime, lastRoute, routes, unloadingTime, departureTime } from '#rules/arrivals/Routes';
import { vehicleShadow } from './VehicleShadow';
import { stopGeometry, transportGeometry } from './TransportModels';
import { dockDistance, dockLane, terminalScale } from './TerminalLayout';

const shadowLengths = [2.9, 3.25, 3.2, 5.1, 4];
const forwardX = Math.cos(ENTRY_ANGLE), forwardZ = Math.sin(ENTRY_ANGLE);
export class Terminal {
  readonly root = new Group();
  private readonly material = new MeshStandardNodeMaterial({ vertexColors: true, roughness: .88 });
  private readonly bays = new Map<number, { floor: Mesh; vehicle: Mesh }>();
  private shown = -1;
  private readonly shadow;
  constructor(output: Node) {
    this.shadow = vehicleShadow(output);
    this.root.add(this.shadow);
    this.root.visible = false;
    this.root.rotation.y = Math.atan2(forwardX, forwardZ);
    this.material.outputNode = output;
  }
  update(arrivals: ArrivalService, promo: number, radius: number, x: number, z: number) {
    if (lastRoute(promo) < 0) { this.root.visible = false; return; }
    this.root.visible = true;
    const index = arrivals.route >= 0 ? arrivals.route : this.shown >= 0 ? this.shown : arrivals.nextRoute;
    let bay = this.bays.get(index);
    if (!bay) {
      const id = routes[index].id;
      bay = { floor: new Mesh(stopGeometry(id), this.material), vehicle: new Mesh(transportGeometry(id), this.material) };
      this.bays.set(index, bay);
      this.root.add(bay.floor, bay.vehicle);
    }
    if (this.shown !== index) {
      const previous = this.bays.get(this.shown);
      if (previous) previous.floor.visible = previous.vehicle.visible = false;
      this.shown = index;
      bay.floor.visible = true;
    }
    const scale = terminalScale(radius), distance = dockDistance(radius), lane = dockLane(radius);
    this.root.scale.setScalar(scale);
    this.root.position.set(x + forwardX * distance + forwardZ * lane, 0, z + forwardZ * distance - forwardX * lane);
    this.shadow.visible = bay.vehicle.visible = arrivals.route >= 0;
    if (!bay.vehicle.visible) return;
    const arriving = Math.max(0, 1 - arrivals.elapsed / approachTime);
    const leaving = Math.max(0, (arrivals.elapsed - approachTime - unloadingTime) / departureTime);
    const travel = leaving * leaving + arriving * arriving;
    const turn = Math.min(1, leaving * 3);
    const air = routes[index].id === 'plane';
    const boat = routes[index].id === 'ferry';
    bay.vehicle.position.set(11 * travel, .065 + (air ? 2.7 * Math.abs(travel) : boat ? .019 * Math.sin(4 * arrivals.elapsed) : 0), 0);
    const rail = routes[index].id === 'metro' || routes[index].id === 'train';
    bay.vehicle.rotation.y = rail || boat ? Math.PI : Math.PI * (1 - turn * turn * (3 - 2 * turn));
    bay.vehicle.rotation.z = air ? .19 * (leaving - arriving) : 0;
    const shadowLength = shadowLengths[index];
    this.shadow.position.set(bay.vehicle.position.x + .12, .074, .08);
    this.shadow.scale.set(shadowLength, 1, air ? 2.35 : 1.55);
    this.shadow.material.opacity = air ? 1 - .7 * travel : .88;
    bay.vehicle.rotation.x = boat ? .023 * Math.sin(3 * arrivals.elapsed) : 0;
  }
  dispose() {
    for (const bay of this.bays.values()) { bay.floor.geometry.dispose(); bay.vehicle.geometry.dispose(); }
    this.shadow.geometry.dispose();
    this.shadow.material.map?.dispose();
    this.shadow.material.dispose();
    this.material.dispose();
    this.root.removeFromParent();
  }
}
