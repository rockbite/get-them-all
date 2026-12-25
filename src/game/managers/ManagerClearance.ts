type Point = { x: number; z: number };

/** Ground-space clearance includes the manager, the walker's shoulders and a little open pavement. */
export const managerClearanceRadius = 1.15;
const radiusSq = managerClearanceRadius * managerClearanceRadius;

export class ManagerClearance {
  centers: readonly Point[] = [];

  contains(x: number, z: number) {
    return this.centers.some(c => (x - c.x) ** 2 + (z - c.z) ** 2 < radiusSq);
  }

  /** Map the part of a route crossing a manager onto the nearer arc of the circle.
   * Using the leg endpoints keeps a whole lane on one side, including when its queue stops. */
  detour(p: Point, startX: number, startZ: number, endX: number, endZ: number) {
    const radius = managerClearanceRadius;
    for (const c of this.centers) {
      const x = p.x - c.x, z = p.z - c.z;
      if (x * x + z * z >= radiusSq) continue;
      let dx = endX - startX, dz = endZ - startZ;
      const length = Math.hypot(dx, dz);
      if (length < 1e-8) {
        // An existing reservation can already be occupied when a manager unlocks.
        const distance = Math.hypot(x, z);
        p.x = c.x + (distance ? x / distance : 1) * radius;
        p.z = c.z + (distance ? z / distance : 0) * radius;
        continue;
      }
      dx /= length;
      dz /= length;
      const side = (startZ - c.z) * dx - (startX - c.x) * dz < -1e-8 ? -1 : 1;
      const across = side * (z * dx - x * dz);
      const halfChord = Math.sqrt(Math.max(1e-12, radiusSq - across * across));
      const angle = Math.acos(across / radius) * (x * dx + z * dz) / halfChord;
      const forward = radius * Math.sin(angle), lateral = side * radius * Math.cos(angle);
      p.x = c.x + dx * forward - dz * lateral;
      p.z = c.z + dz * forward + dx * lateral;
    }
  }
}
