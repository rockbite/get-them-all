import { Group } from 'three/webgpu';
import { ClayShapes } from '../arrivals/ClayShapes';
import type { SceneArt } from '../batch/SceneArt';
import type { ClayPart } from '../batch/ClayBatch';
import type { SceneSettings } from '../settings';
import { WALK_CYCLE, walkBob } from '../crowd/bakedWalk';
import { rescueGroups } from './RescueGroups';
import { rescueCrowdPose, type RescueCrowdActor } from './RescueCrowd';

/** Height the walker's falls and bites turn about; the crowd shader uses the same middle of the body. */
const bodyPivot = .62;
const brim = 1.2;
/** A scripted hat on its way down to its owner, or settling there. */
export interface RescueHatPose { shown: boolean; lift: number; squash: number; spin: number }

/** Red hats join the shared clay batch and follow the instanced walkers' heads. */
export class RescueHatArt {
  readonly root = new Group();
  private readonly hats: { part: ClayPart; actor: number }[] = [];
  private readonly geometry?: { dispose(): void };

  constructor(art: SceneArt, settings: SceneSettings, actors: readonly RescueCrowdActor[]) {
    if (!actors.some(actor => actor.group === 'vip')) return;
    const shapes = new ClayShapes(), red = rescueGroups.vip;
    shapes.cylinder(red, 0, 0, 0, .33, .35, .055, 0, 20);
    shapes.cylinder(0xffd24a, 0, .06, 0, .235, .24, .08, 0, 20);
    shapes.cylinder(red, 0, .17, 0, .22, .235, .15, 0, 20);
    shapes.oval(red, 0, .245, 0, .44, .13, .44);
    const geometry = shapes.bake(), paint = art.clay.paint(settings.roughness);
    this.geometry = geometry;
    actors.forEach((actor, index) => {
      if (actor.group !== 'vip') return;
      const part = art.clay.part(geometry, paint);
      part.rotation.order = 'YXZ';
      this.root.add(part); this.hats.push({ part, actor: index });
    });
  }

  pose(actors: readonly RescueCrowdActor[], scripted?: readonly RescueHatPose[]) {
    for (let i = 0; i < this.hats.length; i++) {
      const { part, actor: index } = this.hats[i], script = scripted?.[i];
      const actor = actors[index], { pitch, lift, lunge } = rescueCrowdPose(actor);
      const reach = (brim - bodyPivot) * Math.sin(pitch) - lunge, height = (brim - bodyPivot) * Math.cos(pitch);
      const bob = actor.state === 'lost' ? 0 : walkBob(actor.phase % WALK_CYCLE, actor.gaitSpeed);
      part.position.set(actor.x + Math.sin(actor.yaw) * reach, bodyPivot + height + lift + bob + (script?.lift ?? 0), actor.z + Math.cos(actor.yaw) * reach);
      part.rotation.set(pitch, actor.yaw + (script?.spin ?? 0), 0);
      part.visible = actor.fade > 0 && script?.shown !== false;
      part.scale.setScalar(Math.max(.001, actor.fade));
      // A landing hat flattens and widens, then springs back.
      if (script) part.scale.set(script.squash ** -.5, script.squash, script.squash ** -.5);
    }
  }

  destroy() { this.geometry?.dispose(); this.root.clear(); }
}
