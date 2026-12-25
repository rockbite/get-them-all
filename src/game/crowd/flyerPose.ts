import { TSL, type Node } from 'three/webgpu';

const { vec3, positionGeometry, normalGeometry } = TSL;

/** The flyer's limbs spread about Z and kick about X with independent phase offsets. */
export function flyerPose(joint: Node<'vec4'>, gait: Node<'vec3'>) {
  const limb = joint.y.notEqual(0);
  const arm = joint.y.abs().lessThan(.4);
  const left = arm.select(joint.y.lessThan(0), joint.y.greaterThan(0));
  const part = arm.select(2, 4).add(left.select(0, 1));
  const spread = gait.x.add(part.mul(1.7)).sin().mul(gait.y).mul(arm.select(.55, .35))
    .add(arm.select(2.3, .5).mul(gait.z)).mul(left.select(-1, 1));
  const kick = gait.x.mul(.8).add(part).sin().mul(gait.y).mul(-.4);
  const cs = spread.cos(), ss = spread.sin(), ck = kick.cos(), sk = kick.sin();
  function rotate(v: Node<'vec3'>) {
    const y = v.x.mul(ss).add(v.y.mul(cs));
    return vec3(v.x.mul(cs).sub(v.y.mul(ss)), y.mul(ck).sub(v.z.mul(sk)), y.mul(sk).add(v.z.mul(ck)));
  }
  const pivot = vec3(joint.w, joint.x, 0);
  return {
    position: limb.select(rotate(positionGeometry.sub(pivot)).add(pivot), positionGeometry),
    normal: limb.select(rotate(normalGeometry), normalGeometry),
  };
}
