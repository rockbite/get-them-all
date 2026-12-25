import { currentLocale, t } from '../localization';
import { ratedAngularSpeed } from './gate/BladeProfile';
import { progression as balance } from '../game-data/balance/runtime';
import type { DoorLevels, DoorUpgrade } from './economy/types';

export { balance };
export const upgradeIds = ['promo', 'gear', 'flywheel', 'motor', 'size', 'guests', 'blade', 'ticket', 'group'] as const;
export type Upgrade = typeof upgradeIds[number];
export type Levels = Record<Upgrade, number>;
export const titles = {
  promo: 'Promotion', gear: 'Gear', flywheel: 'Flywheel', motor: 'Motor',
  group: 'Group admission', size: 'Door size', guests: 'Guests', blade: 'Door blades', ticket: 'Walker value',
} as const satisfies Record<Upgrade, string>;
export const doorTitle = (id: Upgrade) => t(titles[id]);
export const bladeNames = ['Straight', 'Scoop', 'Impeller', 'Fork', 'Spiral', 'Turbine'] as const;
export const maxLevel = (id: Upgrade) => balance.prices[id].length;
export function unlocked(id: Upgrade, levels: Levels, branches = 0) {
  switch (id) {
    case 'promo': case 'gear': return true;
    case 'motor': case 'flywheel': return levels.gear > 0;
    case 'size': return levels.motor > 0 || levels.flywheel > 0;
    case 'blade': return levels.size > 0;
    case 'guests': return levels.guests > 0 || levels.promo >= (branches >= 3 ? 2 : 4);
    case 'ticket': return levels.promo >= balance.ticketPromoLevel;
    case 'group': return levels.group > 0 || levels.promo >= balance.routes[4].level;
  }
}
function curve(table: number[], growth: number, level: number) {
  return table[level] ?? table[table.length - 1] * growth ** (level - table.length + 1);
}
export const arrivalRate = (level: number) => curve(balance.arrivalPerSec, balance.arrivalGrowth, level);
export const groupSize = (level: number) => curve(balance.arrivalGroup, balance.arrivalGroupGrowth, level);
export const retention = (level: number) => level ? balance.flywheelTau[level - 1] : 0;
export const motorTip = (level: number) => level ? balance.motorBaseTip * balance.motorGrowth ** (level - 1) : 0;
export function motorSpeed(level: number, blade: number, radius: number, multiplier = 1) {
  const shaft = motorTip(level) * multiplier / Math.max(.5, Math.min(balance.motorRefRadius, radius - .05));
  return Math.min(ratedAngularSpeed(blade, radius), shaft);
}
export const radiusAt = (level: number, base: number) => base * balance.doorRadiusGrowth ** level;
let numberLocale = '', formatted: Intl.NumberFormat, compact: Intl.NumberFormat;
export function amount(n: number) {
  if (numberLocale !== currentLocale()) {
    numberLocale = currentLocale();
    formatted = new Intl.NumberFormat(numberLocale, { maximumFractionDigits: 2 });
    compact = new Intl.NumberFormat(numberLocale, { notation: 'compact', maximumFractionDigits: 1 });
  }
  return (n >= 10000 ? compact : formatted).format(n);
}

export type StatLine = { icon: string; name: string; value: string; next: string };
/** What a door upgrade does now and one level on. `cap` is how far the current level lets it go. */
export function preview(id: DoorUpgrade, door: Readonly<DoorLevels>, cap: number, baseRadius: number, motorMultiplier = 1, nextMotorMultiplier = motorMultiplier, parts = { width: 1, gear: 1, coast: 0 }): StatLine[] {
  const current = door[id], next = Math.min(cap, current + 1);
  function row(icon: string, name: Parameters<typeof t>[0], format: (level: number) => string) {
    return { icon, name: t(name), value: format(current), next: format(next) };
  }
  switch (id) {
    case 'gear': return [
      row('gear', 'Gear ratio', l => amount(balance.gearRatios[l] / parts.gear) + ' : 1'),
    ];
    case 'flywheel': return [row('flywheel', 'Coasting time', l => t('{value} s', { value: amount(retention(l) + parts.coast) }))];
    case 'motor': return [row('motor', 'Motor speed', l =>
      t('{value} rpm', { value: amount(30 / Math.PI * motorSpeed(l, door.blade, radiusAt(door.size, baseRadius), l === current ? motorMultiplier : nextMotorMultiplier)) }))];
    case 'size': return [row('size', 'Door radius', l => t('{value} m', { value: amount(radiusAt(l, baseRadius) * parts.width) }))];
    case 'blade': return [row('blade', 'Blade shape', l => t(bladeNames[l]))];
  }
}
export const descriptions = {
  promo: 'Bring more visitors to the door', gear: 'Turn the door farther with each drag',
  flywheel: 'Keep spinning after you let go', motor: 'Turn the door automatically',
  group: 'Let a whole group through at once', size: 'Make room for more people', guests: 'Invite special visitors to the gate',
  blade: 'Reshape the revolving door', ticket: "Increase each walker's value",
} as const satisfies Record<Upgrade, string>;
export const doorDescription = (id: Upgrade) => t(descriptions[id]);
