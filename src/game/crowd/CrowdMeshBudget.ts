import type { CrowdTier } from './CrowdBatch';

type Group = 'gate' | 'station' | 'street';

// One game walker submits 78 body triangles and up to two contact-shadow triangles.
const maxMeshes = 1250;
const restoreBelow = 1000;
const restoreDelay = .5;

export class CrowdMeshBudget {
  private used = 0;
  private dt = 0;
  private readonly cooldown = { gate: 0, station: 0, street: 0 };

  beginFrame(dt: number) {
    this.used = 0;
    this.dt = dt;
  }

  /** Call in priority order, using the actual instance counts after culling. */
  select(group: Group, tier: CrowdTier, count: number): CrowdTier {
    if (tier !== 'walker' || !count) {
      this.cooldown[group] = 0;
      return tier;
    }
    const total = this.used + count;
    if (total > maxMeshes || (this.cooldown[group] > 0 && total > restoreBelow)) {
      this.cooldown[group] = restoreDelay;
      return 'sprite';
    }
    this.cooldown[group] = Math.max(0, this.cooldown[group] - this.dt);
    if (this.cooldown[group] > 0) return 'sprite';
    this.used = total;
    return 'walker';
  }
}
