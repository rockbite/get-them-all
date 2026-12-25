import { Group, type Object3D } from 'three/webgpu';

const ease = (u: number) => u * u * (3 - 2 * u);
type Phase = 'startup' | 'away' | 'arriving' | 'opening' | 'unloading' | 'closing' | 'departing';
// Fractions of one outing. The station's production clock calls the next vehicle.
const duration = { away: .08, arriving: .18, opening: .05, closing: .05, departing: .18 };

/** The vehicle follows the station's outing clock. Only a docked vehicle releases its saved load. */
export abstract class TransportStop {
  protected readonly vehicle = new Group();
  get motionObject(): Object3D { return this.vehicle; }
  get active() { return this.open; }
  boarding = 0;
  /** Set by a manually dispatched event station. One means docked and waiting for a tap. */
  manualTrip?: number;
  private firstTrip = true;
  private open = false;
  phase: Phase = 'away';
  private elapsed = 0;
  private load = 0;
  private quiet = 0;
  private releaseRate = 0;
  private releaseCredit = 0;

  get dispatchLimit() {
    return this.phase === 'unloading' && this.load > 0 ? Math.floor(this.releaseCredit) : 0;
  }

  constructor(private readonly parkedX: number, private readonly approach: number, private readonly openings: number,
    private readonly timing = duration) {
    this.vehicle.visible = false;
  }

  show(open: boolean) {
    this.open = open;
  }

  resetTrip() {
    this.manualTrip = undefined;
    this.firstTrip = true;
    this.begin('away');
    this.load = this.releaseCredit = 0;
    this.vehicle.visible = false;
    this.boardingTo(0);
  }

  startAtPlatform(delay: number) {
    this.begin('startup');
    this.elapsed = -delay;
    this.vehicle.visible = true;
    this.setTravel(0);
  }

  /** Show the full unloading footprint in the layout editor. */
  parkForPreview() { this.dock(); }

  private dock() {
    this.vehicle.visible = true;
    this.setTravel(0);
    this.boardingTo(1);
  }

  // Round and Round's train releases its manifest in 1.5 seconds. The bus overrides this with 1.15.
  protected get unloadSeconds() { return 1.5; }

  protected get waitForEmpty() { return false; }

  protected abstract setBoarding(open: number): void;

  private boardingTo(open: number) { this.boarding = open; this.setBoarding(open); }

  protected setTravel(distance: number) {
    this.vehicle.position.x = this.parkedX + this.approach * distance;
    // Ease vehicles into view at the far end of the route.
    this.vehicle.scale.setScalar(ease(Math.min(1, (1 - distance) * 18)));
  }

  private begin(phase: Phase) {
    this.phase = phase;
    if (phase === 'arriving' || phase === 'unloading') this.firstTrip = false;
    this.elapsed = 0;
  }

  private meterLoad(dt: number) {
    const step = this.releaseRate * dt;
    this.releaseCredit = Math.min(Math.max(this.openings, 4, step + 1), this.releaseCredit + step);
  }

  private startLoad(waiting: number) {
    this.load = waiting;
    this.releaseCredit = Math.min(waiting, this.openings);
    this.releaseRate = (waiting - this.releaseCredit) / this.unloadSeconds;
    this.quiet = 0;
  }

  unloadAtOpening(waiting: number) {
    this.begin('unloading');
    this.dock();
    this.startLoad(waiting);
  }

  // Take a snapshot of the available passengers when boarding opens. New production
  // belongs to the next outing. A full plaza leaves unserved credit at the station.
  tick(dt: number, waiting: number, interval: number) {
    if (!this.open) return;
    const trip = this.manualTrip;
    if (this.firstTrip && trip === 1 && this.phase === 'away') this.unloadAtOpening(waiting);
    // Short manual cycles can finish before the next frame. Give the vehicle time to
    // actually leave and return; the waiting manifest stays at the station until then.
    const travelSeconds = trip === undefined
      ? (this.waitForEmpty ? Math.min(2.5, interval) : interval)
      : Math.max(1, Math.min(this.waitForEmpty ? 2.5 : 4, interval));
    this.elapsed += dt;
    const phase = this.phase;
    if (phase === 'startup') {
      if (this.elapsed >= -1e-9 && waiting > 0) this.unloadAtOpening(waiting);
      return;
    }
    if (phase === 'unloading') {
      if (trip !== undefined && waiting > this.load) this.startLoad(waiting);
      // A small remaining load can take longer than the dwell timeout to
      // release its next rider. Count idle time only once a rider is due.
      this.quiet = this.load && waiting && this.releaseCredit < 1 ? 0 : this.quiet + dt;
      this.meterLoad(dt);
      if (trip === undefined) {
        const dwell = Math.min(.85, interval * .15);
        if ((!this.waitForEmpty || !this.load || !waiting) && this.quiet > (this.load > 0 ? Math.max(.5, dwell) : dwell)) this.begin('closing');
      }
      return;
    }
    const u = Math.min(1, this.elapsed / (this.timing[phase] * travelSeconds));
    switch (phase) {
      case 'away': {
        const approaching = trip === undefined ? u === 1 && waiting > 0
          : (1 - trip) * interval <= (this.timing.arriving + this.timing.opening) * travelSeconds;
        if (approaching) {
          this.setTravel(1);
          this.vehicle.visible = true;
          this.begin('arriving');
        }
        break;
      }
      case 'arriving':
      case 'departing': {
        const distance = phase === 'arriving' ? 1 - ease(u) : ease(u);
        this.setTravel(distance);
        if (u === 1) {
          this.vehicle.visible = phase === 'arriving';
          this.begin(phase === 'arriving' ? 'opening' : 'away');
        }
        break;
      }
      case 'opening':
      case 'closing': {
        const open = ease(phase === 'opening' ? u : 1 - u);
        this.boardingTo(open);
        if (u === 1 && phase === 'opening') {
          this.startLoad(waiting);
          this.begin('unloading');
        } else if (u === 1) this.begin('departing');
        break;
      }
    }
  }

  departManualTrip() {
    if (this.phase === 'unloading') this.begin('closing');
  }

  available(figures: number, weight: number) {
    return Math.min(figures, this.dispatchLimit, Math.floor(this.load / weight));
  }

  take(figures: number, weight: number) {
    const count = this.available(figures, weight);
    if (count) {
      this.quiet = 0;
      this.releaseCredit -= count;
      this.load -= count * weight;
    }
    return count;
  }
}
