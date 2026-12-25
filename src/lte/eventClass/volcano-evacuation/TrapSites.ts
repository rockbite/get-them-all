import type { EventClassContext } from '../EventClass';
import { coneShift, volcanoDepth, volcanoSide } from './Location';
import { channels, crossings } from './LavaRiver';

// Persistent rescue queues preserve the station counts used by older saves.
// Each passenger now has a separate position within a queue.
export const trapRadius = 1.27;
export const sites = Array.from({ length: 6 }, (_, i) => ({
  x: 'rockX' + i,
  z: 'rockZ' + i,
  total: 'rockCount' + i,
  holds: Array.from({ length: 5 }, (_, j) => 'rock' + i + 'slot' + j),
}));

export function restoreSites(s: Record<string, number>) {
  if (s.site !== undefined) return;
  s.site = 0;
  s.nextSite = 0;
  s.spill = -1;
  for (const site of sites) {
    s[site.total] = 0;
    for (const key of site.holds) s[key] = 0;
  }
  // The prior version stored everyone in one stone with five station counts.
  const first = sites[0];
  s[first.x] = s.x;
  s[first.z] = s.z;
  s[first.total] = s.captured;
  first.holds.forEach((key, i) => {
    s[key] = s['hold' + i] ?? 0;
  });
}

// Moving walkers can pass through an earlier strike. Reserve nearby standing
// room so later arrivals never pile up on one another. Only displaced riders
// use this field. The first person at each point keeps their own coordinates.
export function standingRoom({ scene, skin }: EventClassContext) {
  const { approachAxis: a, gate } = scene;
  const slots = skin.venues[0].presentation!.layout.slots;
  const shelter = slots[0];
  const river = channels(slots)[0];
  function onRoad(x: number, z: number) {
    const dx = x - gate.offsetX,
      dz = z - gate.offsetZ;
    const depth = dx * a.x + dz * a.z - gate.radius;
    const side = dx * a.z - dz * a.x;
    if (depth < 1.35 || depth > 13.55 || Math.abs(side) > 7.4) return false;
    if (Math.hypot(side - (volcanoSide + coneShift), depth - volcanoDepth) < 3.75) return false;
    if (Math.hypot(side - shelter.side, depth - shelter.depth) < 2.02) return false;
    return true;
  }

  const spaces: { x: number; z: number; free: boolean }[] = [];
  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 34; col++) {
      const side = (col - 17 + (row % 2) * 0.5) * 0.44 + 0.02 * Math.sin(2 * row + col);
      const depth = 1.4 + row * 0.389 + 0.02 * Math.cos(3 * col - row);
      const [bend, width] = river(side);
      if (
        Math.abs(depth - crossings[0].depth - bend) < width + 0.28 &&
        Math.abs(side - crossings[0].side) > crossings[0].width * 0.4
      )
        continue;
      const x = gate.offsetX + side * a.z + (gate.radius + depth) * a.x;
      const z = gate.offsetZ - side * a.x + (gate.radius + depth) * a.z;
      if (onRoad(x, z)) spaces.push({ x, z, free: true });
    }
  }
  return {
    onRoad,
    clear() {
      for (const p of spaces) p.free = true;
    },
    reserve(x: number, z: number) {
      for (const p of spaces) if (p.free && (x - p.x) ** 2 + (z - p.z) ** 2 < 0.39 ** 2) p.free = false;
    },
    nearby(x: number, z: number) {
      let closest,
        best = Infinity;
      for (const p of spaces) {
        if (!p.free) continue;
        const d = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (d < best) {
          best = d;
          closest = p;
        }
      }
      return closest;
    },
  };
}
