import { Float32BufferAttribute, Mesh, MeshBasicNodeMaterial, Path, PlaneGeometry, Shape, ShapeGeometry, type BufferGeometry } from 'three/webgpu';
import { stationTravelScale } from './VenueTravel';
import { subway, type StationPlace } from './stations/StationLayout';

// Broad, very low contrast variation in the clay, baked into the floor vertices.
function tintFloor(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position');
  const tones = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const value = .995 + .004 * Math.cos(z * 2.3 + x) + .003 * Math.sin(x * 3.1 - z * .3);
    tones.fill(value, i * 3, i * 3 + 3);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(tones, 3));
  return geometry;
}

export function createFloor(): Mesh<BufferGeometry, MeshBasicNodeMaterial> {
  return new Mesh(tintFloor(new PlaneGeometry(48, 48, 32, 32).rotateX(-Math.PI / 2)),
    new MeshBasicNodeMaterial({ vertexColors: true }));
}

/** Triangulate the plaza around the open wells. All slots move together along the gate axis
 * when its radius changes, so translating this floor keeps every aperture aligned. */
export function openStationFloor(places: StationPlace[], extent: number) {
  const outer = new Shape();
  outer.moveTo(-extent, -extent);
  outer.lineTo(-extent, extent);
  outer.lineTo(extent, extent);
  outer.lineTo(extent, -extent);
  outer.closePath();
  const wells = places.filter(place => place.exit).map(({ index, center }) => ({ index, x: center.x, z: center.z }));
  for (const place of places) {
    if (!place.exit) continue;
    const hole = new Path(), c = Math.cos(place.angle), s = Math.sin(place.angle);
    // Cut beneath the middle of the coping to avoid coplanar seams.
    const w = subway.halfWidth - subway.rim / 2, l = subway.halfLength;
    for (const [i, [x, z]] of [[-w,-l],[w,-l],[w,l],[-w,l]].entries()) {
      const px = place.center.x + x*c + z*s, pz = place.center.z - x*s + z*c;
      if (i === 0) hole.moveTo(px, -pz);
      else hole.lineTo(px, -pz);
    }
    hole.closePath();
    outer.holes.push(hole);
  }
  const geometry = tintFloor(new ShapeGeometry(outer).rotateX(-Math.PI / 2));
  const positions = geometry.getAttribute('position');
  const rest = positions.array.slice();
  return { geometry, poseTravel(time: number) {
    // ShapeGeometry emits the four outer corners, then the four corners of each well.
    for (let i = 0; i < wells.length; i++) {
      const well = wells[i], scale = stationTravelScale(time, well.index, places.length);
      for (let j = 4 + i * 4; j < 8 + i * 4; j++) {
        positions.setX(j, well.x + (rest[j * 3] - well.x) * scale);
        positions.setZ(j, well.z + (rest[j * 3 + 2] - well.z) * scale);
      }
    }
    positions.needsUpdate = true;
  } };
}
