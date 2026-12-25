import { TSL, type Node } from 'three/webgpu';
import { ClayBatch, type ClayPart } from './ClayBatch';

/** The gold rotor stays in the same retained geometry and draw as the plaza paint. */
export class SceneClayBatch extends ClayBatch {
  private readonly goldIndex = TSL.uniform(-1);
  private equipped?: ClayPart;

  constructor(output: Node) {
    super(output);
    const { material } = this.mesh;
    const owner = TSL.varying(this.index.toFloat());
    const gold = owner.equal(this.goldIndex);
    material.colorNode = TSL.select(gold, TSL.vec3(1, .604, .138), material.colorNode as Node<'vec3'>);
    material.roughnessNode = TSL.select(gold, .23, material.roughnessNode as Node<'float'>);
    material.metalnessNode = TSL.select(gold, .94, 0);
    material.emissiveNode = TSL.Fn(() => {
      const reflection = TSL.vec3(0).toVar();
      TSL.If(gold, () => {
        // Directional studio reflections turn across the bevels as the gate spins.
        // The gold's shallow rolled faces reflect the cream sky and warm plaza floor.
        const ray = TSL.reflectVector.add(TSL.positionWorld.mul(.085)).normalize();
        const floor = ray.y.smoothstep(-1, -.43);
        const horizon = ray.y.smoothstep(-.68, .05);
        const light = ray.dot(TSL.vec3(-.38, .80, -.46)).smoothstep(.38, .82);
        const strip = ray.dot(TSL.vec3(.74, .15, .65)).abs().smoothstep(.035, .19).oneMinus();
        const top = ray.y.smoothstep(.36, .94);
        const intensity = floor.mul(.36).add(horizon.mul(.21)).add(light.mul(.52)).add(top.mul(.26)).add(strip.mul(.75)).add(.16);
        const ivory = top.mul(.27).add(strip.mul(.40)).saturate();
        const tint = TSL.mix(TSL.vec3(.90, .48, .093), TSL.vec3(1, .88, .55), ivory);

        // Fine machining lines follow the length of each blade. Fade them once a
        // pixel covers a groove, so the metal stays stable at ordinary phone scale.
        const p = TSL.positionGeometry;
        const along = TSL.length(p.xz);
        const across = p.x.abs().min(p.z.abs());
        const cross = TSL.mix(p.y, across, TSL.normalGeometry.y.abs().smoothstep(.72, .94));
        const grain = cross.mul(139).add(along.mul(1.6).sin().mul(1.3));
        const resolved = TSL.fwidth(grain).smoothstep(.8, 3.0).oneMinus();
        const brush = grain.sin().mul(resolved).mul(.085).add(1);
        reflection.assign(tint.mul(intensity).mul(brush).mul(TSL.vertexColor().rgb));
      });
      return reflection;
    })();
  }

  setGoldenPart(part?: ClayPart) {
    if (part === this.equipped) return;
    this.equipped = part;
    this.goldIndex.value = part ? this.parts.indexOf(part) : -1;
  }
}
