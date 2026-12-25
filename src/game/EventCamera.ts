import { MathUtils } from 'three/webgpu';
import { wrapAngle } from './gate/GateContact';

/** A visit can blend an authored shot over the player's normal framing without editing it. */
export class EventCamera {
  x = 0;
  z = 0;
  height = 0;
  mix = 0;
  span?: number;
  elevation: number;
  private yaw?: number;
  constructor(private normalElevation: number, private apply: () => void) {
    this.elevation = normalElevation;
  }
  frame = (x: number, z: number, mix: number, span?: number, elevation = this.normalElevation, yaw?: number, height = 0) => {
    this.x = x; this.z = z; this.height = height;
    this.mix = MathUtils.clamp(mix, 0, 1);
    this.span = span === undefined ? undefined : Math.max(1, span);
    this.elevation = MathUtils.clamp(elevation, .12, Math.PI / 2);
    this.yaw = yaw;
    this.apply();
  };
  heading(normal: number) {
    return this.yaw === undefined ? normal : normal + this.mix * wrapAngle(this.yaw - normal);
  }
  clipReach(span: number, elevation: number) {
    // A shallow orthographic shot sees pavement many world units in front of and behind its subject.
    return this.mix ? Math.max(span, span * .5 / Math.tan(elevation) + Math.abs(this.height) / Math.sin(elevation) + 3) : span;
  }
}
