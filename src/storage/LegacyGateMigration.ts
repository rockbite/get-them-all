import { BigNumber } from '../game-data/BigNumber';
import { doorUpgradeIds, type DoorLevels } from '../game/economy/types';
import { venueReward, type VenueBox } from '../game/managers/ManagerEconomy';
import { beginVenue } from '../game/session/beginVenue';
import { legacyAnalyticsVenue } from './legacyAnalyticsVenue';
import type { PlayerData } from './PlayerSave';

const originalCaps: DoorLevels = { gear: 9, flywheel: 5, motor: 9, size: 10, blade: 4 };
const startingHardware: readonly DoorLevels[] = [
  { gear: 0, flywheel: 0, motor: 0, size: 0, blade: 0 },
  { gear: 4, flywheel: 4, motor: 4, size: 0, blade: 0 },
  { gear: 4, flywheel: 4, motor: 7, size: 1, blade: 1 },
  { gear: 4, flywheel: 4, motor: 7, size: 3, blade: 1 },
];

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const count = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;

export function readLegacyGate(value: unknown) {
  const raw = record(value);
  if (raw.version !== 1 && raw.version !== 2) return;
  // The released v2 reader reset v1's current-gate ranks and admissions but retained its pass.
  const levels = record(raw.version === 2 && raw.levels), pass = record(raw.pass);
  const admitted = count(raw.version === 2 && raw.admitted);
  const door = { ...startingHardware[0] };
  for (const id of doorUpgradeIds) door[id] = Math.min(count(levels[id]), originalCaps[id]);
  const promo = Math.min(count(levels.promo), 20), branches = count(pass.branches);
  const rankVenue = branches > 0 || promo >= 16 ? 3 : promo >= 10 || door.blade === 4 ? 2 : promo >= 6 ? 1 : 0;
  const levelIndex = Math.max(rankVenue, legacyAnalyticsVenue(raw.analytics) ?? 0);
  const until = count(raw.version === 2 && raw.incomeBoostUntil);
  return { levelIndex, door, admitted: Math.min(Number.MAX_SAFE_INTEGER, count(pass.lifetime) + admitted),
    crankHintDone: raw.crankHintDone === true || raw.promotionSeen === true || promo > 0 || branches > 0 ||
      (raw.crankHintDone === undefined && (admitted > 0 || door.gear > 0)),
    incomeBoostUntil: until > Date.now() ? until : 0 };
}

export type LegacyGate = NonNullable<ReturnType<typeof readLegacyGate>>;

type CampaignInventory = Pick<PlayerData, 'levelIndex' | 'cash' | 'managerGiftBoxes' | 'run'>;

export function legacyVenueStart(current: CampaignInventory | undefined, target: number, sourceDoor?: DoorLevels) {
  const minimum = startingHardware[target];
  if (!minimum) throw new RangeError('Invalid legacy destination');
  const door = { ...minimum };
  for (const id of doorUpgradeIds) door[id] = Math.max(door[id], sourceDoor?.[id] ?? 0, current?.run.door[id] ?? 0);
  const cash = new BigNumber().set(current?.cash ?? BigNumber.ZERO);
  const managerGiftBoxes: VenueBox[] = [...(current?.managerGiftBoxes ?? [])];
  for (let i = current?.levelIndex ?? 0; i < target; i++) {
    const reward = venueReward(1, i);
    cash.add(reward.cash);
    for (const box of reward.tutorialBoxes ?? []) if (!managerGiftBoxes.includes(box)) managerGiftBoxes.push(box);
  }
  return { ...beginVenue(target, 0, door, BigNumber.ZERO, current?.run.guestFareProgress), cash, managerGiftBoxes };
}
