import { SkeletonHelper, Vector3, type Camera } from 'three/webgpu';
import { MonsterPerformance } from '../../lte/eventClass/godzilla-evacuation/MonsterPerformance';
import { ease } from '../../lte/eventClass/godzilla-evacuation/BreathEffects';
import { ImpactProp } from './ImpactProp';

export type PerformanceMode = 'sequence' | 'walk' | 'breath' | 'pose';
const radius = 4.8,
  speed = 0.325,
  up = new Vector3(0, 1, 0);

/** The orbit, test building and bone overlay belong to the preview scene. */
export class MonsterStudy {
  readonly skeleton: SkeletonHelper;
  private readonly prop: ImpactProp;
  private readonly target = new Vector3();
  constructor(readonly monster: MonsterPerformance) {
    this.skeleton = new SkeletonHelper(monster.root.children[0]);
    this.skeleton.visible = false;
    if (!Array.isArray(this.skeleton.material)) this.skeleton.material.depthTest = false;
    this.skeleton.renderOrder = 8;
    this.prop = new ImpactProp(monster.material.outputNode!);
    monster.root.add(this.prop.mesh);
  }
  duration(mode: PerformanceMode) {
    return mode === 'sequence'
      ? 2 * this.monster.walkLength + this.monster.breathLength
      : mode === 'breath'
        ? this.monster.breathLength
        : this.monster.walkLength;
  }
  sample(mode: PerformanceMode, time: number, camera: Camera, mouth: number, move: boolean) {
    const m = this.monster,
      phase = time % this.duration(mode),
      walkEnd = 2 * m.walkLength;
    const attack = mode === 'breath' ? phase : mode === 'sequence' && phase >= walkEnd ? phase - walkEnd : -1;
    const travel = mode === 'sequence' ? Math.min(phase - walkEnd, 0) : mode === 'walk' ? time : 0;
    const yaw = move ? (travel * speed) / radius : 0;
    m.root.position.set(radius * Math.sin(yaw), 0, radius * (Math.cos(yaw) - 1));
    m.root.rotation.y = yaw;
    const weight =
      mode === 'pose'
        ? 0
        : mode === 'sequence'
          ? ease(0, 0.22, phase) * (1 - ease(walkEnd - 0.24, walkEnd, phase))
          : 1;
    m.sample(camera, phase % m.walkLength, attack, weight, mode === 'pose' ? mouth : 0);
    if (mode === 'sequence' && attack < 0) {
      this.target.copy(m.groundHit).sub(m.root.position).applyAxisAngle(up, -yaw);
      this.prop.sample(0, this.target, -yaw);
    } else this.prop.sample(attack, m.groundHit);
  }
  dispose() {
    this.skeleton.dispose();
    this.prop.dispose();
  }
}
