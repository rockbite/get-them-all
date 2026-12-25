import { TSL } from 'three/webgpu';
import type { Node } from 'three/webgpu';

const { attribute, cameraWorldMatrix, varying, vec3, vec4 } = TSL;

/** Build the tangent disc in unit-sphere space, then stretch it back into the
 * head ellipsoid. This keeps width edits correct as walkers turn in the gate. */
export function billboardHead(size: Node<'vec2'>, light: Node<'vec3'>, place: Node<'vec4'>) {
  const corner = attribute('headCorner', 'vec3');
  const forward = cameraWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz;
  const inverseYaw = (v: typeof forward) => vec3(
    v.x.mul(place.w).sub(v.z.mul(place.z)), v.y, v.x.mul(place.z).add(v.z.mul(place.w)),
  );
  const axes = vec3(size.y, 1, 1);
  const ray = inverseYaw(forward).div(axes);
  const eye = ray.normalize();
  const right = vec3(0, 1, 0).cross(eye).normalize();
  const up = eye.cross(right);
  const disc = right.mul(corner.x).add(up.mul(corner.y));
  const coords = varying(corner);
  const r2 = coords.xy.dot(coords.xy);
  const front = r2.oneMinus().max(0).sqrt();
  // The front hemisphere supplies both the surface normal and the depth.
  const sphere = varying(disc).add(varying(eye).mul(front));
  const normal = sphere.div(axes).normalize();
  const key = normal.dot(varying(inverseYaw(light)));
  const height = sphere.y.mul(.5).add(.5);
  return {
    offset: disc.mul(axes).mul(size.x),
    depthAdvance: front.mul(varying(ray.length().reciprocal())).mul(size.x),
    isHead: coords.z.greaterThan(.5),
    inside: r2.lessThanEqual(1),
    key,
    occlusion: height.mul(3).clamp(0, 1).mul(.32).add(.68)
      .mul(front.mul(.14).add(.86)),
  };
}
