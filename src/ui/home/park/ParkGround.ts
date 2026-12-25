import { BufferGeometry, Group } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createFloor } from '../../../game/Floor';
import { ClayPaint, ClayPart } from '../../../game/batch/ClayBatch';
import { DecalPart } from '../../../game/batch/DecalBatch';
import type { SceneArt } from '../../../game/batch/SceneArt';
import { BarrierGeometry, BarrierRun } from '../../../game/gate/BarrierGeometry';
import { ContactShadowGeometry } from '../../../game/gate/ContactShadow';
import { flowArrows } from '../../../game/minigame/RescueFlowArt';
import { parkFlowPaths } from '../../../game/park/ParkFlowPaths';
import type { ParkSimulation } from '../../../game/park/ParkSimulation';
import type { SceneSettings } from '../../../game/settings';

/** Source-game floor and wall surfaces, with the puzzle's flat arrows in the shared ground batch. */
export class ParkGround {
  readonly root = new Group();
  private readonly floor = createFloor();
  private readonly divider = new BarrierRun(8);
  private readonly wallGeometry = new BarrierGeometry([this.divider]);
  private readonly wall: ClayPart;
  private readonly shadowGeometry = new ContactShadowGeometry([this.divider]);
  private readonly shadow: DecalPart;
  private readonly arrows: DecalPart;
  private readonly ids: number[] = [];
  private initialized = false;

  constructor(private readonly art: SceneArt, settings: SceneSettings) {
    this.floor.scale.set(4, 1, 4);
    this.floor.position.z = -18;
    this.floor.material.color.set(settings.floorColor);
    this.floor.material.outputNode = art.output;
    const paint = new ClayPaint(settings.roughness, false);
    paint.color.set(settings.wallColor);
    this.wall = art.clay.add(new ClayPart(this.wallGeometry, paint));
    this.shadow = art.shadows.add(new DecalPart(this.shadowGeometry));
    this.shadow.opacity = .34 * settings.shadowStrength;
    this.shadow.position.y = .012;
    this.arrows = art.ground.part(new BufferGeometry(), 2);
    this.arrows.color.set(0x8d9693); this.arrows.opacity = .42; this.arrows.position.y = .028;
    this.wall.visible = this.shadow.visible = false;
    this.root.add(this.floor, this.wall, this.shadow, this.arrows);
  }

  update(sim: ParkSimulation) {
    let changed = !this.initialized || this.ids.length !== sim.operationalIds.length;
    for (let i = 0; i < sim.operationalIds.length; i++) if (this.ids[i] !== sim.operationalIds[i]) changed = true;
    if (!changed) return;
    this.initialized = true;
    this.ids.length = 0;
    for (const id of sim.operationalIds) this.ids.push(id);
    const shape = sim.gate.divider, run = this.divider;
    run.x = shape.x; run.z = sim.navigation.returnZ + .7;
    run.angle = Math.PI / 2; run.length = shape.endZ - run.z;
    run.height = shape.height; run.thickness = shape.thickness; run.bevel = shape.bevel;
    this.wallGeometry.reshape(run.length + 12);
    this.shadowGeometry.reshape(run.length + 12, run.height * .47);
    this.wall.needsUpdate = this.shadow.needsUpdate = true;
    this.wall.visible = this.shadow.visible = this.ids.length > 0;
    const parts = parkFlowPaths(this.ids, sim.navigation).map(points => flowArrows({ points }, 0));
    const geometry = parts.length ? mergeGeometries(parts, false)! : new BufferGeometry();
    for (const part of parts) part.dispose();
    this.arrows.geometry.dispose(); this.arrows.geometry = geometry;
    this.art.ground.build();
  }

  destroy() {
    this.floor.geometry.dispose(); this.floor.material.dispose();
    this.wallGeometry.dispose(); this.shadowGeometry.dispose(); this.arrows.dispose(); this.root.clear();
  }
}
