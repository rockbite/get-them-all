import { BufferGeometry, Float32BufferAttribute } from 'three/webgpu';

/** Join adjacent rows of a painted surface, sharing normals across its curves. */
export function stationSurface(rows: number[][][]) {
  const positions = rows.flat(2);
  const indices: number[] = [];
  const width = rows[0].length;
  for (let i = 1; i < rows.length; i++) {
    for (let j = 1; j < width; j++) {
      const a = (i - 1) * width + j - 1;
      indices.push(a, a + 1, a + width, a + 1, a + width + 1, a + width);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
