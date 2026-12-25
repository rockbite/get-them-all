import {
  DataTexture, LinearFilter, MeshBasicNodeMaterial, TSL, Vector2, Vector3, type Node,
} from 'three/webgpu';
import { flyerPose } from './flyerPose';
import { billboardHead } from './billboardHead';

const { attribute, materialColor, normalGeometry, positionGeometry, uniform, varying, vec3 } = TSL;

export const personPlacement = attribute('personPlacement', 'vec4'); // x, z, sin(yaw), cos(yaw)

export const personGait = attribute('personGait', 'vec3');

/** A narrow pale reflection against amber shadow, driven by the same key light as the clay. */
export function polishedGold(pigment: Node<'vec3'>, light: Node<'float'>) {
  const reflection = light.sub(.77).abs().mul(-7.5).add(1).clamp(0, 1);
  const amber = pigment.mul(light.mul(1.42).sub(.34).clamp(.105, 1.18));
  return TSL.mix(amber, vec3(1, .89, .58), reflection.mul(.86));
}

export function setWalkerLight(direction: Vector3, azimuth: number) {
  return direction.set(-.66 * Math.cos(azimuth), .72, .54 - .46 * Math.sin(azimuth)).normalize();
}

export function walkerLighting(key: Node<'float'>, contrast: Node<'float'>) {
  const diffuse = key.mul(.54).add(.52).max(.19).sub(1).mul(contrast).add(1);
  const sheen = key.max(0).pow(5).mul(.030).mul(contrast);
  return { diffuse, sheen };
}

export function humanMaterial(compact = false, placement: Node<'vec4'> = personPlacement,
  gait: Node<'vec3'> = personGait, falls = false, scale: Node<'float'> = TSL.float(1), tint?: Node<'vec3'>,
  groundY: Node<'float'> = TSL.float(0), role?: Node<'float'>, gold?: Node<'float'>, pose?: Node<'vec4'>) {
  const material = new MeshBasicNodeMaterial({ vertexColors: true });
  const keyDirection = uniform(new Vector3(-.6, .67, .44).normalize());
  const contrast = uniform(1);
  const joint = attribute('limbJoint', 'vec4'); // limb pivot, signed amplitude, upper-body pivot
  const arm = joint.y.notEqual(0).and(joint.y.abs().lessThan(.4));
  const pitch = pose ? gait.x.mul(joint.y).add(arm.select(pose.y, 0)) : gait.x.mul(joint.y);
  const lean = gait.z.mul(-.09);
  const roll = gait.x.mul(.07);
  const upper = joint.z.greaterThan(0);

  function pitchX(v: Node<'vec3'>, angle: Node<'float'>) {
    const s = angle.sin(), c = angle.cos();
    return vec3(v.x, v.y.mul(c).sub(v.z.mul(s)), v.y.mul(s).add(v.z.mul(c)));
  }

  function upperRotation(v: Node<'vec3'>) {
    const p = pitchX(v, lean);
    const s = roll.sin(), c = roll.cos();
    return vec3(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c)), p.z);
  }

  function heading(v: Node<'vec3'>) {
    return vec3(v.x.mul(placement.w).add(v.z.mul(placement.z)), v.y,
      v.z.mul(placement.w).sub(v.x.mul(placement.z)));
  }

  const limbPivot = vec3(0, joint.x, 0);
  const hip = vec3(0, joint.z, 0);
  const swung = pitchX(positionGeometry.sub(limbPivot), pitch).add(limbPivot);
  const torso = upperRotation(swung.sub(hip)).add(hip).add(vec3(0, gait.y, 0));
  const fall = falls ? flyerPose(joint, gait) : undefined;
  const posed = fall?.position ?? upper.select(torso, swung);
  const headSize = uniform(new Vector2(.225, 1));
  const head = compact ? billboardHead(headSize, keyDirection, placement) : undefined;
  // Pose the billboard center first so the projected head still faces the camera.
  const bodyPivot = uniform(.55);
  const pivot = vec3(0, bodyPivot, 0);
  const tilt = attribute('personTilt', 'vec4');
  const height = personPlacement.z; // airborne placement packs height in the ground yaw slot
  const rotate = (v: Node<'vec3'>) => falls
    ? v.add(tilt.xyz.cross(tilt.xyz.cross(v).add(v.mul(tilt.w))).mul(2)) : v;
  const body = falls ? rotate(posed.sub(pivot)).add(pivot) : posed;
  const center = pose ? pitchX(body, pose.x) : body;
  material.positionNode = heading(head ? center.add(head.offset) : center).mul(scale)
    .add(vec3(placement.x, falls ? groundY.add(height) : groundY, placement.y));

  const swungNormal = pitchX(normalGeometry, pitch);
  const posedNormal = rotate(fall?.normal ?? upper.select(upperRotation(swungNormal), swungNormal));
  const normal = heading(pose ? pitchX(posedNormal, pose.x) : posedNormal);
  // Keep the reference vertex lighting intact. The coarse model interpolates
  // its baked normals before shading to retain the roll across the belly.
  const key = head
    ? head.isHead.select(head.key, varying(normal).normalize().dot(keyDirection))
    : normal.dot(keyDirection);
  const { diffuse, sheen } = walkerLighting(key, contrast);
  const base = role ? varying(role).greaterThan(0).select(vec3(1), materialColor.rgb) : materialColor.rgb;
  const painted = tint ? base.mul(tint) : base;
  const pigment = pose ? TSL.mix(painted, vec3(1, .85, .66), varying(pose.w)) : painted;
  if (head) {
    material.maskNode = head.isHead.not().or(head.inside);
    // The rest of the body uses ordinary interpolated mesh depth. At the
    // billboard use the actual front surface, including against the door.
    material.depthNode = TSL.viewZToOrthographicDepth(
      TSL.positionView.z.add(head.isHead.select(head.depthAdvance.mul(varying(scale)), 0)),
      TSL.cameraNear, TSL.cameraFar,
    );
    const clay = pigment.mul(diffuse).add(sheen);
    const surface = gold && tint ? gold.greaterThan(.5).select(polishedGold(tint, diffuse), clay) : clay;
    material.colorNode = surface.mul(head.isHead.select(head.occlusion, 1));
  } else {
    material.colorNode = pigment.mul(varying(diffuse)).add(varying(sheen));
  }
  if (pose) {
    // Stable coverage fading keeps the whole crowd in its opaque batch, with no per-person sorting or extra pass.
    const pixel = TSL.screenCoordinate.xy.floor();
    const visible = TSL.hash(pixel.x.add(pixel.y.mul(4096))).lessThan(varying(pose.z));
    material.maskNode = head ? head.isHead.not().or(head.inside).and(visible) : visible;
  }
  return { material, keyDirection, contrast, headSize, bodyPivot };
}

/** One shared stamp combines a dense footprint with a softer, displaced body shadow. */
export function contactMaterial(placement: Node<'vec4'> = personPlacement, scale: Node<'float'> = TSL.float(1),
  groundY: Node<'float'> = TSL.float(0)) {
  const width = 96, height = 48;
  const pixels = new Uint8Array(width * height * 4);
  for (let j = 0; j < height; j++) {
    const z = ((j + .5) / height - .5) * .94;
    for (let i = 0; i < width; i++) {
      const x = (i + .5) / width * 1.4 - .34;
      const contact = .63 * Math.exp(-(((x - .014) / .20) ** 2 + (z / .138) ** 2));
      const cast = .43 * Math.exp(-Math.pow(((x - .24) / .255) ** 2 + (z / .175) ** 2, 2.4));
      const k = (j * width + i) * 4;
      pixels[k] = pixels[k + 1] = pixels[k + 2] = 255;
      pixels[k + 3] = Math.round(255 * (1 - (1 - cast) * (1 - contact)));
    }
  }
  const texture = new DataTexture(pixels, width, height);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  const material = new MeshBasicNodeMaterial({
    color: 0x66513d, map: texture, transparent: true, depthWrite: false,
  });
  const direction = uniform(new Vector2(1, 0));
  const size = uniform(new Vector2(1, 1));
  const x = positionGeometry.x.mul(size.x).mul(scale);
  const z = positionGeometry.z.mul(size.y).mul(scale);
  material.positionNode = vec3(
    placement.x.add(x.mul(direction.x)).sub(z.mul(direction.y)), groundY.add(.009),
    placement.y.add(x.mul(direction.y)).add(z.mul(direction.x)),
  );
  return { material, direction, size, texture };
}
