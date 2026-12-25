import { TSL, Vector4 } from 'three/webgpu';
import { FIELD_PAGE, FIELD_WIDTH, type WaitingField } from './WaitingField';
import { ENTRY_ANGLE } from '../gate/GateContact';

const { float, hash, instanceIndex, ivec2, textureLoad, uniform, vec2, vec3, vec4 } = TSL;

/** Places the waiting horde from the page table alone: no per-person data leaves the CPU. */
export function fieldShader(field: WaitingField) {
  const allVisible = uniform(false, 'bool');
  const clock = uniform(0);
  // Terminal clearing in field space: centre x/z, terminal scale, enabled.
  const terminal = uniform(new Vector4());
  const terminalAxis = uniform(new Vector4(1, 0, 0, 1));
  // The door crowd's funnel in front of the mouth: gate radius, half width at the mouth, widening, length.
  const funnel = uniform(new Vector4(3, 1.6, .55, 10));
  const index = float(instanceIndex);
  const slot = index.div(FIELD_PAGE).floor();
  const local = index.mod(FIELD_PAGE);
  const page = TSL.Fn(() => {
    const id = slot.toVar();
    TSL.If(allVisible.not(), () => {
      id.assign(textureLoad(field.tableTexture, ivec2(slot.mod(FIELD_WIDTH).toInt(), slot.div(FIELD_WIDTH).floor().toInt())).r);
    });
    return id;
  })();
  const arc = textureLoad(field.pageTexture, ivec2(page.mod(FIELD_WIDTH).toInt(), page.div(FIELD_WIDTH).floor().toInt()));
  const person = page.mul(FIELD_PAGE).add(local);
  const seed = person.toUint();
  const jitterA = hash(seed).sub(.5), jitterR = hash(seed.add(7919)).sub(.5), turn = hash(seed.add(15485863)).sub(.5);
  // Odd rows sit in the gaps of the row in front, like a packed crowd.
  const stagger = arc.w.mod(2).mul(.5);
  const angle = arc.y.add(local.add(.5).add(stagger).add(jitterA.mul(.55)).mul(arc.z));
  const r = arc.x.add(jitterR.mul(.3));
  const x = angle.cos().mul(r), z = angle.sin().mul(r);
  // Face the door, each head turned a little differently.
  const facing = angle.add(Math.PI).add(turn.mul(.9));
  // `placement.zw` is the reverse of the walking direction, as for simulated walkers.
  const placement = vec4(x, z, facing.cos().negate(), facing.sin().negate());

  // Keep the vehicle berth, its approach strip and the platform walk clear.
  const dx = x.sub(terminal.x), dz = z.sub(terminal.y);
  const along = dx.mul(terminalAxis.x).add(dz.mul(terminalAxis.y)).div(terminal.z);
  const across = dx.mul(terminalAxis.z).add(dz.mul(terminalAxis.w)).div(terminal.z);
  const inBerth = along.greaterThan(-3).and(along.lessThan(15)).and(across.greaterThan(-1.7)).and(across.lessThan(1.6));
  const ex = Math.cos(ENTRY_ANGLE), ez = Math.sin(ENTRY_ANGLE);
  const ahead = x.mul(ex).add(z.mul(ez)).sub(funnel.x);
  const aside = x.mul(ez).sub(z.mul(ex)).abs();
  const inFunnel = ahead.lessThan(funnel.w).and(aside.lessThan(funnel.y.add(ahead.max(0).mul(funnel.z))));
  const clear = terminal.w.greaterThan(.5).and(inBerth).or(inFunnel).select(float(0), float(1));

  // A waiting crowd shuffles: a small, slow sway with a personal phase.
  const phase = hash(seed.add(104729)).mul(6.283).add(clock.mul(1.7));
  const sway = float(.16);
  const gait = vec3(phase.sin().mul(sway), phase.cos().abs().mul(.04).mul(sway), sway);

  return { placement, gait, scale: clear, allVisible, clock, terminal, terminalAxis, funnel, ground: vec2(x, z) };
}
