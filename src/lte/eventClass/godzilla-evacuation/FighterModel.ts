import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';
import { combine, oval, type Solid } from './PaintedGeometry';

const alloy = 0x9cb4c2, midnight = 0x344e62, vermilion = 0xe45227;
type Section = [number, number, number, number]; // span, leading edge, trailing edge, midline height

// Three chordwise points give each swept panel a raised spar and a thin trailing edge.
function wing(sections: Section[], side: number, colors: number[]): Solid[] {
  const solids: Solid[] = [];
  for (let i = 1; i < sections.length; i++) {
    const points: number[] = [];
    for (const [span, front, back, y] of sections.slice(i - 1, i + 1)) {
      points.push(front, y, side * span, front * .65 + back * .35, y + .055, side * span, back, y, side * span);
    }
    const indices = [0,1,3, 1,4,3, 1,2,4, 2,5,4, 0,3,2, 2,3,5];
    if (side < 0) indices.reverse();
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
    geometry.setIndex(indices);
    solids.push({ geometry, color: colors[i - 1] });
  }
  return solids;
}

// Cross sections run tail to nose along +X. The dark intake faces and hot exhausts bookend the nacelles.
function body(sections: Section[], color: number, side = 0): Solid {
  const points: number[] = [], indices: number[] = [];
  const facets = 10;
  for (const [x, width, height, y] of sections) {
    for (let i = 0; i < facets; i++) {
      const a = i * 2 * Math.PI / facets;
      points.push(x, y + height * Math.cos(a), side + width * Math.sin(a));
    }
  }
  for (let row = 1; row < sections.length; row++) {
    for (let i = 0; i < facets; i++) {
      const a = (row - 1) * facets + i, b = (row - 1) * facets + (i + 1) % facets;
      indices.push(a, b, a + facets, b, b + facets, a + facets);
    }
  }
  const end = (sections.length - 1) * facets;
  for (let i = 1; i < facets - 1; i++) indices.push(0, i + 1, i, end, end + i, end + i + 1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3));
  geometry.setIndex(indices);
  return { geometry, color };
}

export function fighterModel() {
  const solids = [
    body([[-1.30,.21,.15,.02],[-.77,.37,.23,.03],[.31,.32,.23,.08],[1.04,.2,.16,.09],[1.66,.022,.026,.07]], alloy),
    oval(.44,.24,0,.53,.21,.20,midnight),
    oval(.47,.28,0,.41,.19,.16,0x69c0da),
  ];
  for (const side of [-1, 1]) {
    solids.push(...wing([[.16,.66,-.94,.04],[.50,.31,-1.01,.04],[1.13,-.33,-.96,.06],
      [1.25,-.43,-.94,.07],[1.46,-.64,-.89,.08]], side, [alloy,alloy,vermilion,midnight]));
    solids.push(...wing([[.17,-.75,-1.47,.09],[.72,-1.18,-1.52,.13]], side, [midnight]));
    // Cant the vertical stabilizers outwards and cap them with squadron paint.
    const fins = wing([[0,-.47,-1.31,0],[.50,-.86,-1.35,0],[.69,-1.03,-1.32,0]], 1, [midnight,vermilion]);
    for (const fin of fins) fin.geometry.rotateX(-Math.PI / 2 + side * .28).translate(0,.14,side*.27);
    const z = side * .32;
    solids.push(...fins,
      body([[-1.39,.15,.14,0],[-1.12,.21,.20,.015],[.17,.16,.145,-.035]], midnight, z),
      body([[-1.405,.10,.09,0],[-1.39,.11,.10,0]], 0xffa54c, z));
  }
  return combine(solids);
}
