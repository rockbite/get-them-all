export const consumableIds = ['doubleIncome', 'fivefoldIncome', 'superDoor'] as const;
export type ConsumableId = typeof consumableIds[number];
export function isConsumableId(value: unknown): value is ConsumableId {
  return consumableIds.some(id => id === value);
}

export const maxConsumablesPerReward = 20;
export const consumableDeliveries = ['store', 'activate'] as const;
export type ConsumableReward = {
  kind: 'consumable';
  id: ConsumableId;
  delivery: typeof consumableDeliveries[number];
  /** Bounded number of uses in this authored bundle. */
  count: number;
};

/** A local offer can quote a shorter activation of the same effect. Stored items keep their catalog duration. */
export type TimedConsumableReward = ConsumableReward & { delivery: 'activate'; secondsPerUse: number };

export type RewardItem =
  | ConsumableReward
  /** Added to PlayerData.gems. Local quotes also support lossless BigNumber save strings; remote gifts validate their own bounds. */
  | { kind: 'gems'; amount: string }
  /** Added to PlayerData.cash. Same amount rule. */
  | { kind: 'cash'; amount: string }
  /** Cards for one main-game manager, by roster ID. 1 to 500. */
  | { kind: 'manager-cards'; managerId: string; count: number }
  /** One permanent unlock or fully funded upgrade for this event's exclusive manager. */
  | { kind: 'event-manager-level'; managerId: string }
  /** Campaign boxes, rolled when the gift is applied. 1 to 20. */
  | { kind: 'box'; box: 'small' | 'big'; count: number };

export type AwardItem = RewardItem | { kind: 'unsupported'; originalKind: string };
