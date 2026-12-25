import { Float32BufferAttribute, InstancedBufferGeometry } from 'three/webgpu';
import type { SceneSettings } from '../settings';

type Part = 'head' | 'body' | 'arm' | 'leg';
type Ring = readonly [height: number, radius: number];
interface Piece {
  part: Part;
  side: number;
  start: number;
  end: number;
}

const bodyContour: Ring[] = [
  [0, 0], [.035, .52], [.09, .78], [.19, .95], [.39, 1], [.61, .95],
  [.76, .87], [.89, .69], [.965, .43], [1, 0],
];
const limbContour: Ring[] = [
  [0, 0], [.045, .58], [.13, .88], [.23, .98], [.43, 1],
  [.72, .96], [.865, .85], [.955, .56], [1, 0],
];

const shapeKeys = [
  'headSize', 'headWidth', 'bodyHeight', 'bodyWidth', 'bodyDepth',
  'legLength', 'legWidth', 'legSpacing', 'armLength', 'armSpacing',
] as const;

/** Six rigid rounded pieces share one indexed topology, material, and draw. */
export class HumanGeometry extends InstancedBufferGeometry {
  private readonly pieces: Piece[] = [];
  private readonly templatePositions: Float32Array;
  private readonly templateNormals: Float32Array;
  private previousShape?: SceneSettings;

  private readonly shoulderInset: number;

  constructor(detail: 'game' | 'reference' = 'game') {
    super();
    this.shoulderInset = detail === 'game' ? .026 : 0;
    const positions: number[] = [];
    const normals: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const joints: number[] = [];
    const headCorners: number[] = [];

    const append = (part: Part, side: number, contour: Ring[], slices: number, rings = contour.map((_, i) => i), flatEnds = false) => {
      const start = positions.length / 3;
      for (let row = 0; row < rings.length; row++) {
        const ring = rings[row];
        const [height, radius] = contour[ring];
        const [lowerY, lowerR] = contour[Math.max(0, ring - 1)];
        const [upperY, upperR] = contour[Math.min(contour.length - 1, ring + 1)];
        const normalY = lowerR - upperR;
        const normalRadial = radius === 0 ? 0 : upperY - lowerY;
        const norm = Math.hypot(normalY, normalRadial) || 1;
        // Small contact gradients where the chin and belly overlap the torso and thighs.
        const shade = part === 'body' ? 1 - .54 * height ** 3
          : part === 'head' ? .68 + .32 * Math.min(1, 3 * height)
          : 1 - .41 * height ** 2;
        for (let column = 0; column < slices; column++) {
          const phi = (column + (flatEnds ? .5 : 0)) * 2 * Math.PI / slices;
          const x = Math.cos(phi);
          const z = Math.sin(phi);
          const vertexHeight = flatEnds ? row / (rings.length - 1) : height;
          positions.push(radius * x, vertexHeight, radius * z);
          normals.push(x * normalRadial / norm, normalY / norm, z * normalRadial / norm);
          colors.push(shade, shade, shade);
          // These walkers face local -Z. Reverse the reference's +Z pitch.
          joints.push(0, part === 'leg' ? -.42 * side : part === 'arm' ? .38 * side : 0, 0, 0);
          if (detail === 'game') headCorners.push(0, 0, 0);
          if (row + 1 < rings.length) {
            const a = start + row * slices + column;
            const b = start + row * slices + (column + 1) % slices;
            if (flatEnds || ring !== 0) indices.push(a, a + slices, b);
            if (flatEnds || row + 2 !== rings.length) indices.push(b, a + slices, b + slices);
          }
        }
      }
      if (flatEnds) {
        // Reuse the two level rims; a triangle fan closes each flat cut.
        const top = start + (rings.length - 1) * slices;
        for (let i = 1; i < slices - 1; i++) {
          indices.push(start, start + i, start + i + 1, top, top + i + 1, top + i);
        }
      }
      this.pieces.push({ part, side, start, end: positions.length / 3 });
    };

    if (detail === 'reference') {
      const headContour: Ring[] = Array.from({ length: 15 }, (_, i) => {
        const a = Math.PI * i / 14;
        return [(1 - Math.cos(a)) * .5, i === 14 ? 0 : Math.sin(a)];
      });
      append('head', 0, headContour, 24);
      append('body', 0, bodyContour, 18);
      for (const side of [-1, 1]) {
        append('arm', side, limbContour, 10);
        append('leg', side, limbContour, 12);
      }
    } else {
      // All four rest positions are the head center. The vertex shader expands
      // these two triangles into the projected silhouette of the head ellipsoid.
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        positions.push(0, .5, 0);
        normals.push(0, 1, 0);
        colors.push(1, 1, 1);
        joints.push(0, 0, 0, 0);
        headCorners.push(u, v, 1);
      }
      indices.push(0, 1, 2, 0, 2, 3);
      this.pieces.push({ part: 'head', side: 0, start: 0, end: 4 });
      // Sample the detailed profile's smooth normals before decimation.
      append('body', 0, bodyContour, 6, [0, 2, 4, 7, 9]);
      for (const side of [-1, 1]) {
        append('arm', side, limbContour, 3, [2, 5], true);
        append('leg', side, limbContour, 4, [2, 5], true);
      }
      this.setAttribute('headCorner', new Float32BufferAttribute(headCorners, 3));
    }
    this.templatePositions = new Float32Array(positions);
    this.templateNormals = new Float32Array(normals);
    this.setAttribute('position', new Float32BufferAttribute(positions, 3));
    this.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    this.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.setAttribute('limbJoint', new Float32BufferAttribute(joints, 4));
    this.setIndex(indices);
  }

  reshape(s: SceneSettings) {
    if (this.previousShape && shapeKeys.every(k => this.previousShape![k] === s[k])) return;
    this.previousShape = { ...s };
    const bodyHeight = .565 * s.bodyHeight;
    const bodyWidth = .192 * s.bodyWidth;
    const legHeight = .335 * s.legLength;
    const bodyBase = legHeight - .062;
    const headDiameter = .45 * s.headSize;
    const positions = this.getAttribute('position');
    const normals = this.getAttribute('normal');
    const joints = this.getAttribute('limbJoint');

    for (const { part, side, start, end } of this.pieces) {
      let x = 0, y = 0, z = 0, rx = 1, height = 1, rz = 1, lean = 0;
      switch (part) {
        case 'head':
          y = bodyBase + bodyHeight - .042;
          rx = .5 * headDiameter * s.headWidth;
          rz = .50 * headDiameter;
          height = headDiameter;
          break;
        case 'body':
          y = bodyBase;
          rx = bodyWidth;
          rz = .152 * s.bodyDepth;
          height = bodyHeight;
          break;
        case 'leg':
          x = side * .092 * s.legSpacing;
          z = -.003;
          rx = .070 * s.legWidth;
          rz = .075 * s.legWidth;
          height = legHeight;
          break;
        case 'arm':
          // Lean around the wrist, burying the upper rim in the torso.
          x = side * ((bodyWidth * .87 + .015) * s.armSpacing - this.shoulderInset / 2);
          height = .295 * s.armLength;
          y = bodyBase + bodyHeight * .77 - height;
          rx = .052;
          rz = .058;
          lean = -(.036 + this.shoulderInset) * side;
          break;
      }

      for (let i = start; i < end; i++) {
        const j = 3 * i;
        const t = this.templatePositions[j + 1];
        positions.setXYZ(i, x + this.templatePositions[j] * rx + lean * (t - .5),
          y + t * height, z + this.templatePositions[j + 2] * rz);
        const nx = this.templateNormals[j] / rx;
        const ny = (this.templateNormals[j + 1] - nx * lean) / height;
        const nz = this.templateNormals[j + 2] / rz;
        const normalLength = Math.hypot(nx, ny, nz);
        normals.setXYZ(i, nx / normalLength, ny / normalLength, nz / normalLength);
        joints.setX(i, y + height * .89);
        joints.setZ(i, part === 'leg' ? 0 : legHeight * .89);
        joints.setW(i, x + .39 * lean);
      }
    }
    positions.needsUpdate = normals.needsUpdate = joints.needsUpdate = true;
  }
}
