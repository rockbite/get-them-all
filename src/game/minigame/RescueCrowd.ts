import { Color, InstancedBufferAttribute, Mesh, NodeMaterial, Points, TSL, type Node } from 'three/webgpu';
import { CrowdBatch } from '../crowd/CrowdBatch';
import { WalkAtlas } from '../crowd/WalkAtlas';
import { sampleWalk } from '../crowd/bakedWalk';
import type { SceneSettings } from '../settings';
import type { RescueActor } from './RescuePuzzle';
import { rescueBiteAt, rescueFallAt } from './RescueEncounters';

const ease = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
export type RescueCrowdActor = Pick<RescueActor, 'x' | 'z' | 'yaw' | 'zombie' | 'phase' | 'gaitSpeed'
  | 'state' | 'motion' | 'encounterAge' | 'celebration' | 'fade'>;

/** The campaign's 78-triangle walker, shared by survivors and green zombies in one instance batch. */
export class RescueCrowd {
  readonly batch: CrowdBatch;
  private readonly atlas = new WalkAtlas();
  private readonly placements: InstancedBufferAttribute;
  private readonly gaits: InstancedBufferAttribute;
  private readonly poses: InstancedBufferAttribute;

  constructor(settings: SceneSettings, output: Node, actors: readonly RescueCrowdActor[]) {
    const count = actors.length;
    this.placements = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.gaits = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    this.poses = new InstancedBufferAttribute(new Float32Array(count * 4), 4);
    // Five geometry streams plus three instance streams stay within WebGPU's eight-buffer limit.
    // Placement packs x/z/yaw/lift; pose packs body pitch, arm reach, fade and bite flash.
    const place = TSL.attribute('personPlacement', 'vec4'), motion = TSL.attribute('personGait', 'vec4');
    const pose = TSL.attribute('rescuePose', 'vec4');
    const infected = motion.w.div(2).floor();
    const scale = motion.w.sub(infected.mul(2));
    const green = new Color(0x70cc3d);
    const tint = infected.greaterThan(0).select(TSL.vec3(green.r, green.g, green.b), TSL.vec3(1));
    this.batch = new CrowdBatch(this.atlas, 'game', TSL.vec4(place.xy, place.z.sin(), place.z.cos()), motion.xyz,
      false, scale, tint, place.w, TSL.float(0), undefined, undefined, infected, pose);
    this.batch.bindStreams(this.placements, this.gaits);
    this.batch.bindAttribute('rescuePose', this.poses);
    this.batch.apply(settings);
    this.batch.count = count;
    this.batch.show('walker');
    this.batch.root.traverse(object => {
      if ((object instanceof Mesh || object instanceof Points) && object.material instanceof NodeMaterial)
        object.material.outputNode = output;
    });
    this.pose(actors);
  }

  pose(actors: readonly RescueCrowdActor[]) {
    for (let i = 0; i < actors.length; i++) {
      const actor = actors[i];
      let lift = actor.celebration > 0 ? Math.sin(actor.celebration * Math.PI) * .18 : 0;
      let pitch = 0, reach = 0, flash = 0, lunge = 0;
      const age = actor.encounterAge;
      if (actor.motion === 'attacking') {
        const contact = Math.sin(Math.PI * ease(age / .32));
        const bite = Math.sin(Math.PI * ease((age - .2) / .3));
        pitch = -.38 * contact - .26 * bite;
        reach = 1.15 * Math.sin(Math.PI * Math.min(1, age / .7));
        lunge = .12 * contact + .1 * bite;
      } else if (actor.motion === 'bitten') {
        const fall = ease((age - rescueBiteAt) / (rescueFallAt - rescueBiteAt));
        pitch = .18 * Math.sin(Math.PI * Math.min(1, age / rescueBiteAt)) + 1.52 * fall;
        reach = .7 * Math.sin(Math.PI * fall);
        lift = .17 * fall + .045 * Math.sin(Math.PI * fall);
        flash = .75 * Math.max(0, 1 - Math.abs(age - rescueBiteAt) / .12);
        lunge = -.12 * fall;
      }
      this.placements.setXYZW(i, actor.x - Math.sin(actor.yaw) * lunge,
        actor.z - Math.cos(actor.yaw) * lunge, actor.yaw, lift);
      sampleWalk(this.gaits, i, actor.phase, actor.state !== 'lost' ? actor.gaitSpeed : 0);
      this.gaits.setW(i, (actor.zombie ? 2 : 0) + 1);
      this.poses.setXYZW(i, pitch, reach, actor.fade, flash);
    }
    this.placements.needsUpdate = this.gaits.needsUpdate = this.poses.needsUpdate = true;
  }

  destroy() { this.batch.dispose(); this.atlas.dispose(); }
}
