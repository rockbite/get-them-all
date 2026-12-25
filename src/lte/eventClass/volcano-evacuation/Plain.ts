import { Group, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, TSL, Vector3 } from 'three/webgpu';
import type { EventClassContext } from '../EventClass';
import { Shapes } from './Shapes';
import { contacts, foothills } from './Foothills';
import { bridges, riverbed, outsideRiver, steppingStones, channels } from './LavaRiver';

export class Plain {
  private readonly root = new Group();
  private readonly hub = new Vector3();
  private readonly shelves;
  private readonly lava;
  private readonly restore: () => void;
  private disposed = false;
  readonly ready: Promise<void>;

  constructor(private readonly ctx: EventClassContext) {
    const { scene, skin } = ctx;
    const channel = channels(skin.venues[0].presentation!.layout.slots);
    const floor = scene.root.parent!.getObjectByName('Plaza floor');
    if (!(floor instanceof Mesh && floor.material instanceof MeshBasicNodeMaterial)) throw Error('Missing plaza floor');
    const clay = scene.root.parent!.children.find(
      (node) => node instanceof Mesh && node.material instanceof MeshPhysicalNodeMaterial && node.geometry.hasAttribute('part')
    );
    if (!clay) throw Error('Missing plaza clay batch');
    const a = scene.approachAxis;
    scene.root.add(this.root);
    this.root.name = 'Caldera';
    this.root.rotation.y = Math.atan2(a.x, a.z);

    const landscape = new Shapes();
    const melt = new Shapes();
    const banks = riverbed(landscape, melt, channel);
    this.lava = melt.part(scene, false);
    this.root.add(this.lava);
    this.shelves = steppingStones(scene, this.root, channel);
    foothills(landscape);
    const terrain = landscape.part(scene, false);
    this.root.add(terrain);
    this.ready = bridges(scene, this.root, ctx.asset('bridge'), () => !this.disposed);

    const surface = floor.material,
      previous = surface.colorNode,
      mask = surface.maskNode;
    const hub = TSL.uniform(this.hub);
    const local = TSL.positionWorld.xz.sub(hub.xz);
    const across = local.dot(TSL.vec2(a.z, -a.x));
    const depth = local.dot(TSL.vec2(a.x, a.z)).sub(hub.y);
    const shade = contacts();
    const uv = TSL.vec2(across.add(12).div(24), depth.add(3).div(56));
    const shadow = TSL.texture(shade, uv).r;
    // Carry the skin's ash color through the wheel and beyond the walls.
    surface.colorNode = TSL.materialColor.rgb.mul(shadow);
    surface.maskNode = outsideRiver(banks, across, depth);
    surface.needsUpdate = true;
    // The river extends far beyond the camera. Its bounds pull the whole clay
    // batch ahead of the crowd in Three's depth sort. Let opaque walkers write
    // depth first, then shade the scenery, before manager outlines at order 1.
    const clayOrder = clay.renderOrder;
    const floorOrder = floor.renderOrder;
    clay.renderOrder = 0.5;
    floor.renderOrder = 0.75;
    this.restore = () => {
      clay.renderOrder = clayOrder;
      floor.renderOrder = floorOrder;
      surface.colorNode = previous;
      surface.maskNode = mask;
      surface.needsUpdate = true;
      banks.dispose();
      shade.dispose();
    };
    this.update(0);
  }

  update(time: number) {
    const { gate, approachAxis: a } = this.ctx.scene;
    const { offsetX, offsetZ, radius } = gate;
    this.hub.set(offsetX, radius, offsetZ);
    this.root.position.set(offsetX + radius * a.x, 0, offsetZ + radius * a.z);
    this.shelves(time, this.ctx.read.stations);
    this.lava.paint.color.setRGB(1, 0.96 + 0.05 * Math.sin(time * 1.51), 1);
    this.lava.position.y = 0.018 * Math.sin(time * 0.88);
  }
  dispose() {
    this.disposed = true;
    this.restore();
  }
}
