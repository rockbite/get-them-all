import { AnimationClip, AnimationMixer, MathUtils, Quaternion, QuaternionKeyframeTrack, Vector3,
  VectorKeyframeTrack, type Object3D } from 'three/webgpu';
import area51 from '../../ui/managers/area-51.json';
import motion from '../../../assets/source/managers/field-idle.json';

const clip = new AnimationClip('Looking Over Both Shoulders', -1, [
  new VectorKeyframeTrack('Torso.position', motion.times, motion.positions),
  ...Object.entries(motion.rotations).map(([name, values]) =>
    new QuaternionKeyframeTrack(name + '.quaternion', motion.times, values)),
]);

export const fieldIdleDuration = clip.duration;
const skywatchers = new Set(Object.values(area51.cast));
const cameraGlance = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 5);
const skyGlance = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.asin(.815));

/** Sample the same rig in bake space for both the atlas and the live field mesh. */
export class FieldIdle {
  private readonly mixer: AnimationMixer;
  private readonly head: Object3D;
  private readonly tracked = new Quaternion();
  private readonly glance = new Quaternion();

  private readonly watchingSky: boolean;

  constructor(model: Object3D, id: string) {
    // The Area 51 crew scan the sky. Keep their faces visible through the shoulder turn.
    this.watchingSky = skywatchers.has(id);
    model.rotation.y = .2;
    this.head = model.getObjectByName('Head')!;
    this.tracked.copy(this.head.quaternion);
    this.mixer = new AnimationMixer(model);
    this.mixer.clipAction(clip).play();
  }

  sample(time: number) {
    // The mixer may skip identical keys, including during reduced motion.
    this.head.quaternion.copy(this.tracked);
    this.mixer.setTime(time);
    this.tracked.copy(this.head.quaternion);
    const weight = time > 2 ? MathUtils.smoothstep(time, 2.3, 2.86) : 1 - MathUtils.smoothstep(time, .16, .65);
    this.head.parent!.getWorldQuaternion(this.glance).invert().multiply(this.watchingSky ? skyGlance : cameraGlance);
    this.head.quaternion.slerp(this.glance, MathUtils.lerp(this.watchingSky ? .65 : 0, .94, weight));
  }

  dispose() { this.mixer.stopAllAction(); }
}
