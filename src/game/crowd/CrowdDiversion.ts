// The low palette bit belongs to the fare's VIP role. The higher bands recolor the same body.
export const divertedTone = 2;
export const contactTone = 4;
export const releaseTone = 6;

/** Optional crowd feedback. Colors are sRGB hex integers and durations are in seconds. */
export interface DiversionEffects {
  readonly contactColor: number;
  readonly contactMix: number;
  readonly contactSeconds: number;
  readonly releaseColor: number;
  readonly releaseSeconds: number;
}

/** The fare role uses the low bit in every crowd shader palette. */
export function passengerPalette(p: { fare?: { readonly role: number }; diversionTone?: number; recovering?: boolean }) {
  return (p.fare?.role ?? 0) + (p.diversionTone || (p.recovering ? releaseTone : 0));
}

export interface DivertiblePassenger {
  diversionTone: number;
  diversionIndex: number;
  recovering: boolean;
}
interface Position { x: number; y: number; z: number }

/** The event tracks real station or street riders while a package diverts them. */
export class CrowdDiversion<T extends DivertiblePassenger> {
  private readonly diverted: T[] = [];
  private readonly flashing = new Map<T, number>();
  private readonly recovering = new Set<T>();
  private recoveryUntil = 0;
  private readonly candidates: T[] = [];
  private nextSource = 0;
  private style?: DiversionEffects;
  get effects() { return this.style; }
  color = 0;
  get count() { return this.diverted.length; }
  get members(): readonly T[] { return this.diverted; }

  constructor(private readonly position: (walker: T) => Position | undefined,
    private readonly nearby: (source: T, position: Position, radius: number, out: T[]) => void,
    private readonly changed: (walker: T) => void) {}

  setEffects(effects: DiversionEffects | undefined) {
    if (effects) {
      const color = (value: number) => Number.isInteger(value) && value >= 0 && value <= 0xffffff;
      const seconds = (value: number) => Number.isFinite(value) && value >= 0;
      if (!color(effects.contactColor) || !color(effects.releaseColor) || !seconds(effects.contactSeconds) ||
          !seconds(effects.releaseSeconds) || !Number.isFinite(effects.contactMix) || effects.contactMix < 0 || effects.contactMix > 1)
        throw Error('Invalid passenger diversion effects');
    }
    this.settleFlashes(Infinity);
    this.style = effects && Object.freeze({ ...effects });
  }

  divertOne(people: T[], first: number, color: number) {
    for (let i = 0; i < Math.min(64, people.length); i++) {
      const p = people[(first + i) % people.length];
      if (p.diversionTone || !this.position(p)) continue;
      return this.divertPassenger(p, color);
    }
    return false;
  }

  divertPassenger(p: T, color: number) {
    if (p.diversionTone) return false;
    this.color = color;
    this.add(p);
    return true;
  }

  private add(p: T) {
    if (p.recovering) { p.recovering = false; this.recovering.delete(p); }
    p.diversionIndex = this.diverted.length;
    this.diverted.push(p);
    p.diversionTone = divertedTone;
    this.changed(p);
  }

  private flash(p: T, until: number) {
    p.diversionTone = contactTone;
    this.flashing.set(p, until);
    this.changed(p);
  }

  settleFlashes(now: number) {
    if (this.recovering.size && now >= this.recoveryUntil) {
      for (const p of this.recovering) {
        p.recovering = false;
        this.changed(p);
      }
      this.recovering.clear();
    }
    if (!this.flashing.size) return;
    for (const [p, until] of this.flashing) if (now >= until) {
      this.flashing.delete(p);
      p.diversionTone = divertedTone;
      this.changed(p);
    }
  }

  divertNearby(radius: number, limit: number, now: number) {
    if (!Number.isFinite(radius) || radius <= 0 || !Number.isSafeInteger(limit) || limit < 1) return 0;
    const initialCount = this.count;
    const contactSeconds = this.style?.contactSeconds ?? 0;
    let added = 0;
    // Rotate through the original sources. A newly diverted passenger becomes a source on a later call.
    for (let i = 0; i < Math.min(initialCount, 8) && added < limit; i++) {
      const source = this.diverted[this.nextSource % initialCount];
      this.nextSource = (this.nextSource + 1) % initialCount;
      const from = this.position(source);
      if (!from) continue;
      const { x, y, z } = from;
      this.candidates.length = 0;
      this.nearby(source, from, radius, this.candidates);
      for (const p of this.candidates) {
        if (p.diversionTone) continue;
        const at = this.position(p);
        if (!at || (x-at.x)**2 + (y-at.y)**2 + (z-at.z)**2 > radius*radius) continue;
        this.add(p);
        if (contactSeconds > 0) {
          this.flash(p, now + contactSeconds);
          this.flash(source, now + contactSeconds);
        }
        if (++added === limit) break;
      }
    }
    this.candidates.length = 0;
    return added;
  }

  showRecovery(now: number) {
    const duration = this.style?.releaseSeconds;
    if (!this.count || !duration) return;
    this.recoveryUntil = now + duration;
    for (const p of this.diverted) {
      p.recovering = true;
      this.recovering.add(p);
    }
  }

  recoveryStrength(now: number) {
    if (!this.recovering.size || !this.style?.releaseSeconds) return 0;
    const t = Math.min(1, Math.max(0, (this.recoveryUntil - now) / this.style.releaseSeconds));
    return t * t * (3 - 2 * t);
  }

  remove(p: T, keepRecovery = false) {
    if (!keepRecovery && p.recovering) {
      p.recovering = false;
      this.recovering.delete(p);
    }
    if (!p.diversionTone) return;
    const last = this.diverted.pop()!;
    if (last !== p) {
      this.diverted[p.diversionIndex] = last;
      last.diversionIndex = p.diversionIndex;
    }
    this.flashing.delete(p);
    p.diversionIndex = -1;
    p.diversionTone = 0;
    this.changed(p);
  }

  clear() {
    while (this.count) this.remove(this.diverted[this.count - 1], true);
    this.nextSource = 0;
  }
}
