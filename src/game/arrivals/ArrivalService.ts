import { balance, groupSize, type Levels } from '../UpgradeCatalog';
import { approachTime, lastRoute, periodFor, manifestSize, routes, unloadingTime, visitDuration, walkInRate } from './Routes';
import type { TrafficSave } from './TrafficSave';
import type { Partner } from './Partners';
import type { GatePass } from './GatePass';
import { guestParties, partyIndex, Visitor, visitorNames } from './Visitors';

export type Entrance = 'road' | 'platform' | 'guest';
type Spawn = (capacity: number, kind: Visitor, weight: number, entrance: Entrance) => number;

/** The manifest stays counted even while the bounded physical crowd is full. */
export class ArrivalService {
  route = -1;
  nextRoute = 0;
  elapsed = 0;
  wait = 0;
  load = 0;
  unloaded = 0;
  guestNotice = '';
  noticeParty = 0;
  noticeLeft = 0;
  robotLeft = 0;
  paradeLeft = 0;
  private dueRush = balance.rushFirstDelay;
  private timetablePromo = -1;
  private readonly periods = new Float64Array(routes.length).fill(Infinity);
  private readonly due = new Float64Array(routes.length);
  private walkCredit = 0;
  private walkRemainder = 0;
  private friendClock = 0;
  private friend = 0;
  private readonly guestTimers = new Float64Array(guestParties.length - 1).fill(balance.eventFirstDelay);
  private dispatchIn = 0;
  private readonly pending = new Float64Array(visitorNames.length);
  private readonly returning = new Float64Array(visitorNames.length);
  private returningCount = 0;
  private passengers = 0;
  private roadFirst = false;
  waiting = 0;
  onRush?: () => void;

  constructor(private readonly spawn: Spawn, readonly run: { levels: Levels; rushLeft: number; pass: GatePass; partner: Partner },
    private readonly outsideGuests: () => number = () => 0, private readonly room: (entrance: Entrance) => number = () => 0,
    private readonly vehicleService = true) {}

  snapshot(): TrafficSave {
    return { pending: Array.from(this.pending), returning: Array.from(this.returning), passengers: this.passengers,
      due: Array.from(this.due), timetablePromo: this.timetablePromo, route: this.route, nextRoute: this.nextRoute, wait: Math.max(0, this.wait), elapsed: this.elapsed, load: this.load,
      dueRush: this.dueRush, robotLeft: this.robotLeft, paradeLeft: this.paradeLeft,
      friendClock: this.friendClock, friend: this.friend, guestTimers: Array.from(this.guestTimers) };
  }

  restore(s: TrafficSave) {
    this.pending.set(s.pending);
    this.returning.set(s.returning);
    this.returningCount = s.returning.reduce((a, b) => a + b, 0);
    this.passengers = s.passengers;
    this.waiting = this.returningCount + s.passengers + s.pending.reduce((a, b) => a + b, 0);
    this.route = s.route; this.nextRoute = s.nextRoute; this.wait = s.wait;
    this.elapsed = s.elapsed; this.load = s.load;
    this.unloaded = this.delivered();
    const promo = this.run.levels.promo;
    if (this.route >= 0 && (!this.vehicleService || this.route > lastRoute(promo))) {
      // The old mobile timetable could already have boarded a now-locked vehicle.
      const aboard = Math.max(0, this.load - this.unloaded);
      this.passengers += aboard;
      this.waiting += aboard;
      this.route = -1;
      this.load = this.unloaded = this.elapsed = 0;
    }
    if (s.due && s.timetablePromo !== undefined) {
      this.configureTimetable(s.timetablePromo);
      this.due.set(s.due);
    }
    this.configureTimetable(promo);
    if (!s.due && this.route < 0 && Number.isFinite(this.periods[s.nextRoute])) {
      this.due[s.nextRoute] = Math.min(this.due[s.nextRoute], s.wait);
    }
    this.updateNext();
    this.dueRush = s.dueRush; this.robotLeft = s.robotLeft; this.paradeLeft = s.paradeLeft;
    this.friendClock = s.friendClock; this.friend = s.friend;
    if (s.guestTimers) this.guestTimers.set(s.guestTimers);
    else if (s.guestTurn !== undefined && s.guestClock !== undefined) {
      const specials = guestParties.filter(p => p.level >= 2 && p.level <= this.run.levels.guests).length;
      if (specials) this.guestTimers[s.guestTurn % specials] = s.guestClock;
    }
  }

  private delivered() {
    return Math.floor(this.load * Math.min(1, Math.max(0, (this.elapsed - approachTime) / unloadingTime)));
  }

  announce(message: string, kind: Visitor) { this.guestNotice = message; this.noticeParty = partyIndex(kind); this.noticeLeft = 4; }

  private enqueue(kind: Visitor, count: number) {
    this.pending[kind] += count;
    this.waiting += count;
  }

  private party(kind: Visitor, promo: number) {
    this.enqueue(kind, 1);
    if (kind === Visitor.Idol) this.enqueue(Visitor.Fan, Math.min(80, 15 + promo * 4));
    if (kind === Visitor.Guide) this.enqueue(Visitor.Tourist, balance.guideTourists);
    if (kind === Visitor.DrumMajor) this.enqueue(Visitor.Marcher, balance.paradeMarchers);
    this.announce(kind === Visitor.DrumMajor ? 'Parade arriving' : visitorNames[kind] + ' arriving', kind);
  }

  private guests(dt: number, level: number, promo: number) {
    if (!level) return;
    dt *= (1 + .25 * this.run.pass.invites) * (this.run.partner === 'events' ? 2 : 1);
    this.friendClock += dt * balance.guestFriendsPerMinute[level] / 60;
    if (this.friendClock >= 1) {
      this.friendClock--;
      this.enqueue(Visitor.Cat + this.friend++ % 3, balance.friendGroup);
    }
    for (let i = 0; i < this.guestTimers.length; i++) {
      const party = guestParties[i + 1];
      if (level < party.level) break;
      this.guestTimers[i] -= dt;
      if (this.guestTimers[i] > 1e-8) continue;
      const jitter = .75 + .5 * Math.random();
      this.guestTimers[i] = balance.eventInterval * balance.eventIntervalPerLevel ** (level - party.level) * jitter;
      const kind = party.leader;
      if (this.pending[kind] || this.returning[kind] || (this.outsideGuests() & 1 << kind)) continue;
      this.party(kind, promo);
      break;
    }
  }

  private configureTimetable(promo: number) {
    for (let i = 0; i < routes.length; i++) {
      const period = periodFor(i, promo);
      const previous = this.periods[i];
      this.periods[i] = period;
      this.due[i] = !Number.isFinite(period) ? 0 : Number.isFinite(previous) ?
        this.due[i] * period / previous : period;
    }
    this.timetablePromo = promo;
  }

  private updateNext() {
    let soonest = Infinity;
    this.nextRoute = 0;
    for (let i = 0; i < routes.length; i++) {
      if (Number.isFinite(this.periods[i]) && this.due[i] < soonest) {
        soonest = this.due[i];
        this.nextRoute = i;
      }
    }
    this.wait = Number.isFinite(soonest) ? Math.max(0, soonest) : 0;
  }

  private service(dt: number, promo: number, rush: number) {
    if (promo < routes[0].level) return;
    if (this.timetablePromo !== promo) this.configureTimetable(promo);
    for (let i = 0; i < routes.length; i++) {
      if (Number.isFinite(this.periods[i])) this.due[i] -= dt;
    }
    this.updateNext();
    if (this.route < 0) {
      if (this.wait > 1e-8) return;
      this.route = this.nextRoute;
      this.due[this.route] += this.periods[this.route];
      this.updateNext();
      this.load = this.seats(this.route) * rush;
      this.unloaded = 0;
      this.elapsed = 0;
      return;
    }
    this.elapsed += dt;
    const delivered = this.delivered();
    const newPassengers = delivered - this.unloaded;
    this.passengers += newPassengers;
    this.waiting += newPassengers;
    this.unloaded = delivered;
    if (this.elapsed >= visitDuration) {
      this.route = -1;
    }
  }

  private release(count: number, kind: Visitor, entrance: Entrance, budget: number) {
    if (!count) return 0;
    // A whole manifest is conserved as parties. While the door crowd has room, everyone
    // walks up in person; only a backlog larger than that room is carried by heavier figures.
    const weight = Math.max(1, Math.ceil(count / Math.max(entrance === 'road' ? 24 : 16, this.room(entrance))));
    // Refill a thinned door crowd quickly, as the reference keeps its crowd topped up.
    const refill = Math.min(24, Math.ceil(this.room(entrance) * .12));
    const figures = Math.min(Math.max(budget, refill), Math.floor(count / weight));
    const released = this.spawn(figures, kind, weight, entrance) * weight;
    this.waiting -= released;
    return released;
  }

  tick(dt: number) {
    const { promo, guests } = this.run.levels;
    this.noticeLeft = Math.max(0, this.noticeLeft - dt);
    this.robotLeft = Math.max(0, this.robotLeft - dt);
    this.paradeLeft = Math.max(0, this.paradeLeft - dt);
    if (this.run.rushLeft > 0) this.run.rushLeft = Math.max(0, this.run.rushLeft - dt);
    else if (promo >= balance.rushPromoLevel && (this.dueRush -= dt) <= 0) {
      this.run.rushLeft = balance.rushSeconds;
      this.dueRush = balance.rushRepeatMin + Math.random() * (balance.rushRepeatMax - balance.rushRepeatMin);
      this.onRush?.();
    }
    const rush = this.run.rushLeft > 0 ? balance.rushFactor : 1;
    const size = groupSize(promo);
    this.walkCredit += walkInRate(promo, this.run.pass, this.run.partner) * dt * rush;
    const clusters = Math.floor(this.walkCredit / size);
    if (clusters) {
      this.walkCredit -= clusters * size;
      this.walkRemainder += clusters * size;
      const count = Math.floor(this.walkRemainder);
      this.walkRemainder -= count;
      this.enqueue(Visitor.Walker, count);
    }
    if (this.vehicleService) this.service(dt, promo, rush);
    this.guests(dt, guests, promo);
    this.dispatchIn -= dt;
    if (this.dispatchIn > 0) return;
    this.dispatchIn = .12;
    if (this.returningCount) for (let kind = 0; kind < this.returning.length; kind++) {
      const count = this.release(this.returning[kind], kind, 'guest', 2);
      this.returning[kind] -= count;
      this.returningCount -= count;
    }
    for (let i = 1; i < this.pending.length; i++) {
      this.pending[i] -= this.release(this.pending[i], i, 'guest', 2);
    }
    if (this.roadFirst) this.pending[0] -= this.release(this.pending[0], Visitor.Walker, 'road', 2);
    this.passengers -= this.release(this.passengers, Visitor.Walker, this.vehicleService && promo >= routes[0].level ? 'platform' : 'road', 3);
    if (!this.roadFirst) this.pending[0] -= this.release(this.pending[0], Visitor.Walker, 'road', 2);
    this.roadFirst = !this.roadFirst;
  }

  seats(index: number) {
    const promo = this.run.levels.promo;
    return manifestSize(index, promo, this.run.pass, this.run.partner);
  }
  get routeName() { return routes[this.route >= 0 ? this.route : this.nextRoute].name; }
}
