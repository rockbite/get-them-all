import { BufferGeometry, Float32BufferAttribute, type Object3D, type Vector3 } from 'three/webgpu';
import { ease } from './BreathEffects';
import { fighterModel } from './FighterModel';
import { combine, oval, type Solid } from './PaintedGeometry';

type Part = (geometry: BufferGeometry) => Object3D;

// A broken, tapered rim catches the light along the pavement as the pressure front expands.
function dustRing() {
  const vertices: number[] = [];
  for (let i = 0; i < 8; i++) {
    for (let j = 0; j < 4; j++) {
      const a = (i + j * .19) * Math.PI / 4, b = a + .19 * Math.PI / 4;
      const width = .11 * Math.sin(Math.PI * (j + .5) / 4);
      for (const [angle, r, y] of [[a,1,0],[a,1-width,width],[b,1,0],[b,1,0],[a,1-width,width],[b,1-width,width]])
        vertices.push(Math.cos(angle) * r, y, Math.sin(angle) * r);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  return combine([{ geometry, color: 0xe8c59b }]);
}

function plume(smoke: boolean) {
  const lobes: Solid[] = [oval(0,.1,0,.39,.64,.39,smoke ? 0x696978 : 0xffe799)];
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4, high = i / 6, spread = .53 - high * .28, size = .34 + .12 * high;
    lobes.push(oval(Math.cos(a)*spread, high*.90, Math.sin(a)*spread,
      size, size*(smoke ? 1 : 1.35), size, (smoke ? [0x777785,0x999399,0x696873] : [0xf57828,0xffb637,0xffcf53])[i%3]));
  }
  return combine(lobes);
}

export const fighterFormation = [
  { side: 0, lag: 0 }, { side: -1, lag: .23 }, { side: 1, lag: .41 },
] as const;
export const fighterImpactTime = 1.72;

export class FighterStrike {
  private readonly flight;
  constructor(part: Part) {
    this.flight = fighterFormation.map(({ side, lag }) => {
      const jet = part(fighterModel());
      const bomb = part(combine([oval(0,0,0,.28,.12,.12,0x344e62), oval(-.19,0,0,.09,.14,.14,0xe99748)]));
      const fire = part(plume(false)), smoke = part(plume(true)), ring = part(dustRing());
      jet.visible = bomb.visible = fire.visible = smoke.visible = ring.visible = false;
      return { jet, bomb, fire, smoke, ring, side, lag };
    });
  }
  fly(time: number, point: Vector3) {
    for (const { jet, bomb, fire, smoke, ring, side, lag } of this.flight) {
      const t = time - lag;
      const x = point.x + side * .85, z = point.z + side * 1.5;
      const spread = side * .85;
      jet.visible = t >= -.42 && t < 3.6;
      if (jet.visible) {
        const exit = Math.max(0, t - 1.54);
        jet.position.set(x + (t - 1.46)*10.5, 4.15 + exit*exit*.98, z + spread + side*exit*exit*.92);
        jet.rotation.set(side * (.07 + .48*ease(1.45,2.6,t)), -Math.atan(side*exit*1.84/10.5), Math.atan(exit*1.96/10.5), 'YXZ');
      }
      bomb.visible = t >= 1.03 && t < fighterImpactTime;
      if (bomb.visible) {
        const u = (t - 1.03) / .69;
        bomb.position.set(x - 4.515*(1-u), .15 + 3.84*(1-u*u), z + spread*(1-u));
        bomb.rotation.z = -Math.atan2(7.68*u, 4.515);
      }
      const age = t - fighterImpactTime;
      fire.visible = age >= 0 && age < .66;
      smoke.visible = age > .13 && age < 1.51;
      ring.visible = age >= 0 && age < .58;
      if (fire.visible) {
        const burst = (.08 + 1.18*ease(0,.14,age))*(1-ease(.19,.66,age));
        fire.position.set(x,.40+age*.78,z);
        fire.rotation.y = side*2.1;
        fire.scale.set(burst,burst*(1+age*.7),burst);
      }
      if (smoke.visible) {
        const rise = age-.13, puff = ease(0,.24,rise)*(1-ease(.53,1.38,rise));
        smoke.position.set(x+.35*rise, .64+1.16*rise, z+.18*rise);
        smoke.rotation.y = side*2.1 + rise*.25;
        smoke.scale.setScalar(puff*(1+rise*.52));
      }
      if (ring.visible) {
        const radius = .24 + 1.78*(1-(1-age/.58)**2);
        ring.position.set(x,.023,z);
        ring.scale.set(radius,1.65*(1-ease(.19,.58,age)),radius);
        // Sink the last paper-thin rim into the ground.
        ring.position.y -= .14*ease(.25,.58,age);
      }
    }
  }
}
