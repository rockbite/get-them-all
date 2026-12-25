import { seatsFactor, walkFactor, type Partner } from './Partners';
import type { GatePass } from './GatePass';
import { arrivalRate, balance } from '../UpgradeCatalog';

export const routes = balance.routes;
export const approachTime = 1.55, unloadingTime = 2.8, departureTime = 1.35;
export const visitDuration = approachTime + unloadingTime + departureTime;
export function lastRoute(promo: number) {
  for (let i = routes.length - 1; i >= 0; i--) if (promo >= routes[i].level) return i;
  return -1;
}
export function headway(promo: number) {
  const tier = Math.max(0, Math.min(promo - routes[0].level, balance.busInterval.length - 1));
  return balance.busInterval[tier];
}

// One illustrated berth serves the gate. Ferries and metro transfers use the gaps between visits.
// Express replaces the city bus; aircraft have their own, longer service interval.
export function periodFor(index: number, promo: number) {
  if (promo < routes[index].level || (index === 0 && promo >= routes[3].level)) return Infinity;
  const base = headway(promo);
  switch (index) {
    case 0: return base;
    case 1: return base * 6;
    case 2: return base * 5;
    case 3: return base * 2.5;
    default: return base * 3.5;
  }
}
export function loadFor(index: number, promo: number) {
  const tier = Math.max(0, promo - routes[0].level);
  const bus = balance.busLoad[Math.min(2, tier)] * 1.5 ** Math.max(0, tier - 2);
  if (index === 1) return Math.round(24 * 1.5 ** Math.max(0, promo - routes[1].level));
  if (index === 2) return Math.round(arrivalRate(promo) * balance.subwayShare * headway(promo) * 5);
  if (index === 0) return Math.round(bus);
  const share = promo < routes[4].level ? 1 : .5;
  return Math.round(bus * share * (index === 3 ? 2.5 : 3.5));
}
export function manifestSize(index: number, promo: number, pass: GatePass, partner: Partner) {
  return Math.round(loadFor(index, promo) * (1 + .25 * pass.seats) * seatsFactor(partner, index)) * (promo >= balance.worldTourLevel ? 2 : 1);
}
export function walkInRate(promo: number, pass: GatePass, partner: Partner) {
  const roadShare = promo >= routes[2].level ? 1 - balance.subwayShare : 1;
  return roadShare * arrivalRate(promo) * (1 + .25 * pass.regulars) * walkFactor(partner);
}
export function scheduledRate(promo: number, pass: GatePass, partner: Partner) {
  const last = lastRoute(promo);
  let sum = 0;
  for (let i = 0; i <= last; i++) sum += manifestSize(i, promo, pass, partner) / periodFor(i, promo);
  return walkInRate(promo, pass, partner) + sum;
}
export function campaignPrice(promo: number, pass: GatePass, partner: Partner, fare: number, rate = scheduledRate(promo, pass, partner)) {
  const raw = 60 * balance.campaignMinutes * fare * rate;
  const unit = 10 ** Math.max(0, Math.floor(Math.log10(raw)) - 1);
  const scaled = raw / unit, whole = Math.floor(scaled);
  const rounded = scaled - whole === .5 ? whole + whole % 2 : Math.round(scaled);
  return Math.max(1, rounded * unit);
}
