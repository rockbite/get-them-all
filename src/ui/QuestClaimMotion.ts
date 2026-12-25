import { Container, Point, type Sprite } from 'pixi.js';
import { playResourceSound } from '../audio/ResourceSound';
import { rewardPresented } from './rewards/rewardPresented';

type Flight = {
  track: number;
  age: number;
  card: Container;
  gem: Sprite;
  origin: Point;
  scale: number;
  balance: string;
  replacement?: Container;
};

const release = .14;
const lift = .12;
const travel = .39;
const reveal = .23;

/** The collected card releases its own gem. Only its track eases in a replacement. */
export class QuestClaimMotion {
  readonly root = new Container({ eventMode: 'none' });
  private readonly flights: Flight[] = [];
  private readonly zero = new Point();
  private readonly target = new Point();
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private readonly counter: Sprite, private readonly landed: (balance: string) => void) {}

  get active() { return this.flights.length > 0; }

  play(track: number, card: Container, gem: Sprite, balance: string) {
    if (this.reduced.matches) {
      if (rewardPresented(this.root)) playResourceSound('gems', 'collect');
      return;
    }
    if (rewardPresented(this.root)) playResourceSound('gems', 'drop');
    for (const flight of this.flights) {
      if (flight.track === track) flight.replacement = undefined;
    }
    // The card and this overlay share the quest track's coordinate system.
    this.root.addChild(card);
    const origin = this.root.toLocal(this.zero, gem);
    this.root.reparentChild(gem);
    gem.position.copyFrom(origin);
    this.flights.push({ track, age: 0, card, gem, origin, scale: gem.scale.x, balance });
  }

  clear() {
    for (const { card, gem } of this.flights) {
      if (!card.destroyed) card.destroy({ children: true });
      gem.destroy();
    }
    this.flights.length = 0;
  }

  bindReplacement(track: number, card: Container) {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const flight = this.flights[i];
      if (flight.track !== track) continue;
      if (flight.age < release + reveal) {
        flight.replacement = card;
        this.revealCard(flight, card);
      }
      return;
    }
  }

  private revealCard(flight: Flight, card: Container) {
    const t = Math.max(0, Math.min(1, (flight.age - release) / reveal));
    const remaining = (1 - t) ** 3;
    card.alpha = 1 - remaining;
    card.y = card.pivot.y + 5 * remaining;
  }

  update(dt: number) {
    if (!this.active) return false;
    let revealedButton = false;
    this.root.toLocal(this.zero, this.counter, this.target);
    for (let i = 0; i < this.flights.length;) {
      const f = this.flights[i];
      f.age = this.reduced.matches ? Infinity : f.age + dt;
      if (!f.card.destroyed) {
        const t = Math.min(1, f.age / release);
        f.card.alpha = 1 - t * t;
        if (t === 1) f.card.destroy({ children: true });
      }
      if (f.replacement && !f.replacement.destroyed) {
        const waiting = f.replacement.alpha < .8;
        this.revealCard(f, f.replacement);
        revealedButton ||= waiting && f.replacement.alpha >= .8;
      }

      const rise = 1 - (1 - Math.min(1, f.age / lift)) ** 3;
      const t = Math.max(0, Math.min(1, (f.age - lift) / travel));
      const ease = t * t * (3 - 2 * t);
      f.gem.position.set(f.origin.x + (this.target.x - f.origin.x) * ease,
        f.origin.y + (this.target.y - f.origin.y) * ease - (1 - ease) * 7 * rise - 12 * Math.sin(Math.PI * t));
      f.gem.scale.set(f.scale * (1 + .20 * rise - .22 * ease));
      if (t < 1) { i++; continue; }
      f.gem.destroy();
      this.flights.splice(i, 1);
      if (rewardPresented(this.root)) playResourceSound('gems', 'collect');
      this.landed(f.balance);
    }
    return revealedButton;
  }
}
